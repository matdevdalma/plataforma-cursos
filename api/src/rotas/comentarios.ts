import { Router } from 'express';
import { z } from 'zod';
import { acessoAula } from '../acesso.js';
import type { Banco } from '../banco.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { darPontos, tirarPontos } from '../pontos.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import type { UsuarioLogado } from '../seguranca/sessao.js';
import { autor, conferirRitmo, ehEquipe, exigirComunidade, OCULTAR_COM_DENUNCIAS, SQL_AUTOR } from '../social.js';
import * as v from '../validacao.js';

export type Alvo = { aula_id: number } | { post_id: number };

const corpoComentario = z.object({
  texto: z.string().trim().min(1, 'Escreva alguma coisa').max(2000),
  pai_id: v.id.nullish(),
});
export const corpoDenuncia = z.object({ motivo: z.string().trim().min(3, 'Conte o motivo').max(300) });

interface Linha {
  id: number;
  pai_id: number | null;
  texto: string;
  criado_em: Date;
  util: boolean;
  removido: boolean;
  autor_id: number;
  autor_nome: string;
  autor_papel: string;
  autor_pontos: number;
  curtidas: number;
  curti: boolean;
  denunciei: boolean;
  denuncias_abertas: number;
}

/**
 * Comentários de uma aula ou de um post, já em fio: [{ comentário, respostas: [...] }].
 * Mais novos primeiro; respostas em ordem de conversa.
 *  - removido com respostas vira "comentário removido" (a conversa continua fazendo sentido);
 *  - removido sem respostas some;
 *  - com 3+ denúncias abertas some para os alunos (o autor e a equipe ainda veem).
 */
export async function listarComentarios(banco: Banco, alvo: Alvo, quem: UsuarioLogado) {
  const [coluna, valor] = 'aula_id' in alvo ? ['aula_id', alvo.aula_id] : ['post_id', alvo.post_id];
  const { rows } = await banco.query<Linha>(
    `SELECT c.id, c.pai_id, c.texto, c.criado_em, c.util_em IS NOT NULL AS util, c.removido_em IS NOT NULL AS removido,
            ${SQL_AUTOR},
            (SELECT count(*)::int FROM curtidas_comentario k WHERE k.comentario_id = c.id) AS curtidas,
            EXISTS (SELECT 1 FROM curtidas_comentario k WHERE k.comentario_id = c.id AND k.usuario_id = $2) AS curti,
            EXISTS (SELECT 1 FROM denuncias d WHERE d.comentario_id = c.id AND d.usuario_id = $2) AS denunciei,
            (SELECT count(*)::int FROM denuncias d WHERE d.comentario_id = c.id AND d.resolvida_em IS NULL) AS denuncias_abertas
       FROM comentarios c JOIN usuarios u ON u.id = c.usuario_id
      WHERE c.${coluna} = $1
      ORDER BY c.criado_em, c.id`,
    [valor, quem.id],
  );
  const equipe = ehEquipe(quem);
  const visivel = (l: Linha) => !l.removido && (equipe || l.autor_id === quem.id || l.denuncias_abertas < OCULTAR_COM_DENUNCIAS);
  const formatar = (l: Linha) =>
    l.removido
      ? { id: l.id, removido: true, texto: '', autor: null, criado_em: l.criado_em, curtidas: 0, curti: false, util: false, meu: false, denunciei: false }
      : {
          id: l.id,
          removido: false,
          texto: l.texto,
          autor: autor(l),
          criado_em: l.criado_em,
          curtidas: l.curtidas,
          curti: l.curti,
          util: l.util,
          meu: l.autor_id === quem.id,
          denunciei: l.denunciei,
          ...(equipe ? { denuncias: l.denuncias_abertas } : {}),
        };

  const respostas = new Map<number, Linha[]>();
  for (const l of rows) if (l.pai_id !== null) respostas.set(l.pai_id, [...(respostas.get(l.pai_id) ?? []), l]);

  return rows
    .filter((l) => l.pai_id === null)
    .map((raiz) => {
      const filhas = (respostas.get(raiz.id) ?? []).filter(visivel);
      if (!visivel(raiz) && !(raiz.removido && filhas.length)) return null;
      return { ...formatar(raiz), resolvido: filhas.some((f) => f.util), respostas: filhas.map(formatar) };
    })
    .filter((c) => c !== null)
    .reverse();
}

/** Publica um comentário (ou resposta) numa aula ou post. Devolve o id e os pontos ganhos. */
export async function comentar(banco: Banco, alvo: Alvo, usuario: UsuarioLogado, corpo: unknown, agora: Date) {
  const { texto, pai_id } = corpoComentario.parse(corpo);
  await conferirRitmo(banco, usuario.id, agora);
  const [coluna, valor] = 'aula_id' in alvo ? ['aula_id', alvo.aula_id] : ['post_id', alvo.post_id];

  let pai: number | null = null;
  if (pai_id) {
    const { rows } = await banco.query<{ id: number; pai_id: number | null; removido: boolean }>(
      `SELECT id, pai_id, removido_em IS NOT NULL AS removido FROM comentarios WHERE id = $1 AND ${coluna} = $2`,
      [pai_id, valor],
    );
    if (!rows[0] || rows[0].removido) throw naoEncontrado('Comentário');
    // Resposta de resposta vira resposta do comentário original (um nível só).
    pai = rows[0].pai_id ?? rows[0].id;
  }
  return banco.transacao(async (tx) => {
    const { rows } = await tx.query<{ id: number }>(
      `INSERT INTO comentarios (usuario_id, ${coluna}, pai_id, texto, criado_em) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [usuario.id, valor, pai, texto, agora],
    );
    const id = rows[0]!.id;
    const pontos = await darPontos(tx, usuario.id, 'comentario', `c:${id}`, agora);
    return { id, pontos };
  });
}

/**
 * Ações sobre um comentário já publicado:
 *   PUT    /comentarios/:id/curtida    { curtir }
 *   PUT    /comentarios/:id/util       { util }      só equipe, só em respostas
 *   POST   /comentarios/:id/denuncia   { motivo }
 *   DELETE /comentarios/:id                          autor ou equipe
 * Toda ação confere se a pessoa ainda pode ver onde o comentário está (aula ou comunidade).
 */
export function rotasComentarios(banco: Banco, op: { agora: () => Date }) {
  const r = Router();

  r.get('/aulas/:id/comentarios', async (req, res) => {
    const usuario = usuarioDe(res);
    const { aula, pode } = await acessoAula(banco, usuario, v.lerId(req.params.id), op.agora());
    if (!aula) throw naoEncontrado('Aula');
    if (!pode) throw new ErroHttp(403, 'Sem acesso a esta aula.');
    res.json(await listarComentarios(banco, { aula_id: aula.id }, usuario));
  });

  r.post('/aulas/:id/comentarios', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { aula, pode } = await acessoAula(banco, usuario, v.lerId(req.params.id), agora);
    if (!aula) throw naoEncontrado('Aula');
    if (!pode) throw new ErroHttp(403, 'Sem acesso a esta aula.');
    res.status(201).json(await comentar(banco, { aula_id: aula.id }, usuario, req.body, agora));
  });

  /** Busca o comentário e confere se o usuário enxerga o lugar onde ele está. */
  async function comentarioVisivel(id: number, usuario: UsuarioLogado) {
    const agora = op.agora();
    const { rows } = await banco.query<{
      id: number; usuario_id: number; aula_id: number | null; post_id: number | null; pai_id: number | null;
      util: boolean; removido: boolean; post_removido: boolean;
    }>(
      `SELECT c.id, c.usuario_id, c.aula_id, c.post_id, c.pai_id, c.util_em IS NOT NULL AS util,
              c.removido_em IS NOT NULL AS removido, coalesce(p.removido_em IS NOT NULL, false) AS post_removido
         FROM comentarios c LEFT JOIN posts p ON p.id = c.post_id WHERE c.id = $1`,
      [id],
    );
    const c = rows[0];
    if (!c || c.removido) throw naoEncontrado('Comentário');
    if (c.aula_id !== null) {
      const { pode } = await acessoAula(banco, usuario, c.aula_id, agora);
      if (!pode) throw naoEncontrado('Comentário');
    } else {
      await exigirComunidade(banco, usuario, agora);
      if (c.post_removido) throw naoEncontrado('Comentário');
    }
    return c;
  }

  r.put('/comentarios/:id/curtida', async (req, res) => {
    const usuario = usuarioDe(res);
    const c = await comentarioVisivel(v.lerId(req.params.id), usuario);
    const { curtir } = z.object({ curtir: z.boolean() }).parse(req.body);
    if (curtir) {
      await banco.query('INSERT INTO curtidas_comentario (comentario_id, usuario_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [c.id, usuario.id]);
    } else {
      await banco.query('DELETE FROM curtidas_comentario WHERE comentario_id = $1 AND usuario_id = $2', [c.id, usuario.id]);
    }
    const { rows } = await banco.query<{ n: number }>('SELECT count(*)::int AS n FROM curtidas_comentario WHERE comentario_id = $1', [c.id]);
    res.json({ curti: curtir, curtidas: rows[0]!.n });
  });

  r.put('/comentarios/:id/util', async (req, res) => {
    const usuario = usuarioDe(res);
    if (!ehEquipe(usuario)) throw new ErroHttp(403, 'Só a equipe marca respostas como úteis.');
    const c = await comentarioVisivel(v.lerId(req.params.id), usuario);
    if (c.pai_id === null) throw new ErroHttp(400, 'Só respostas podem ser marcadas como úteis.');
    const { util } = z.object({ util: z.boolean() }).parse(req.body);
    const agora = op.agora();
    await banco.transacao(async (tx) => {
      await tx.query('UPDATE comentarios SET util_em = CASE WHEN $2::boolean THEN coalesce(util_em, $3::timestamptz) END WHERE id = $1', [c.id, util, agora]);
      if (util) await darPontos(tx, c.usuario_id, 'resposta_util', `c:${c.id}`, agora);
      else await tirarPontos(tx, c.usuario_id, 'resposta_util', `c:${c.id}`);
    });
    res.json({ util });
  });

  r.post('/comentarios/:id/denuncia', async (req, res) => {
    const usuario = usuarioDe(res);
    const c = await comentarioVisivel(v.lerId(req.params.id), usuario);
    if (c.usuario_id === usuario.id) throw new ErroHttp(400, 'Você não pode denunciar o próprio comentário.');
    const { motivo } = corpoDenuncia.parse(req.body);
    await banco.query(
      `INSERT INTO denuncias (usuario_id, comentario_id, motivo, criada_em) VALUES ($1, $2, $3, $4)
       ON CONFLICT (usuario_id, comentario_id) DO NOTHING`,
      [usuario.id, c.id, motivo, op.agora()],
    );
    res.status(201).json({ ok: true });
  });

  r.delete('/comentarios/:id', async (req, res) => {
    const usuario = usuarioDe(res);
    const c = await comentarioVisivel(v.lerId(req.params.id), usuario);
    if (c.usuario_id !== usuario.id && !ehEquipe(usuario)) throw new ErroHttp(403, 'Só o autor ou a equipe podem apagar.');
    await removerComentario(banco, c.id, usuario.id, op.agora());
    res.status(204).end();
  });

  return r;
}

/** Remoção suave + tira os pontos que o comentário rendeu + fecha denúncias abertas dele. */
export async function removerComentario(banco: Banco, id: number, quemRemoveu: number, agora: Date) {
  await banco.transacao(async (tx) => {
    const { rows } = await tx.query<{ usuario_id: number }>(
      'UPDATE comentarios SET removido_em = $2, removido_por = $3 WHERE id = $1 AND removido_em IS NULL RETURNING usuario_id',
      [id, agora, quemRemoveu],
    );
    const dono = rows[0]?.usuario_id;
    if (dono === undefined) return;
    await tirarPontos(tx, dono, 'comentario', `c:${id}`);
    await tirarPontos(tx, dono, 'resposta_util', `c:${id}`);
    await tx.query(
      `UPDATE denuncias SET resolvida_em = $2, resolvida_por = $3, decisao = 'removido'
        WHERE comentario_id = $1 AND resolvida_em IS NULL`,
      [id, agora, quemRemoveu],
    );
  });
}
