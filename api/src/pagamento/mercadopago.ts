import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { statusMercadoPago, type Pagamento, type Provedor } from './provedor.js';

const API = 'https://api.mercadopago.com';

/**
 * Mercado Pago, Checkout Pro. Só chamadas HTTP (sem SDK):
 *   POST /checkout/preferences          cria a cobrança → init_point (página do MP com Pix e cartão)
 *   GET  /v1/payments/:id               consulta o pagamento (fonte da verdade)
 *   POST /v1/payments/:id/refunds       reembolso total
 *
 * O Access Token é SECRETO: fica só no servidor (.env), nunca no site.
 */
export function mercadoPago(op: { token: string; fetch?: typeof fetch; descricaoFatura?: string }): Provedor {
  const f = op.fetch ?? fetch;
  async function chamar(metodo: string, caminho: string, corpo?: unknown) {
    const r = await f(`${API}${caminho}`, {
      method: metodo,
      headers: {
        authorization: `Bearer ${op.token}`,
        'content-type': 'application/json',
        // Se a rede falhar e repetirmos, o MP não cria a cobrança/reembolso duas vezes.
        ...(metodo === 'POST' ? { 'x-idempotency-key': randomUUID() } : {}),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(15_000),
    });
    const texto = await r.text();
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}: ${texto.slice(0, 300)}`);
    return JSON.parse(texto) as Record<string, unknown>;
  }

  return {
    nome: 'mercadopago',
    async criarCheckout(pedido, urls) {
      const pref = await chamar('POST', '/checkout/preferences', {
        items: [
          { id: pedido.codigo, title: pedido.titulo, quantity: 1, currency_id: 'BRL', unit_price: pedido.total_centavos / 100 },
        ],
        payer: { name: pedido.nome, email: pedido.email },
        external_reference: pedido.codigo,
        back_urls: { success: urls.retorno, pending: urls.retorno, failure: urls.retorno },
        auto_return: 'approved',
        notification_url: urls.aviso,
        statement_descriptor: op.descricaoFatura?.slice(0, 13),
        payment_methods: { installments: 12 },
      });
      const url = pref?.init_point;
      if (typeof url !== 'string') throw new Error('Mercado Pago não devolveu o link do checkout.');
      return { url };
    },
    async consultar(id): Promise<Pagamento | null> {
      if (!/^\d{1,20}$/.test(id)) return null;
      const p = await chamar('GET', `/v1/payments/${id}`);
      if (!p) return null;
      return {
        id: String(p.id),
        status: statusMercadoPago(String(p.status)),
        referencia: String(p.external_reference ?? ''),
        valor_centavos: Math.round(Number(p.transaction_amount ?? 0) * 100),
        metodo: String(p.payment_type_id ?? p.payment_method_id ?? ''),
      };
    },
    async reembolsar(id) {
      await chamar('POST', `/v1/payments/${id}/refunds`, {});
    },
  };
}

/**
 * Confere a assinatura do aviso (webhook) do Mercado Pago.
 *
 * Cabeçalho x-signature: "ts=1704908010,v1=<hmac>". O HMAC-SHA256 (com a "assinatura secreta"
 * do painel do MP) é feito sobre o texto "id:<data.id>;request-id:<x-request-id>;ts:<ts>;".
 * Sem isso, qualquer um poderia chamar nosso webhook. (Mesmo assim, nunca confiamos no corpo:
 * o pagamento é consultado na API do MP.)
 */
export function assinaturaValida(op: {
  segredo: string;
  assinatura: string | undefined;
  requestId: string | undefined;
  dataId: string;
  agora: Date;
  toleranciaSeg?: number;
}): boolean {
  if (!op.assinatura || !op.segredo) return false;
  const partes = Object.fromEntries(
    op.assinatura.split(',').map((p) => {
      const [k, ...v] = p.trim().split('=');
      return [k, v.join('=')];
    }),
  );
  const ts = partes.ts;
  const v1 = partes.v1;
  if (!ts || !v1 || !/^\d+$/.test(ts) || !/^[0-9a-f]{64}$/.test(v1)) return false;

  // Aviso velho demais = possível repetição de um aviso capturado. (ts pode vir em s ou ms.)
  const tsMs = Number(ts) > 1e12 ? Number(ts) : Number(ts) * 1000;
  if (Math.abs(op.agora.getTime() - tsMs) > (op.toleranciaSeg ?? 15 * 60) * 1000) return false;

  // O MP pede o id em minúsculas quando é alfanumérico.
  const id = /^[a-zA-Z0-9]+$/.test(op.dataId) ? op.dataId.toLowerCase() : op.dataId;
  let manifesto = `id:${id};`;
  if (op.requestId) manifesto += `request-id:${op.requestId};`;
  manifesto += `ts:${ts};`;
  const esperado = createHmac('sha256', op.segredo).update(manifesto).digest();
  return timingSafeEqual(esperado, Buffer.from(v1, 'hex'));
}
