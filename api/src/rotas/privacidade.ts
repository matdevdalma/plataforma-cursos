import { Router } from 'express';
import { z } from 'zod';
import type { Banco } from '../banco.js';
import { ErroHttp } from '../erros.js';
import { opcoesCookie, usuarioDe } from '../seguranca/autenticar.js';
import { conferirSenha } from '../seguranca/senha.js';
import { revogarTodas } from '../seguranca/sessao.js';
import * as v from '../validacao.js';

/**
 * Direitos do titular (LGPD, art. 18):
 *   GET  /conta/dados     baixar TODOS os meus dados (portabilidade/acesso), em JSON
 *   POST /conta/excluir   { senha } apaga a conta
 *
 * Excluir = anonimizar: nome, e-mail, CPF, senha, anotações, sessões e pontos somem.
 * Ficam só os PEDIDOS (a lei fiscal obriga a guardar registro da venda por 5 anos;
 * a política de privacidade avisa). Comentários viram "comentário removido" para as
 * conversas dos outros continuarem fazendo sentido.
 */
export function rotasPrivacidade(banco: Banco, op: { agora: () => Date; cookieSeguro: boolean }) {
  const r = Router();

  r.get('/conta/dados', async (_req, res) => {
    const u = usuarioDe(res);
    const consulta = async (sql: string) => (await banco.query(sql, [u.id])).rows;
    const dados = {
      gerado_em: op.agora(),
      conta: (await consulta('SELECT id, nome, email, cpf, papel, criado_em FROM usuarios WHERE id = $1'))[0],
      aparelhos: await consulta('SELECT criada_em, usada_em, ip, aparelho, revogada_em FROM sessoes WHERE usuario_id = $1 ORDER BY id'),
      tentativas_de_login: await consulta(
        'SELECT ip, sucesso, em FROM tentativas_login WHERE email = (SELECT email FROM usuarios WHERE id = $1) ORDER BY id DESC LIMIT 500',
      ),
      matriculas: await consulta(
        'SELECT c.titulo AS curso, m.origem, m.criada_em, m.valida_ate, m.revogada_em FROM matriculas m JOIN cursos c ON c.id = m.curso_id WHERE m.usuario_id = $1',
      ),
      pedidos: await consulta(
        `SELECT p.codigo, c.titulo AS curso, p.nome, p.email, p.status, p.total_centavos, p.metodo, p.criado_em, p.aprovado_em, p.reembolsado_em
           FROM pedidos p JOIN cursos c ON c.id = p.curso_id WHERE p.usuario_id = $1 ORDER BY p.id`,
      ),
      progresso: await consulta('SELECT a.titulo AS aula, p.segundos, p.concluida_em FROM progresso p JOIN aulas a ON a.id = p.aula_id WHERE p.usuario_id = $1'),
      reproducoes: await consulta('SELECT aula_id, ip, iniciada_em, assistido_seg, motivo FROM reproducoes WHERE usuario_id = $1 ORDER BY id'),
      comentarios: await consulta('SELECT texto, criado_em, aula_id, post_id, removido_em FROM comentarios WHERE usuario_id = $1 ORDER BY id'),
      posts: await consulta('SELECT categoria, texto, foto, criado_em, removido_em FROM posts WHERE usuario_id = $1 ORDER BY id'),
      anotacoes: await consulta('SELECT aula_id, segundo, texto, criada_em FROM anotacoes WHERE usuario_id = $1 ORDER BY id'),
      avaliacoes_aulas: await consulta('SELECT aula_id, estrelas, em FROM avaliacoes_aula WHERE usuario_id = $1'),
      avaliacoes_cursos: await consulta('SELECT curso_id, estrelas, depoimento, em FROM avaliacoes_curso WHERE usuario_id = $1'),
      pontos: await consulta('SELECT tipo, pontos, em FROM pontos_eventos WHERE usuario_id = $1 ORDER BY id'),
      certificados: await consulta('SELECT codigo, curso_titulo, emitido_em FROM certificados WHERE usuario_id = $1'),
    };
    res.set('Content-Disposition', 'attachment; filename="meus-dados.json"').json(dados);
  });

  r.post('/conta/excluir', async (req, res) => {
    const u = usuarioDe(res);
    const { senha } = z.object({ senha: v.senha }).parse(req.body);
    if (u.papel === 'admin') throw new ErroHttp(400, 'A conta do criador não pode ser excluída por aqui.');
    const { rows } = await banco.query<{ senha_hash: string }>('SELECT senha_hash FROM usuarios WHERE id = $1', [u.id]);
    if (!rows[0] || !(await conferirSenha(senha, rows[0].senha_hash))) throw new ErroHttp(400, 'Senha incorreta.');

    const agora = op.agora();
    await banco.transacao(async (tx) => {
      await tx.query(
        `UPDATE usuarios SET nome = 'Conta excluída', email = 'excluido-' || id || '@excluido.invalid', cpf = NULL,
                senha_hash = 'excluido', excluido_em = $2, bloqueado_em = $2 WHERE id = $1`,
        [u.id, agora],
      );
      await revogarTodas(tx, u.id, agora);
      const id = [u.id];
      const comData = [u.id, agora];
      const comandos: [string, unknown[]][] = [
        ['DELETE FROM anotacoes WHERE usuario_id = $1', id],
        ['DELETE FROM pontos_eventos WHERE usuario_id = $1', id],
        ['DELETE FROM curtidas_comentario WHERE usuario_id = $1', id],
        ['DELETE FROM curtidas_post WHERE usuario_id = $1', id],
        ['DELETE FROM avaliacoes_curso WHERE usuario_id = $1', id],
        ['DELETE FROM avaliacoes_aula WHERE usuario_id = $1', id],
        ['DELETE FROM progresso WHERE usuario_id = $1', id],
        ['DELETE FROM quiz_tentativas WHERE usuario_id = $1', id],
        ['DELETE FROM denuncias WHERE usuario_id = $1', id],
        // A verificação pública do certificado mostraria o nome: sai junto.
        ['DELETE FROM certificados WHERE usuario_id = $1', id],
        ['DELETE FROM redefinicoes_senha WHERE usuario_id = $1', id],
        ['DELETE FROM tentativas_login WHERE email = $1', [u.email]],
        [`UPDATE comentarios SET texto = '[removido]', removido_em = coalesce(removido_em, $2) WHERE usuario_id = $1`, comData],
        [`UPDATE posts SET texto = '[removido]', foto = NULL, removido_em = coalesce(removido_em, $2) WHERE usuario_id = $1`, comData],
        ['UPDATE matriculas SET revogada_em = coalesce(revogada_em, $2) WHERE usuario_id = $1', comData],
        // O pedido fica (obrigação fiscal), mas sem ligar à conta.
        ['UPDATE pedidos SET usuario_id = NULL WHERE usuario_id = $1', id],
      ];
      for (const [sql, valores] of comandos) await tx.query(sql, valores);
    });
    const { nome, opcoes } = opcoesCookie(op.cookieSeguro);
    res.clearCookie(nome, { ...opcoes, maxAge: undefined });
    res.json({ ok: true });
  });

  return r;
}
