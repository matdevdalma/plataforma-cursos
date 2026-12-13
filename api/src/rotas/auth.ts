import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Banco } from '../banco.js';
import type { Correio } from '../email.js';
import { ErroHttp } from '../erros.js';
import { opcoesCookie, usuarioDe } from '../seguranca/autenticar.js';
import { bloqueadoAte, registrarTentativa } from '../seguranca/bloqueio-login.js';
import { avaliarSenha, type ChecarVazada } from '../seguranca/forca-senha.js';
import { conferirSenha, gerarHash } from '../seguranca/senha.js';
import { criarSessao, revogarSessao, revogarTodas } from '../seguranca/sessao.js';
import { hashToken, novoToken } from '../seguranca/tokens.js';
import * as v from '../validacao.js';

export interface OpcoesAuth {
  agora: () => Date;
  cookieSeguro: boolean;
  correio: Correio;
  checarVazada: ChecarVazada;
  urlPublica: string;
  limiteLoginIp: number;
}

const VALIDADE_REDEFINICAO_MS = 30 * 60 * 1000;

/**
 * Hash de uma senha qualquer, calculado uma vez. Quando o e-mail não existe, conferimos
 * a senha contra ELE mesmo assim: a resposta demora o mesmo tanto e o atacante não
 * descobre pelo tempo quais e-mails têm conta.
 */
const hashFantasma = gerarHash('senha-que-ninguem-usa-0000');

export function rotasAuth(banco: Banco, op: OpcoesAuth) {
  const r = Router();
  const { nome: nomeCookie, opcoes: opcoesDoCookie } = opcoesCookie(op.cookieSeguro);

  // Limite por IP: no máximo N tentativas de login/cadastro/esqueci a cada 15 min.
  const limitePorIp = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: op.limiteLoginIp,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { erro: 'Muitas tentativas. Espere alguns minutos e tente de novo.' },
  });

  const contexto = (req: Request) => ({
    agora: op.agora(),
    ip: req.ip ?? '',
    aparelho: req.get('user-agent') ?? '',
  });

  async function entrar(req: Request, res: Response, usuarioId: number) {
    const token = await criarSessao(banco, usuarioId, contexto(req));
    res.cookie(nomeCookie, token, opcoesDoCookie);
  }

  /** Senha fraca ou vazada → 400 com a lista do que melhorar. */
  async function exigirSenhaForte(senha: string, dadosPessoais: string[]) {
    const avaliacao = avaliarSenha(senha, dadosPessoais);
    if (!avaliacao.ok) throw new ErroSenha(avaliacao.problemas);
    const vezes = await op.checarVazada(senha);
    if (vezes > 0) {
      throw new ErroSenha([
        `Essa senha já apareceu em vazamentos de dados (${vezes.toLocaleString('pt-BR')} vezes). Escolha outra.`,
      ]);
    }
  }

  // ------------------------------------------------------------------ cadastro
  r.post('/cadastro', limitePorIp, async (req, res) => {
    const dados = z.object({ nome: v.nome, email: v.email, senha: v.senha }).parse(req.body);
    const { rows: cfg } = await banco.query<{ cadastro_aberto: boolean }>('SELECT cadastro_aberto FROM config');
    if (!cfg[0]?.cadastro_aberto) throw new ErroHttp(403, 'O cadastro está fechado. O acesso é liberado após a compra.');

    await exigirSenhaForte(dados.senha, [dados.nome, dados.email]);
    const { rows } = await banco.query<{ id: number }>(
      `INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [dados.nome, dados.email, await gerarHash(dados.senha)],
    );
    // Dizer "e-mail já cadastrado" revela quem é aluno. Aqui é aceitável (todo site faz e ajuda
    // quem esqueceu que tinha conta); o que NÃO fazemos é revelar isso no login ou no "esqueci".
    if (!rows[0]) throw new ErroHttp(409, 'Esse e-mail já tem conta. Entre ou use "esqueci a senha".');
    await entrar(req, res, rows[0].id);
    res.status(201).json({ ok: true });
  });

  // --------------------------------------------------------------------- login
  r.post('/login', limitePorIp, async (req, res) => {
    const dados = z.object({ email: v.email, senha: v.senha }).parse(req.body);
    const agora = op.agora();

    const ate = await bloqueadoAte(banco, dados.email, agora);
    if (ate) {
      const minutos = Math.ceil((ate.getTime() - agora.getTime()) / 60000);
      throw new ErroHttp(429, `Muitas senhas erradas. Por segurança, tente de novo em ${minutos} min ou redefina a senha.`);
    }

    const { rows } = await banco.query<{ id: number; senha_hash: string; bloqueado_em: Date | null }>(
      'SELECT id, senha_hash, bloqueado_em FROM usuarios WHERE email = $1',
      [dados.email],
    );
    const u = rows[0];
    const certa = await conferirSenha(dados.senha, u?.senha_hash ?? (await hashFantasma));
    await registrarTentativa(banco, dados.email, req.ip ?? '', Boolean(u && certa), agora);

    // Mesma mensagem para "e-mail não existe" e "senha errada": não entrega quem tem conta.
    if (!u || !certa) throw new ErroHttp(401, 'E-mail ou senha incorretos.');
    if (u.bloqueado_em) throw new ErroHttp(403, 'Conta suspensa. Fale com o suporte.');
    await entrar(req, res, u.id);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------- sair
  r.post('/sair', async (_req, res) => {
    const u = res.locals.usuario;
    if (u) await revogarSessao(banco, u.sessaoId, op.agora());
    res.clearCookie(nomeCookie, { ...opcoesDoCookie, maxAge: undefined });
    res.json({ ok: true });
  });

  // ----------------------------------------------------------------------- eu
  r.get('/eu', (_req, res) => {
    const { sessaoId: _, cpf, ...u } = usuarioDe(res);
    res.json({ ...u, tem_cpf: cpf !== null });
  });

  // ----------------------------------------------------------- esqueci a senha
  r.post('/esqueci', limitePorIp, async (req, res) => {
    const { email } = z.object({ email: v.email }).parse(req.body);
    const agora = op.agora();
    const { rows } = await banco.query<{ id: number; nome: string }>(
      'SELECT id, nome FROM usuarios WHERE email = $1 AND bloqueado_em IS NULL',
      [email],
    );
    const u = rows[0];
    if (u) {
      const token = novoToken();
      // Um pedido novo invalida os links anteriores.
      await banco.query('UPDATE redefinicoes_senha SET usado_em = $2 WHERE usuario_id = $1 AND usado_em IS NULL', [
        u.id,
        agora,
      ]);
      await banco.query('INSERT INTO redefinicoes_senha (usuario_id, token_hash, expira_em) VALUES ($1, $2, $3)', [
        u.id,
        hashToken(token),
        new Date(agora.getTime() + VALIDADE_REDEFINICAO_MS),
      ]);
      await op.correio.enviar({
        para: email,
        assunto: 'Redefinir sua senha',
        texto:
          `Olá, ${u.nome.split(' ')[0]}!\n\nPara criar uma senha nova, abra o link abaixo (vale por 30 minutos e funciona uma vez só):\n` +
          `${op.urlPublica}/#/redefinir/${token}\n\nSe não foi você que pediu, ignore este e-mail: sua senha continua a mesma.`,
      });
    }
    // Resposta igual existindo ou não a conta.
    res.json({ ok: true, mensagem: 'Se esse e-mail tiver conta, enviamos um link para redefinir a senha.' });
  });

  r.post('/redefinir', limitePorIp, async (req, res) => {
    const dados = z.object({ token: z.string().min(20).max(100), senha: v.senha }).parse(req.body);
    const agora = op.agora();
    const { rows } = await banco.query<{ id: number; usuario_id: number; nome: string; email: string }>(
      `SELECT r.id, r.usuario_id, u.nome, u.email
         FROM redefinicoes_senha r JOIN usuarios u ON u.id = r.usuario_id
        WHERE r.token_hash = $1 AND r.usado_em IS NULL AND r.expira_em > $2`,
      [hashToken(dados.token), agora],
    );
    const pedido = rows[0];
    if (!pedido) throw new ErroHttp(400, 'Link inválido ou vencido. Peça um novo em "esqueci a senha".');
    await exigirSenhaForte(dados.senha, [pedido.nome, pedido.email]);

    await banco.transacao(async (tx) => {
      await tx.query('UPDATE redefinicoes_senha SET usado_em = $2 WHERE id = $1', [pedido.id, agora]);
      await tx.query('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [pedido.usuario_id, await gerarHash(dados.senha)]);
      // Se alguém tinha roubado a senha antiga, perde o acesso agora.
      await revogarTodas(tx, pedido.usuario_id, agora);
      // Senha nova também zera o bloqueio por tentativas.
      await registrarTentativa(tx, pedido.email, req.ip ?? '', true, agora);
    });
    await entrar(req, res, pedido.usuario_id);
    res.json({ ok: true });
  });

  // ------------------------------------------------- trocar senha (logado)
  r.post('/senha', async (req, res) => {
    const u = usuarioDe(res);
    const dados = z.object({ atual: v.senha, nova: v.senha }).parse(req.body);
    const { rows } = await banco.query<{ senha_hash: string }>('SELECT senha_hash FROM usuarios WHERE id = $1', [u.id]);
    if (!rows[0] || !(await conferirSenha(dados.atual, rows[0].senha_hash))) {
      throw new ErroHttp(400, 'A senha atual não confere.');
    }
    if (dados.atual === dados.nova) throw new ErroSenha(['A senha nova precisa ser diferente da atual.']);
    await exigirSenhaForte(dados.nova, [u.nome, u.email]);
    await banco.query('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [u.id, await gerarHash(dados.nova)]);
    await revogarTodas(banco, u.id, op.agora(), u.sessaoId); // derruba os OUTROS aparelhos
    res.json({ ok: true });
  });

  // --------------------------------------------------------- meus aparelhos
  r.get('/sessoes', async (_req, res) => {
    const u = usuarioDe(res);
    const { rows } = await banco.query<{ id: number }>(
      `SELECT id, criada_em, usada_em, ip, aparelho, (id = $2) AS atual
         FROM sessoes
        WHERE usuario_id = $1 AND revogada_em IS NULL AND expira_em > $3
        ORDER BY usada_em DESC`,
      [u.id, u.sessaoId, op.agora()],
    );
    res.json(rows);
  });

  r.delete('/sessoes/:id', async (req, res) => {
    const u = usuarioDe(res);
    const id = v.lerId(req.params.id);
    await banco.query('UPDATE sessoes SET revogada_em = $3 WHERE id = $1 AND usuario_id = $2 AND revogada_em IS NULL', [
      id,
      u.id,
      op.agora(),
    ]);
    res.json({ ok: true });
  });

  r.post('/sair-dos-outros', async (_req, res) => {
    const u = usuarioDe(res);
    await revogarTodas(banco, u.id, op.agora(), u.sessaoId);
    res.json({ ok: true });
  });

  return r;
}

/** 400 com a lista de problemas da senha (o site mostra cada um). */
export class ErroSenha extends ErroHttp {
  constructor(public readonly problemas: string[]) {
    super(400, 'Senha fraca');
  }
}
