import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { criarAmbiente, DEMO, MIN, SENHA_VAZADA } from './ajuda.js';

const NOVO = { nome: 'Carla Mendes', email: 'Carla@Exemplo.com ', senha: 'Gengibre-Rosa-Na-Mesa-8' };

describe('cadastro com senha forte', () => {
  it('cria a conta, já entra e guarda o e-mail em minúsculas', async () => {
    const amb = await criarAmbiente();
    const n = amb.navegador();
    const r = await n.post('/api/auth/cadastro').send(NOVO);
    expect(r.status).toBe(201);

    const cookie = r.headers['set-cookie']![0]!;
    expect(cookie).toMatch(/^sessao=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);

    const eu = await n.get('/api/auth/eu');
    expect(eu.body).toMatchObject({ nome: 'Carla Mendes', email: 'carla@exemplo.com', papel: 'aluno' });
    expect(eu.body).not.toHaveProperty('senha_hash');
  });

  it.each([
    ['curta', 'Ab1!xyz'],
    ['comum', 'senha123456'],
    ['sequência de teclado', 'qwertyuiop1'],
    ['contém o próprio nome', 'carlamendes2027'],
  ])('recusa senha %s, explicando o motivo', async (_caso, senha) => {
    const amb = await criarAmbiente();
    const r = await amb.navegador().post('/api/auth/cadastro').send({ ...NOVO, senha });
    expect(r.status).toBe(400);
    expect(r.body.erro).toBe('Senha fraca');
    expect(r.body.problemas.length).toBeGreaterThan(0);
  });

  it('recusa senha que apareceu em vazamentos', async () => {
    const amb = await criarAmbiente();
    const r = await amb.navegador().post('/api/auth/cadastro').send({ ...NOVO, senha: SENHA_VAZADA });
    expect(r.status).toBe(400);
    expect(r.body.problemas[0]).toMatch(/vazamentos/);
  });

  it('não deixa duas contas com o mesmo e-mail (maiúsculas não enganam)', async () => {
    const amb = await criarAmbiente();
    const r = await amb.navegador().post('/api/auth/cadastro').send({ ...NOVO, email: 'ANA@demo.local'.replace('ANA', 'ALUNA') });
    expect(r.status).toBe(409);
  });

  it('respeita o cadastro fechado (acesso só por compra)', async () => {
    const amb = await criarAmbiente();
    await amb.banco.query('UPDATE config SET cadastro_aberto = false');
    const r = await amb.navegador().post('/api/auth/cadastro').send(NOVO);
    expect(r.status).toBe(403);
  });
});

describe('login', () => {
  it('mesma mensagem para e-mail inexistente e senha errada', async () => {
    const amb = await criarAmbiente();
    const a = await amb.navegador().post('/api/auth/login').send({ email: 'ninguem@x.com', senha: 'qualquer-coisa' });
    const b = await amb.navegador().post('/api/auth/login').send({ email: DEMO.aluno.email, senha: 'errada-errada' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
  });

  it('5 senhas erradas travam a conta por 15 min, mesmo com a senha certa', async () => {
    const amb = await criarAmbiente();
    for (let i = 0; i < 5; i++) {
      await amb.navegador().post('/api/auth/login').send({ email: DEMO.aluno.email, senha: `errada-${i}-xxxx` });
    }
    const travado = await amb.navegador().post('/api/auth/login').send({ email: DEMO.aluno.email, senha: DEMO.aluno.senha });
    expect(travado.status).toBe(429);
    expect(travado.body.erro).toMatch(/15 min/);

    amb.avancar(15 * MIN + 1000);
    await amb.aluna(); // lança se não conseguir
  });

  it('limita tentativas por IP', async () => {
    const amb = await criarAmbiente({ limiteLoginIp: 3 });
    for (let i = 0; i < 3; i++) await amb.navegador().post('/api/auth/login').send({ email: `x${i}@x.com`, senha: 'qualquer-uma' });
    const r = await amb.navegador().post('/api/auth/login').send({ email: 'y@x.com', senha: 'qualquer-uma' });
    expect(r.status).toBe(429);
  });

  it('conta suspensa não entra', async () => {
    const amb = await criarAmbiente();
    await amb.banco.query('UPDATE usuarios SET bloqueado_em = now() WHERE email = $1', [DEMO.aluno.email]);
    const r = await amb.navegador().post('/api/auth/login').send({ email: DEMO.aluno.email, senha: DEMO.aluno.senha });
    expect(r.status).toBe(403);
  });

  it('em produção o cookie é __Host-, Secure', async () => {
    const amb = await criarAmbiente({ cookieSeguro: true });
    const r = await request(amb.app).post('/api/auth/login').send({ email: DEMO.aluno.email, senha: DEMO.aluno.senha });
    expect(r.headers['set-cookie']![0]).toMatch(/^__Host-sessao=.*Secure/);
  });
});

describe('sessões e aparelhos', () => {
  it('sair encerra a sessão no servidor (o cookie antigo não vale mais)', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const cookie = (await n.get('/api/auth/eu')).request.cookies;
    await n.post('/api/auth/sair');
    expect((await n.get('/api/auth/eu')).status).toBe(401);
    // Mesmo quem copiou o cookie antes não entra.
    expect((await request(amb.app).get('/api/auth/eu').set('Cookie', cookie)).status).toBe(401);
  });

  it('no 4º aparelho o mais antigo cai (no máximo 3 por conta)', async () => {
    const amb = await criarAmbiente();
    const aparelhos = [];
    for (let i = 0; i < 4; i++) {
      aparelhos.push(await amb.aluna());
      amb.avancar(MIN);
    }
    expect((await aparelhos[0]!.get('/api/auth/eu')).status).toBe(401);
    for (const a of aparelhos.slice(1)) expect((await a.get('/api/auth/eu')).status).toBe(200);
    expect((await aparelhos[3]!.get('/api/auth/sessoes')).body).toHaveLength(3);
  });

  it('trocar a senha derruba os outros aparelhos e mantém o atual', async () => {
    const amb = await criarAmbiente();
    const celular = await amb.aluna();
    const pc = await amb.aluna();
    const r = await pc.post('/api/auth/senha').send({ atual: DEMO.aluno.senha, nova: 'Peixe-Fresco-Faca-Afiada-3' });
    expect(r.status).toBe(200);
    expect((await pc.get('/api/auth/eu')).status).toBe(200);
    expect((await celular.get('/api/auth/eu')).status).toBe(401);
  });

  it('recusa pedido vindo de outro site (CSRF)', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const r = await n.post('/api/auth/sair-dos-outros').set('Origin', 'https://site-malicioso.com');
    expect(r.status).toBe(403);
  });
});

describe('esqueci a senha', () => {
  const pedirLink = async (amb: Awaited<ReturnType<typeof criarAmbiente>>) => {
    await amb.navegador().post('/api/auth/esqueci').send({ email: DEMO.aluno.email });
    const texto = amb.correio.enviados.at(-1)!.texto;
    return texto.match(/#\/redefinir\/([\w-]+)/)![1]!;
  };

  it('envia link que funciona uma vez e derruba as sessões antigas', async () => {
    const amb = await criarAmbiente();
    const antigo = await amb.aluna();
    const token = await pedirLink(amb);

    const fraca = await amb.navegador().post('/api/auth/redefinir').send({ token, senha: '12345678910' });
    expect(fraca.status).toBe(400);

    const nova = 'Tamago-Doce-Massago-71';
    const n = amb.navegador();
    expect((await n.post('/api/auth/redefinir').send({ token, senha: nova })).status).toBe(200);
    expect((await n.get('/api/auth/eu')).status).toBe(200); // já entra
    expect((await antigo.get('/api/auth/eu')).status).toBe(401);

    const deNovo = await amb.navegador().post('/api/auth/redefinir').send({ token, senha: 'Outra-Senha-Bem-Forte-55' });
    expect(deNovo.status).toBe(400);
    await amb.logado(DEMO.aluno.email, nova);
  });

  it('o link vence em 30 minutos', async () => {
    const amb = await criarAmbiente();
    const token = await pedirLink(amb);
    amb.avancar(31 * MIN);
    const r = await amb.navegador().post('/api/auth/redefinir').send({ token, senha: 'Tamago-Doce-Massago-71' });
    expect(r.status).toBe(400);
  });

  it('não revela se o e-mail tem conta', async () => {
    const amb = await criarAmbiente();
    const existe = await amb.navegador().post('/api/auth/esqueci').send({ email: DEMO.aluno.email });
    const naoExiste = await amb.navegador().post('/api/auth/esqueci').send({ email: 'ninguem@x.com' });
    expect(existe.body).toEqual(naoExiste.body);
    expect(amb.correio.enviados).toHaveLength(1);
  });
});
