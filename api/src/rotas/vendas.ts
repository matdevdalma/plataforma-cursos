import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Banco } from '../banco.js';
import type { Correio } from '../email.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { assinaturaValida } from '../pagamento/mercadopago.js';
import { calcularPreco, liberarGratis, processarPagamento, reembolsar, type Pedido } from '../pagamento/pedidos.js';
import type { Provedor } from '../pagamento/provedor.js';
import type { pagamentoSimulado } from '../pagamento/simulado.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import * as v from '../validacao.js';
import { resumoAvaliacaoCurso } from './estudo.js';

export interface OpcoesVendas {
  agora: () => Date;
  correio: Correio;
  urlPublica: string;
  provedor: Provedor;
  /** Assinatura secreta dos avisos do Mercado Pago (painel do MP → Webhooks). */
  segredoAviso: string;
}

/**
 * Venda.
 *
 *   GET  /vendas/:slug                      página de vendas (pública)
 *   POST /cupons/validar                    { curso, cupom } → preço com desconto
 *   POST /checkout                          { curso, nome, email, cupom?, aceite } → { url } do pagamento
 *   GET  /retorno/:codigo                   volta do pagamento → página de "obrigado"
 *   GET  /pedidos/:codigo                   status (página de "obrigado")
 *   POST /pagamentos/aviso/mercadopago      webhook do Mercado Pago (assinado)
 *   GET  /pagamentos/simulado/:codigo       } só no modo simulado (sem credenciais)
 *   POST /pagamentos/simulado/:codigo       }
 *   GET  /meus-pedidos                      minhas compras
 *   POST /meus-pedidos/:codigo/reembolso    garantia: devolve o dinheiro e encerra o acesso
 */
export function rotasVendas(banco: Banco, op: OpcoesVendas) {
  const r = Router();
  const ctx = () => ({ agora: op.agora(), correio: op.correio, urlPublica: op.urlPublica });

  // Contra robô testando cupons ou criando pedidos em massa.
  const limite = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { erro: 'Muitas tentativas. Espere alguns minutos.' },
  });

  async function cursoAVenda(slug: unknown) {
    const { rows } = await banco.query<{
      id: number; slug: string; titulo: string; subtitulo: string; descricao: string; capa_url: string | null;
      preco_centavos: number; acesso_dias: number | null;
    }>(
      `SELECT id, slug, titulo, subtitulo, descricao, capa_url, preco_centavos, acesso_dias FROM cursos WHERE slug = $1 AND publicado`,
      [v.slug.parse(slug)],
    );
    if (!rows[0]) throw naoEncontrado('Curso');
    return rows[0];
  }

  async function temAcesso(cursoId: number, usuarioId: number | null, email: string | null) {
    const { rows } = await banco.query<{ ok: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM matriculas m JOIN usuarios u ON u.id = m.usuario_id
                       WHERE m.curso_id = $1 AND (u.id = $2 OR u.email = $3) AND m.revogada_em IS NULL
                         AND (m.valida_ate IS NULL OR m.valida_ate > $4)) AS ok`,
      [cursoId, usuarioId ?? 0, email ?? '', op.agora()],
    );
    return rows[0]?.ok === true;
  }

  r.get('/vendas/:slug', async (req, res) => {
    const curso = await cursoAVenda(req.params.slug);
    const u = res.locals.usuario;
    const [{ rows: aulas }, { rows: cfg }, { rows: alunos }, avaliacoes] = await Promise.all([
      banco.query<{ modulo: string; modulo_id: number; titulo: string | null; duracao_seg: number | null; previa: boolean | null }>(
        `SELECT m.titulo AS modulo, m.id AS modulo_id, a.titulo, a.duracao_seg, a.previa
           FROM modulos m LEFT JOIN aulas a ON a.modulo_id = m.id
          WHERE m.curso_id = $1 ORDER BY m.ordem, m.id, a.ordem, a.id`,
        [curso.id],
      ),
      banco.query<{ garantia_dias: number; criador: string; instagram: string; nome: string }>(
        'SELECT garantia_dias, criador, instagram, nome FROM config',
      ),
      banco.query<{ n: number }>('SELECT count(*)::int AS n FROM matriculas WHERE curso_id = $1 AND revogada_em IS NULL', [curso.id]),
      resumoAvaliacaoCurso(banco, undefined, curso.id, op.agora()),
    ]);
    const modulos: { titulo: string; aulas: { titulo: string; duracao_seg: number; previa: boolean }[] }[] = [];
    for (const l of aulas) {
      if (modulos.at(-1)?.titulo !== l.modulo || !modulos.length) modulos.push({ titulo: l.modulo, aulas: [] });
      if (l.titulo) modulos.at(-1)!.aulas.push({ titulo: l.titulo, duracao_seg: l.duracao_seg ?? 0, previa: !!l.previa });
    }
    const todas = modulos.flatMap((m) => m.aulas);
    res.json({
      ...curso,
      modulos,
      total_aulas: todas.length,
      duracao_total: todas.reduce((s, a) => s + a.duracao_seg, 0),
      alunos: alunos[0]?.n ?? 0,
      avaliacoes: { media: avaliacoes.media, total: avaliacoes.total, depoimentos: avaliacoes.depoimentos },
      ...cfg[0],
      tem_acesso: u ? await temAcesso(curso.id, u.id, u.email) : false,
      logado: u ? { nome: u.nome, email: u.email } : null,
    });
  });

  r.post('/cupons/validar', limite, async (req, res) => {
    const d = z.object({ curso: v.slug, cupom: z.string().trim().min(1).max(30) }).parse(req.body);
    const curso = await cursoAVenda(d.curso);
    const p = await calcularPreco(banco, curso.id, curso.preco_centavos, d.cupom, op.agora());
    res.json({ preco: p.preco, desconto: p.desconto, total: p.total, cupom: p.cupom?.codigo });
  });

  r.post('/checkout', limite, async (req, res) => {
    const u = res.locals.usuario;
    const d = z
      .object({
        curso: v.slug,
        nome: v.nome.optional(),
        email: v.email.optional(),
        cupom: z.string().trim().max(30).optional(),
        aceite: z.literal(true, 'Aceite os termos de uso e a política de privacidade para continuar.'),
      })
      .parse(req.body);
    const nome = u?.nome ?? d.nome;
    const email = u?.email ?? d.email;
    if (!nome || !email) throw new ErroHttp(400, 'Informe nome e e-mail.');
    const agora = op.agora();
    const curso = await cursoAVenda(d.curso);
    if (await temAcesso(curso.id, u?.id ?? null, email)) {
      throw new ErroHttp(409, 'Este e-mail já tem acesso a este curso. Entre na sua conta para assistir.');
    }
    const preco = await calcularPreco(banco, curso.id, curso.preco_centavos, d.cupom || undefined, agora);
    const codigo = randomBytes(12).toString('base64url');
    const provedor = preco.total === 0 ? 'gratis' : op.provedor.nome;
    const { rows } = await banco.query<{ id: number }>(
      `INSERT INTO pedidos (codigo, curso_id, usuario_id, nome, email, cupom_id, preco_centavos, desconto_centavos, total_centavos, provedor, criado_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [codigo, curso.id, u?.id ?? null, nome, email, preco.cupom?.id ?? null, preco.preco, preco.desconto, preco.total, provedor, agora],
    );
    const retorno = `${op.urlPublica}/#/obrigado/${codigo}`;
    if (preco.total === 0) {
      await liberarGratis(banco, rows[0]!.id, ctx());
      return void res.status(201).json({ codigo, url: retorno });
    }
    const { url } = await op.provedor.criarCheckout(
      { codigo, titulo: curso.titulo, total_centavos: preco.total, nome, email },
      // O Mercado Pago acrescenta parâmetros na volta, e "#" no meio atrapalha: a volta passa
      // por /api/retorno/:codigo, que redireciona para a página de "obrigado".
      { retorno: `${op.urlPublica}/api/retorno/${codigo}`, aviso: `${op.urlPublica}/api/pagamentos/aviso/mercadopago` },
    );
    res.status(201).json({ codigo, url });
  });

  r.get('/retorno/:codigo', (req, res) => {
    const codigo = /^[A-Za-z0-9_-]{16}$/.test(req.params.codigo) ? req.params.codigo : '';
    res.redirect(302, `${op.urlPublica}/#/obrigado/${codigo}`);
  });

  r.get('/pedidos/:codigo', async (req, res) => {
    const codigo = z.string().regex(/^[A-Za-z0-9_-]{16}$/).parse(req.params.codigo);
    const { rows } = await banco.query<{ status: string; conta_nova: boolean; email: string; slug: string; titulo: string; total_centavos: number }>(
      `SELECT p.status, p.conta_nova, p.email, c.slug, c.titulo, p.total_centavos
         FROM pedidos p JOIN cursos c ON c.id = p.curso_id WHERE p.codigo = $1`,
      [codigo],
    );
    const p = rows[0];
    if (!p) throw naoEncontrado('Pedido');
    // O e-mail sai mascarado: o link do "obrigado" pode ser compartilhado sem expor o comprador.
    const [nomeEmail, dominio] = p.email.split('@');
    res.json({ ...p, email: `${nomeEmail!.slice(0, 2)}•••@${dominio}` });
  });

  // ---------------------------------------------------------------- aviso do Mercado Pago
  r.post('/pagamentos/aviso/mercadopago', async (req, res) => {
    const dataId = String(req.query['data.id'] ?? (req.body as { data?: { id?: unknown } })?.data?.id ?? '');
    const tipo = String(req.query.type ?? (req.body as { type?: unknown })?.type ?? '');
    const requestId = req.get('x-request-id');
    if (!assinaturaValida({ segredo: op.segredoAviso, assinatura: req.get('x-signature'), requestId, dataId, agora: op.agora() })) {
      throw new ErroHttp(401, 'Assinatura inválida.');
    }
    // Só interessam avisos de pagamento. Os outros: "recebido" (senão o MP fica reenviando).
    if (tipo !== 'payment' || !dataId) return void res.json({ ok: true, ignorado: true });

    const avisoId = requestId ?? `${dataId}:${req.get('x-signature')}`;
    const { rows: ja } = await banco.query('SELECT 1 FROM avisos_pagamento WHERE provedor = $1 AND aviso_id = $2', ['mercadopago', avisoId]);
    if (ja[0]) return void res.json({ ok: true, repetido: true });
    // Se der erro aqui, responde 500 e o Mercado Pago tenta de novo mais tarde (não se perde venda).
    const resultado = await processarPagamento(banco, op.provedor, dataId, ctx());
    await banco.query(
      `INSERT INTO avisos_pagamento (provedor, aviso_id, pagamento_id, recebido_em, resultado) VALUES ('mercadopago', $1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [avisoId, dataId, op.agora(), resultado],
    );
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- checkout simulado
  if (op.provedor.nome === 'simulado') {
    const sim = op.provedor as ReturnType<typeof pagamentoSimulado>;
    async function pedidoPendente(codigo: string) {
      const { rows } = await banco.query<Pedido & { titulo: string }>(
        `SELECT p.*, c.titulo FROM pedidos p JOIN cursos c ON c.id = p.curso_id WHERE p.codigo = $1`,
        [codigo],
      );
      if (!rows[0]) throw naoEncontrado('Pedido');
      return rows[0];
    }
    r.get('/pagamentos/simulado/:codigo', async (req, res) => {
      const p = await pedidoPendente(req.params.codigo);
      res.json({ codigo: p.codigo, titulo: p.titulo, total_centavos: p.total_centavos, status: p.status, email: p.email });
    });
    r.post('/pagamentos/simulado/:codigo', async (req, res) => {
      const { resultado } = z.object({ resultado: z.enum(['pix', 'cartao', 'recusado']) }).parse(req.body);
      const p = await pedidoPendente(req.params.codigo);
      const pag = sim.pagar(p.codigo, p.total_centavos, resultado);
      // Mesmo caminho do aviso real: consulta o "provedor" e aplica.
      res.json({ resultado: await processarPagamento(banco, sim, pag.id, ctx()) });
    });
  }

  // ---------------------------------------------------------------- minhas compras + garantia
  r.get('/meus-pedidos', async (_req, res) => {
    const u = usuarioDe(res);
    const { rows } = await banco.query<{ aprovado_em: Date | null; status: string }>(
      `SELECT p.codigo, p.status, p.total_centavos, p.desconto_centavos, p.metodo, p.criado_em, p.aprovado_em, p.reembolsado_em,
              c.titulo, c.slug, (SELECT garantia_dias FROM config) AS garantia_dias
         FROM pedidos p JOIN cursos c ON c.id = p.curso_id
        WHERE (p.usuario_id = $1 OR p.email = $2) AND p.status <> 'pendente'
        ORDER BY p.criado_em DESC`,
      [u.id, u.email],
    );
    const agora = op.agora().getTime();
    res.json(
      rows.map((p) => {
        const { garantia_dias, ...resto } = p as typeof p & { garantia_dias: number };
        const ate = p.aprovado_em ? new Date(new Date(p.aprovado_em).getTime() + garantia_dias * 86_400_000) : null;
        return { ...resto, garantia_ate: ate, pode_reembolsar: p.status === 'aprovado' && !!ate && ate.getTime() > agora };
      }),
    );
  });

  r.post('/meus-pedidos/:codigo/reembolso', async (req, res) => {
    const u = usuarioDe(res);
    const { motivo } = z.object({ motivo: z.string().trim().max(500).default('') }).parse(req.body);
    const { rows } = await banco.query<Pedido & { garantia_dias: number }>(
      `SELECT p.*, (SELECT garantia_dias FROM config) AS garantia_dias FROM pedidos p
        WHERE p.codigo = $1 AND (p.usuario_id = $2 OR p.email = $3)`,
      [req.params.codigo, u.id, u.email],
    );
    const p = rows[0];
    if (!p) throw naoEncontrado('Pedido');
    const limite = p.aprovado_em ? new Date(p.aprovado_em).getTime() + p.garantia_dias * 86_400_000 : 0;
    if (p.status === 'aprovado' && op.agora().getTime() > limite) {
      throw new ErroHttp(400, `O prazo de garantia (${p.garantia_dias} dias) já terminou. Fale com o suporte.`);
    }
    await reembolsar(banco, op.provedor, p, motivo || 'Garantia', ctx());
    res.json({ ok: true });
  });

  return r;
}
