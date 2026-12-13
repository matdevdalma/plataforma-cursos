import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assinaturaValida, mercadoPago } from '../src/pagamento/mercadopago.js';
import { pagamentoSimulado } from '../src/pagamento/simulado.js';
import { DIA, criarAmbiente } from './ajuda.js';

const URL_SITE = 'http://localhost:5173';
const SEGREDO = 'segredo-do-webhook-de-teste';

async function ambienteSimulado() {
  const sim = pagamentoSimulado(URL_SITE);
  const amb = await criarAmbiente({ pagamento: sim });
  return { ...amb, sim };
}

/** Compra pelo checkout simulado e devolve o código do pedido. */
async function comprar(
  amb: Awaited<ReturnType<typeof ambienteSimulado>>,
  dados: Record<string, unknown> = {},
  resultado: 'pix' | 'cartao' | 'recusado' = 'pix',
  navegador = amb.navegador(),
) {
  const c = await navegador
    .post('/api/checkout')
    .send({ curso: 'temakeria-em-casa', nome: 'Rita Prado', email: 'rita@exemplo.com', aceite: true, ...dados });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  if (c.body.url.includes('/pagamento-simulado/')) {
    const r = await amb.navegador().post(`/api/pagamentos/simulado/${c.body.codigo}`).send({ resultado });
    expect(r.status).toBe(200);
  }
  return c.body.codigo as string;
}

describe('checkout', () => {
  it('compra sem conta: cria a conta sem senha, matricula e manda o link para criar a senha', async () => {
    const amb = await ambienteSimulado();
    const codigo = await comprar(amb);
    const pedido = await amb.navegador().get(`/api/pedidos/${codigo}`);
    expect(pedido.body).toMatchObject({ status: 'aprovado', conta_nova: true, slug: 'temakeria-em-casa', email: 'ri•••@exemplo.com' });

    const email = amb.correio.enviados.at(-1)!;
    expect(email.para).toBe('rita@exemplo.com');
    const token = email.texto.match(/#\/redefinir\/([\w-]+)/)![1]!;
    // A conta nasce sem senha: ninguém entra até ela criar a dela.
    expect((await amb.navegador().post('/api/auth/login').send({ email: 'rita@exemplo.com', senha: '!' })).status).toBe(401);

    const n = amb.navegador();
    expect((await n.post('/api/auth/redefinir').send({ token, senha: 'Gergelim-Torrado-Nori-8' })).status).toBe(200);
    const cursos = (await n.get('/api/cursos')).body;
    expect(cursos.find((c: { slug: string }) => c.slug === 'temakeria-em-casa').tem_acesso).toBe(true);
  });

  it('aluna logada compra; quem já tem acesso não compra de novo; termos são obrigatórios', async () => {
    const amb = await ambienteSimulado();
    const ana = await amb.aluna();
    expect((await ana.post('/api/checkout').send({ curso: 'temakeria-em-casa' })).status).toBe(400); // sem aceite
    await comprar(amb, {}, 'cartao', ana);
    expect(amb.correio.enviados.at(-1)!.assunto).toMatch(/Acesso liberado/);
    expect((await ana.post('/api/checkout').send({ curso: 'temakeria-em-casa', aceite: true })).status).toBe(409);
    expect((await ana.post('/api/checkout').send({ curso: 'sushi-em-casa', aceite: true })).status).toBe(409);
  });

  it('pagamento recusado não libera nada', async () => {
    const amb = await ambienteSimulado();
    const codigo = await comprar(amb, {}, 'recusado');
    expect((await amb.navegador().get(`/api/pedidos/${codigo}`)).body.status).toBe('recusado');
    const { rows } = await amb.banco.query(`SELECT 1 FROM usuarios WHERE email = 'rita@exemplo.com'`);
    expect(rows).toHaveLength(0);
  });

  it('cupons: percentual, esgotado, vencido, de outro curso e de 100% (libera sem pagamento)', async () => {
    const amb = await ambienteSimulado();
    const chef = await amb.admin();
    const criar = (c: Record<string, unknown>) => chef.post('/api/admin/cupons').send(c);
    expect((await criar({ codigo: 'sushi20', tipo: 'percentual', valor: 20 })).status).toBe(201);
    expect((await criar({ codigo: 'SUSHI20', tipo: 'percentual', valor: 10 })).status).toBe(409); // já existe
    expect((await criar({ codigo: 'DEMAIS', tipo: 'percentual', valor: 150 })).status).toBe(400);
    await criar({ codigo: 'UMAVEZ', tipo: 'valor', valor: 5000, max_usos: 1 });
    await criar({ codigo: 'ONTEM', tipo: 'percentual', valor: 50, valido_ate: new Date(amb.agora().getTime() - DIA).toISOString() });
    const { rows } = await amb.banco.query<{ id: number }>(`SELECT id FROM cursos WHERE slug = 'sushi-em-casa'`);
    await criar({ codigo: 'SOSUSHI', tipo: 'percentual', valor: 30, curso_id: rows[0]!.id });
    await criar({ codigo: 'CORTESIA', tipo: 'percentual', valor: 100 });

    const validar = (cupom: string) => amb.navegador().post('/api/cupons/validar').send({ curso: 'temakeria-em-casa', cupom });
    expect((await validar('sushi20')).body).toMatchObject({ preco: 14700, desconto: 2940, total: 11760 });
    expect((await validar('ONTEM')).status).toBe(400);
    expect((await validar('SOSUSHI')).status).toBe(400);
    expect((await validar('NAOEXISTE')).body.erro).toBe('Cupom inválido ou expirado.');

    await comprar(amb, { cupom: 'UMAVEZ' });
    expect((await validar('UMAVEZ')).status).toBe(400); // esgotou

    // 100%: nem passa pelo pagamento.
    const n = amb.navegador();
    const c = await n.post('/api/checkout').send({ curso: 'temakeria-em-casa', nome: 'Gil', email: 'gil@exemplo.com', cupom: 'CORTESIA', aceite: true });
    expect(c.body.url).toContain('/#/obrigado/');
    expect((await n.get(`/api/pedidos/${c.body.codigo}`)).body.status).toBe('aprovado');
  });
});

describe('garantia e estorno', () => {
  it('reembolso dentro de 7 dias revoga o acesso; depois do prazo, não', async () => {
    const amb = await ambienteSimulado();
    const ana = await amb.aluna();
    const codigo = await comprar(amb, {}, 'cartao', ana);
    const pedidos = (await ana.get('/api/meus-pedidos')).body;
    expect(pedidos[0]).toMatchObject({ codigo, status: 'aprovado', pode_reembolsar: true });

    amb.avancar(6 * DIA);
    expect((await ana.post(`/api/meus-pedidos/${codigo}/reembolso`).send({ motivo: 'Não era o que eu esperava' })).status).toBe(200);
    expect((await ana.get('/api/cursos')).body.find((c: { slug: string }) => c.slug === 'temakeria-em-casa').tem_acesso).toBe(false);
    // O aviso de "reembolsado" que chega depois não muda mais nada.
    const pag = (await amb.banco.query<{ pagamento_id: string }>('SELECT pagamento_id FROM pedidos WHERE codigo = $1', [codigo])).rows[0]!;
    expect((await amb.sim.consultar(pag.pagamento_id))?.status).toBe('reembolsado');

    // Segunda compra, e o prazo passa.
    const outro = await comprar(amb, {}, 'pix', ana);
    amb.avancar(8 * DIA);
    const r = await ana.post(`/api/meus-pedidos/${outro}/reembolso`).send({});
    expect(r.status).toBe(400);
    expect(r.body.erro).toMatch(/7 dias/);
  });
});

describe('Mercado Pago', () => {
  /** API do Mercado Pago de mentira (fetch falso) para testar o provedor real sem internet. */
  function mpFalso() {
    const pagamentos = new Map<string, Record<string, unknown>>();
    const chamadas: { metodo: string; url: string; corpo: unknown }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      chamadas.push({ metodo: init.method ?? 'GET', url, corpo: init.body ? JSON.parse(String(init.body)) : undefined });
      const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status });
      if (url.endsWith('/checkout/preferences')) return resposta(201, { id: 'pref1', init_point: 'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref1' });
      const m = url.match(/\/v1\/payments\/(\d+)(\/refunds)?$/);
      if (m && m[2]) {
        pagamentos.get(m[1]!)!.status = 'refunded';
        return resposta(201, { id: 1 });
      }
      if (m) return pagamentos.has(m[1]!) ? resposta(200, pagamentos.get(m[1]!)) : resposta(404, {});
      return resposta(500, {});
    }) as unknown as typeof fetch;
    return { f, pagamentos, chamadas };
  }

  function assinar(dataId: string, requestId: string, ts: number) {
    const v1 = createHmac('sha256', SEGREDO).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest('hex');
    return `ts=${ts},v1=${v1}`;
  }

  it('assinatura do aviso: confere HMAC, rejeita adulterada e velha', () => {
    const agora = new Date('2027-01-14T12:00:00Z');
    const ts = Math.floor(agora.getTime() / 1000);
    const base = { segredo: SEGREDO, requestId: 'req-1', dataId: '123', agora };
    expect(assinaturaValida({ ...base, assinatura: assinar('123', 'req-1', ts) })).toBe(true);
    expect(assinaturaValida({ ...base, dataId: '124', assinatura: assinar('123', 'req-1', ts) })).toBe(false);
    expect(assinaturaValida({ ...base, assinatura: assinar('123', 'req-1', ts - 3600) })).toBe(false);
    expect(assinaturaValida({ ...base, assinatura: 'ts=1,v1=abc' })).toBe(false);
    expect(assinaturaValida({ ...base, assinatura: undefined })).toBe(false);
  });

  it('checkout cria a preferência; aviso assinado libera; aviso repetido não duplica; valor errado não libera', async () => {
    const mp = mpFalso();
    const amb = await criarAmbiente({ pagamento: mercadoPago({ token: 'TEST-123', fetch: mp.f }), segredoAvisoMp: SEGREDO });
    const c = await amb.navegador().post('/api/checkout').send({ curso: 'temakeria-em-casa', nome: 'Rita Prado', email: 'rita@exemplo.com', aceite: true });
    expect(c.status).toBe(201);
    expect(c.body.url).toContain('mercadopago.com.br');
    const pref = mp.chamadas[0]!;
    expect(pref.corpo).toMatchObject({
      external_reference: c.body.codigo,
      items: [{ unit_price: 147, currency_id: 'BRL', quantity: 1 }],
      notification_url: `${URL_SITE}/api/pagamentos/aviso/mercadopago`,
    });

    const ts = Math.floor(amb.agora().getTime() / 1000);
    const aviso = (id: string, req: string, assinatura = assinar(id, req, ts)) =>
      amb.navegador().post(`/api/pagamentos/aviso/mercadopago?data.id=${id}&type=payment`)
        .set('x-signature', assinatura).set('x-request-id', req).send({ type: 'payment', data: { id } });

    // Sem assinatura válida: 401 (e nada acontece).
    expect((await aviso('555', 'r0', 'ts=1,v1=' + '0'.repeat(64))).status).toBe(401);

    // Alguém pagou MENOS (preferência adulterada): não libera.
    mp.pagamentos.set('555', { id: 555, status: 'approved', external_reference: c.body.codigo, transaction_amount: 1, payment_type_id: 'pix' });
    expect((await aviso('555', 'r1')).status).toBe(200);
    expect((await amb.navegador().get(`/api/pedidos/${c.body.codigo}`)).body.status).toBe('pendente');

    // Segundo pedido, pago certo.
    const c2 = await amb.navegador().post('/api/checkout').send({ curso: 'temakeria-em-casa', nome: 'Rita Prado', email: 'rita@exemplo.com', aceite: true });
    mp.pagamentos.set('777', { id: 777, status: 'approved', external_reference: c2.body.codigo, transaction_amount: 147, payment_type_id: 'pix' });
    expect((await aviso('777', 'r2')).status).toBe(200);
    expect((await aviso('777', 'r2')).body.repetido).toBe(true);
    expect((await aviso('777', 'r3')).status).toBe(200); // outro aviso do mesmo pagamento
    const { rows } = await amb.banco.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM matriculas m JOIN usuarios u ON u.id = m.usuario_id WHERE u.email = 'rita@exemplo.com'`,
    );
    expect(rows[0]!.n).toBe(1);
    expect(amb.correio.enviados.filter((e) => e.para === 'rita@exemplo.com')).toHaveLength(1);

    // Chargeback (contestação no cartão): revoga.
    mp.pagamentos.get('777')!.status = 'charged_back';
    await aviso('777', 'r4');
    expect((await amb.navegador().get(`/api/pedidos/${c2.body.codigo}`)).body.status).toBe('contestado');
    const { rows: m } = await amb.banco.query<{ revogada: boolean }>(
      `SELECT m.revogada_em IS NOT NULL AS revogada FROM matriculas m JOIN usuarios u ON u.id = m.usuario_id WHERE u.email = 'rita@exemplo.com'`,
    );
    expect(m[0]!.revogada).toBe(true);
    const painel = (await (await amb.admin()).get('/api/admin/painel')).body;
    expect(painel.contestados[0]).toMatchObject({ codigo: c2.body.codigo });
  });

  it('reembolso pela garantia chama a API de estorno do Mercado Pago', async () => {
    const mp = mpFalso();
    const amb = await criarAmbiente({ pagamento: mercadoPago({ token: 'TEST-123', fetch: mp.f }), segredoAvisoMp: SEGREDO });
    const ana = await amb.aluna();
    const c = await ana.post('/api/checkout').send({ curso: 'temakeria-em-casa', aceite: true });
    mp.pagamentos.set('900', { id: 900, status: 'approved', external_reference: c.body.codigo, transaction_amount: 147, payment_type_id: 'credit_card' });
    const ts = Math.floor(amb.agora().getTime() / 1000);
    await amb.navegador().post('/api/pagamentos/aviso/mercadopago?data.id=900&type=payment').set('x-signature', assinar('900', 'q1', ts)).set('x-request-id', 'q1').send({});
    expect((await ana.post(`/api/meus-pedidos/${c.body.codigo}/reembolso`).send({})).status).toBe(200);
    expect(mp.chamadas.some((x) => x.metodo === 'POST' && x.url.endsWith('/v1/payments/900/refunds'))).toBe(true);
  });
});

describe('painel do criador', () => {
  it('vendas e visão geral; só admin', async () => {
    const amb = await ambienteSimulado();
    const chef = await amb.admin();
    // A turma de demonstração já tem vendas: o teste mede a diferença.
    const antes = (await chef.get('/api/admin/vendas?dias=30')).body;
    const antesPainel = (await chef.get('/api/admin/painel')).body;
    expect(antes.aprovados).toBeGreaterThan(0);
    await comprar(amb);
    expect((await (await amb.aluna()).get('/api/admin/vendas')).status).toBe(403);
    const v = (await chef.get('/api/admin/vendas?dias=30')).body;
    expect(v.receita - antes.receita).toBe(14700);
    expect(v.aprovados - antes.aprovados).toBe(1);
    expect(v.ticket_medio).toBe(Math.round(v.receita / v.aprovados));
    const pix = (l: { metodo: string; vendas: number }[]) => l.find((x) => x.metodo === 'pix')?.vendas ?? 0;
    expect(pix(v.por_metodo) - pix(antes.por_metodo)).toBe(1);
    const p = (await chef.get('/api/admin/painel')).body;
    expect(p.receita_30d - antesPainel.receita_30d).toBe(14700);
    expect(p.retencao.length).toBe(11);
    expect(p.retencao[0].concluiram).toBeGreaterThan(0);
    // A dúvida da Helena (turma de demonstração) ainda não teve resposta da equipe.
    expect(p.duvidas.some((d: { texto: string }) => d.texto.includes('agulhinha'))).toBe(true);
  });
});
