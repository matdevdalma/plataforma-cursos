import { randomBytes } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { armazenamentoLocal } from '../src/video/armazenamento.js';
import { registrarVideo } from '../src/video/publicar.js';
import { criarAmbiente, DEMO, MIN } from './ajuda.js';
import { hlsFalso } from './video.test.js';

const CHAVE = randomBytes(16);
const AULA = 'Hossomaki passo a passo'; // a aluna demo ainda não assistiu

/** Ambiente com um vídeo "falso" de 100 s ligado à aula do arroz. */
async function comVideo() {
  const pasta = await mkdtemp(join(tmpdir(), 'videos-'));
  await hlsFalso(pasta, 'aulas/x/abc');
  const amb = await criarAmbiente({ armazenamento: armazenamentoLocal(pasta, 'segredo-teste') });
  const aulaId = await amb.idAula(AULA);
  await registrarVideo(amb.banco, aulaId, { pasta: 'aulas/x/abc', chave: CHAVE, qualidades: ['360', '720'], duracao: 100 }, amb.agora());
  return { ...amb, aulaId };
}

async function iniciar(n: request.Agent, aulaId: number) {
  const r = await n.post(`/api/aulas/${aulaId}/reproducao`);
  expect(r.status).toBe(201);
  return r.body as { token: string; master: string; posicao: number; marca: { nome: string; email: string; codigo: string } };
}

describe('player protegido', () => {
  it('aula sem vídeo avisa; quem não comprou não começa', async () => {
    const amb = await comVideo();
    const semVideo = await (await amb.aluna()).post(`/api/aulas/${await amb.idAula('Hot roll crocante')}/reproducao`);
    expect(semVideo.status).toBe(404);
    expect(semVideo.body.erro).toMatch(/ainda não tem vídeo/);
    expect((await (await amb.visitante()).post(`/api/aulas/${amb.aulaId}/reproducao`)).status).toBe(403);
  });

  it('entrega playlists reescritas, pedaços com link assinado e a chave, só para o dono', async () => {
    const amb = await comVideo();
    const n = await amb.aluna();
    const rep = await iniciar(n, amb.aulaId);
    expect(rep.marca).toMatchObject({ nome: DEMO.aluno.nome, email: DEMO.aluno.email });

    const master = await n.get(rep.master);
    expect(master.headers['content-type']).toMatch(/mpegurl/);
    expect(master.text).toContain(`/api/reproducoes/${rep.token}/q/360.m3u8`);
    expect(master.text).not.toMatch(/^v360\.m3u8$/m);

    const variante = (await n.get(`/api/reproducoes/${rep.token}/q/720.m3u8`)).text;
    expect(variante).toContain(`URI="/api/reproducoes/${rep.token}/chave"`);
    const linkPedaco = variante.split('\n').find((l) => l.startsWith('/api/midia/'))!;
    expect(linkPedaco).toMatch(/exp=\d+&sig=[0-9a-f]{64}/);
    expect((await request(amb.app).get(linkPedaco)).body.toString()).toBe('pedaco-720');

    const chave = await n.get(`/api/reproducoes/${rep.token}/chave`);
    expect(Buffer.compare(chave.body, CHAVE)).toBe(0);
    expect(chave.headers['cache-control']).toBe('no-store');

    // Sem cookie, ou com o cookie de outra pessoa: nada.
    expect((await request(amb.app).get(`/api/reproducoes/${rep.token}/chave`)).status).toBe(401);
    expect((await (await amb.admin()).get(`/api/reproducoes/${rep.token}/chave`)).status).toBe(404);
    expect((await n.get(`/api/reproducoes/${rep.token}/q/999.m3u8`)).status).toBe(404);
  });

  it('link de pedaço adulterado ou vencido não abre', async () => {
    const amb = await comVideo();
    const n = await amb.aluna();
    const rep = await iniciar(n, amb.aulaId);
    const link = (await n.get(`/api/reproducoes/${rep.token}/q/360.m3u8`)).text.split('\n').find((l) => l.startsWith('/api/midia/'))!;

    expect((await request(amb.app).get(link.replace('v360_0000', 'v720_0000'))).status).toBe(403);
    expect((await request(amb.app).get(link.replace(/sig=./, 'sig=0'))).status).toBe(403);
    amb.avancar(2 * 60 * MIN + 1000);
    expect((await request(amb.app).get(link)).status).toBe(403);
  });

  it('uma reprodução por conta: o segundo aparelho derruba o primeiro', async () => {
    const amb = await comVideo();
    const celular = await amb.aluna();
    const pc = await amb.aluna();
    const repCelular = await iniciar(celular, amb.aulaId);
    await iniciar(pc, amb.aulaId);

    const chave = await celular.get(`/api/reproducoes/${repCelular.token}/chave`);
    expect(chave.status).toBe(409);
    expect(chave.body.motivo).toBe('outro_aparelho');
    const sinal = await celular.post(`/api/reproducoes/${repCelular.token}/sinal`).send({ posicao: 10, tocando: true });
    expect(sinal.body).toEqual({ ativa: false, motivo: 'outro_aparelho' });
  });

  it('sem sinal por 3 minutos a reprodução expira', async () => {
    const amb = await comVideo();
    const n = await amb.aluna();
    const rep = await iniciar(n, amb.aulaId);
    amb.avancar(3 * MIN + 1000);
    const r = await n.get(`/api/reproducoes/${rep.token}/chave`);
    expect(r.status).toBe(409);
    expect(r.body.motivo).toBe('sem_sinal');
  });

  it('assistir de verdade conclui a aula; pular para o fim não', async () => {
    const amb = await comVideo();
    const n = await amb.aluna();

    // Trapaça: 30 s depois de abrir, diz que está no segundo 100.
    let rep = await iniciar(n, amb.aulaId);
    amb.avancar(30_000);
    let s = await n.post(`/api/reproducoes/${rep.token}/sinal`).send({ posicao: 100, tocando: true });
    expect(s.body).toMatchObject({ ativa: true, concluida: false, pontos: 0 });

    // Honesto: 3 sinais de 30 s avançando 30 s cada (90 s de 100 = 90% ≥ 85%).
    rep = await iniciar(n, amb.aulaId);
    for (let i = 1; i <= 3; i++) {
      amb.avancar(30_000);
      s = await n.post(`/api/reproducoes/${rep.token}/sinal`).send({ posicao: i * 30, tocando: true });
    }
    expect(s.body).toMatchObject({ ativa: true, concluida: true, pontos: 10 });
    expect((await n.get(`/api/aulas/${amb.aulaId}`)).body.progresso).toEqual({ segundos: 90, concluida: true });
  });

  it('a 2x também vale, mas não mais rápido que isso', async () => {
    const amb = await comVideo();
    const n = await amb.aluna();
    const rep = await iniciar(n, amb.aulaId);
    amb.avancar(30_000);
    await n.post(`/api/reproducoes/${rep.token}/sinal`).send({ posicao: 60, tocando: true }); // 2x: vale
    amb.avancar(10_000);
    const s = await n.post(`/api/reproducoes/${rep.token}/sinal`).send({ posicao: 95, tocando: true }); // 3,5x: não vale
    expect(s.body.concluida).toBe(false);
    const { rows } = await amb.banco.query<{ assistido_seg: number }>('SELECT assistido_seg FROM reproducoes');
    expect(rows[0]!.assistido_seg).toBe(60);
  });

  it('continua de onde parou e para se o acesso for revogado no meio', async () => {
    const amb = await comVideo();
    const n = await amb.aluna();
    let rep = await iniciar(n, amb.aulaId);
    amb.avancar(30_000);
    await n.post(`/api/reproducoes/${rep.token}/sinal`).send({ posicao: 42, tocando: true });
    rep = await iniciar(n, amb.aulaId);
    expect(rep.posicao).toBe(42);

    await amb.banco.query('UPDATE matriculas SET revogada_em = now()');
    expect((await n.get(`/api/reproducoes/${rep.token}/chave`)).status).toBe(403);
  });

  it('a aula e o editor mostram o vídeo; o painel conta as trocas de aparelho', async () => {
    const amb = await comVideo();
    const aluna = await amb.aluna();
    expect((await aluna.get(`/api/aulas/${amb.aulaId}`)).body.video).toEqual({ qualidades: ['360', '720'], duracao_seg: 100 });

    await iniciar(aluna, amb.aulaId);
    await iniciar(await amb.aluna(), amb.aulaId);
    const admin = await amb.admin();
    const alunos = (await admin.get('/api/admin/alunos?busca=ana')).body;
    expect(alunos[0].trocas_aparelho_30d).toBe(1);

    const { rows } = await amb.banco.query<{ id: number }>("SELECT id FROM cursos WHERE slug = 'sushi-em-casa'");
    const arvore = (await admin.get(`/api/admin/cursos/${rows[0]!.id}`)).body;
    const aula = arvore.modulos.flatMap((m: { aulas: unknown[] }) => m.aulas).find((a: { id: number }) => a.id === amb.aulaId);
    expect(aula?.video.qualidades).toEqual(['360', '720']);
  });
});
