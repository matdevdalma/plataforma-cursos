import type { Banco } from '../banco.js';
import type { Correio } from '../email.js';
import { ErroHttp } from '../erros.js';
import { hashToken, novoToken } from '../seguranca/tokens.js';
import type { Provedor } from './provedor.js';

/** Link "crie sua senha" de quem comprou sem ter conta: 7 dias (a pessoa pode ver o e-mail depois). */
const VALIDADE_PRIMEIRA_SENHA_MS = 7 * 24 * 60 * 60 * 1000;

export interface Pedido {
  id: number;
  codigo: string;
  curso_id: number;
  usuario_id: number | null;
  nome: string;
  email: string;
  cupom_id: number | null;
  total_centavos: number;
  status: string;
  provedor: string;
  pagamento_id: string | null;
  aprovado_em: Date | null;
}

export interface Contexto {
  agora: Date;
  correio: Correio;
  urlPublica: string;
}

// ------------------------------------------------------------------ preço
export async function calcularPreco(banco: Banco, cursoId: number, precoCentavos: number, codigo: string | undefined, agora: Date) {
  if (!codigo) return { preco: precoCentavos, desconto: 0, total: precoCentavos, cupom: null };
  const { rows } = await banco.query<{
    id: number; codigo: string; tipo: string; valor: number; curso_id: number | null;
    valido_ate: Date | null; max_usos: number | null; usos: number; ativo: boolean;
  }>('SELECT * FROM cupons WHERE codigo = $1', [codigo.trim().toUpperCase()]);
  const c = rows[0];
  // Mesma mensagem para "não existe" e "não vale": não ajuda quem tenta adivinhar cupons.
  const invalido = new ErroHttp(400, 'Cupom inválido ou expirado.');
  if (!c || !c.ativo) throw invalido;
  if (c.curso_id !== null && c.curso_id !== cursoId) throw invalido;
  if (c.valido_ate && new Date(c.valido_ate) <= agora) throw invalido;
  if (c.max_usos !== null && c.usos >= c.max_usos) throw invalido;
  const desconto = Math.min(precoCentavos, c.tipo === 'percentual' ? Math.round((precoCentavos * c.valor) / 100) : c.valor);
  return { preco: precoCentavos, desconto, total: precoCentavos - desconto, cupom: { id: c.id, codigo: c.codigo } };
}

// ------------------------------------------------------------------ liberar
/**
 * Pagamento aprovado: acha (ou cria) a conta pelo e-mail, matricula, conta o uso do cupom
 * e manda o e-mail. Chamado dentro de uma transação. Idempotente: pedido já aprovado não repete.
 */
async function liberar(tx: Banco, p: Pedido, ctx: Contexto, pag: { id: string | null; metodo: string }) {
  const { rows: cursos } = await tx.query<{ titulo: string; acesso_dias: number | null; slug: string }>(
    'SELECT titulo, acesso_dias, slug FROM cursos WHERE id = $1',
    [p.curso_id],
  );
  const curso = cursos[0]!;

  let usuarioId = p.usuario_id;
  let contaNova = false;
  if (usuarioId === null) {
    const { rows } = await tx.query<{ id: number }>('SELECT id FROM usuarios WHERE email = $1 AND excluido_em IS NULL', [p.email]);
    usuarioId = rows[0]?.id ?? null;
  }
  if (usuarioId === null) {
    // Comprou sem conta: cria agora, SEM senha ("!" nunca confere). O e-mail leva o link para criar.
    const { rows } = await tx.query<{ id: number }>(
      `INSERT INTO usuarios (nome, email, senha_hash, criado_em) VALUES ($1, $2, '!', $3) RETURNING id`,
      [p.nome, p.email, ctx.agora],
    );
    usuarioId = rows[0]!.id;
    contaNova = true;
  }

  const valida = curso.acesso_dias ? new Date(ctx.agora.getTime() + curso.acesso_dias * 86_400_000) : null;
  await tx.query(
    `INSERT INTO matriculas (usuario_id, curso_id, origem, criada_em, valida_ate, pedido_id)
     VALUES ($1, $2, 'compra', $3, $4, $5)
     ON CONFLICT (usuario_id, curso_id) DO UPDATE
        SET origem = 'compra', revogada_em = NULL, valida_ate = EXCLUDED.valida_ate, pedido_id = EXCLUDED.pedido_id,
            criada_em = CASE WHEN matriculas.revogada_em IS NULL THEN matriculas.criada_em ELSE EXCLUDED.criada_em END`,
    [usuarioId, p.curso_id, ctx.agora, valida, p.id],
  );
  await tx.query(
    `UPDATE pedidos SET status = 'aprovado', aprovado_em = $2, usuario_id = $3, pagamento_id = coalesce($4, pagamento_id),
            metodo = $5, conta_nova = $6 WHERE id = $1`,
    [p.id, ctx.agora, usuarioId, pag.id, pag.metodo, contaNova],
  );
  if (p.cupom_id) await tx.query('UPDATE cupons SET usos = usos + 1 WHERE id = $1', [p.cupom_id]);

  const primeiro = p.nome.split(' ')[0];
  if (contaNova) {
    const token = novoToken();
    await tx.query('INSERT INTO redefinicoes_senha (usuario_id, token_hash, expira_em) VALUES ($1, $2, $3)', [
      usuarioId, hashToken(token), new Date(ctx.agora.getTime() + VALIDADE_PRIMEIRA_SENHA_MS),
    ]);
    await ctx.correio.enviar({
      para: p.email,
      assunto: `Seu acesso: ${curso.titulo}`,
      texto:
        `Olá, ${primeiro}! Pagamento confirmado. 🎉\n\nCrie sua senha para entrar no curso (o link vale 7 dias e funciona uma vez):\n` +
        `${ctx.urlPublica}/#/redefinir/${token}\n\nPedido ${p.codigo}. Garantia: se não gostar, peça o reembolso em "Minha conta" dentro do prazo.`,
    });
  } else {
    await ctx.correio.enviar({
      para: p.email,
      assunto: `Acesso liberado: ${curso.titulo}`,
      texto: `Olá, ${primeiro}! Pagamento confirmado e o curso já está na sua conta:\n${ctx.urlPublica}/#/curso/${curso.slug}\n\nPedido ${p.codigo}.`,
    });
  }
}

/** Reembolso ou contestação: o pedido muda e a matrícula DAQUELE pedido é revogada. */
async function revogar(tx: Banco, p: Pedido, status: 'reembolsado' | 'contestado', ctx: Contexto, motivo?: string) {
  await tx.query(
    `UPDATE pedidos SET status = $2, reembolsado_em = coalesce(reembolsado_em, $3), motivo_reembolso = coalesce($4, motivo_reembolso)
      WHERE id = $1`,
    [p.id, status, ctx.agora, motivo ?? null],
  );
  await tx.query('UPDATE matriculas SET revogada_em = $2 WHERE pedido_id = $1 AND revogada_em IS NULL', [p.id, ctx.agora]);
}

// ------------------------------------------------------------------ processar aviso
/**
 * O coração da venda. Recebe só o ID do pagamento (de um aviso/webhook), consulta o provedor
 * e aplica o resultado. Seguro contra:
 *  - aviso falso: o corpo do aviso é ignorado, vale o que a API do provedor diz;
 *  - aviso repetido: cada transição só acontece uma vez (pedido já aprovado não libera de novo);
 *  - valor adulterado: pago diferente do total do pedido não libera.
 */
export async function processarPagamento(banco: Banco, provedor: Provedor, pagamentoId: string, ctx: Contexto): Promise<string> {
  const pag = await provedor.consultar(pagamentoId);
  if (!pag) return 'pagamento não encontrado';

  return banco.transacao(async (tx) => {
    // FOR UPDATE: dois avisos do mesmo pagamento ao mesmo tempo processam um de cada vez.
    const { rows } = await tx.query<Pedido>('SELECT * FROM pedidos WHERE codigo = $1 FOR UPDATE', [pag.referencia]);
    const p = rows[0];
    if (!p) return 'pedido não encontrado';
    if (p.pagamento_id && p.pagamento_id !== pag.id && pag.status === 'aprovado') return 'pedido já pago por outro pagamento';

    switch (pag.status) {
      case 'aprovado':
        if (p.status !== 'pendente' && p.status !== 'recusado' && p.status !== 'cancelado') return `já ${p.status}`;
        if (pag.valor_centavos !== p.total_centavos) {
          await tx.query(`UPDATE pedidos SET pagamento_id = $2 WHERE id = $1`, [p.id, pag.id]);
          console.error(`Pedido ${p.codigo}: pago ${pag.valor_centavos}, esperado ${p.total_centavos}. NÃO liberado.`);
          return 'valor divergente';
        }
        await liberar(tx, p, ctx, { id: pag.id, metodo: pag.metodo });
        return 'aprovado';
      case 'reembolsado':
      case 'contestado':
        if (p.status === pag.status) return `já ${p.status}`;
        if (p.status !== 'aprovado') {
          await tx.query('UPDATE pedidos SET status = $2, pagamento_id = $3 WHERE id = $1', [p.id, pag.status, pag.id]);
          return pag.status;
        }
        await revogar(tx, p, pag.status, ctx);
        return pag.status;
      case 'recusado':
      case 'cancelado':
        if (p.status === 'pendente') await tx.query('UPDATE pedidos SET status = $2, pagamento_id = $3 WHERE id = $1', [p.id, pag.status, pag.id]);
        return pag.status;
      default:
        return 'pendente';
    }
  });
}

/** Pedido de valor zero (cupom de 100%): libera na hora, sem provedor. */
export async function liberarGratis(banco: Banco, pedidoId: number, ctx: Contexto) {
  await banco.transacao(async (tx) => {
    const { rows } = await tx.query<Pedido>('SELECT * FROM pedidos WHERE id = $1 FOR UPDATE', [pedidoId]);
    if (rows[0]?.status === 'pendente') await liberar(tx, rows[0], ctx, { id: null, metodo: 'cupom' });
  });
}

/**
 * Garantia: devolve o dinheiro no provedor e revoga o acesso na hora (o aviso de "refunded"
 * que chega depois não muda mais nada).
 */
export async function reembolsar(banco: Banco, provedor: Provedor, p: Pedido, motivo: string, ctx: Contexto) {
  if (p.status !== 'aprovado') throw new ErroHttp(400, 'Este pedido não pode ser reembolsado.');
  if (p.pagamento_id && p.provedor !== 'gratis') await provedor.reembolsar(p.pagamento_id);
  await banco.transacao((tx) => revogar(tx, p, 'reembolsado', ctx, motivo));
  await ctx.correio.enviar({
    para: p.email,
    assunto: 'Reembolso confirmado',
    texto: `Olá, ${p.nome.split(' ')[0]}. O reembolso do pedido ${p.codigo} foi solicitado e o acesso ao curso foi encerrado.\n` +
      'O valor volta pelo mesmo meio de pagamento (no cartão, pode levar até 2 faturas).',
  });
}
