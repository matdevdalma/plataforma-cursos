import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { criarAmbiente, DIA } from './ajuda.js';

describe('vitrine e página do curso', () => {
  it('é pública: lista os cursos publicados sem acesso', async () => {
    const amb = await criarAmbiente();
    const r = await request(amb.app).get('/api/cursos');
    expect(r.status).toBe(200);
    expect(r.body.map((c: { slug: string }) => c.slug)).toEqual(['sushi-em-casa', 'temakeria-em-casa']);
    expect(r.body[0]).toMatchObject({ tem_acesso: false, total_aulas: 11, concluidas: 0 });
  });

  it('para a aluna mostra acesso, progresso e onde continuar', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const [sushi, temaki] = (await n.get('/api/cursos')).body;
    expect(sushi).toMatchObject({ tem_acesso: true, concluidas: 3, continuar_aula_id: await amb.idAula('Afiação e cuidado com a faca') });
    expect(temaki.tem_acesso).toBe(false);
  });

  it('página do curso traz módulos e aulas na ordem, com progresso', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const r = await n.get('/api/cursos/sushi-em-casa');
    expect(r.body.modulos.map((m: { titulo: string }) => m.titulo)).toEqual([
      'Fundamentos',
      'Cortes e facas',
      'Enrolados',
      'Niguiri, temaki e apresentação',
    ]);
    expect(r.body.modulos[0].aulas[0]).toMatchObject({ previa: true, concluida: true });
  });

  it('curso não publicado some para aluno, mas o admin vê', async () => {
    const amb = await criarAmbiente();
    await amb.banco.query("UPDATE cursos SET publicado = false WHERE slug = 'sushi-em-casa'");
    expect((await (await amb.aluna()).get('/api/cursos/sushi-em-casa')).status).toBe(404);
    expect((await (await amb.admin()).get('/api/cursos/sushi-em-casa')).status).toBe(200);
  });
});

describe('acesso às aulas', () => {
  it('sem login: 401', async () => {
    const amb = await criarAmbiente();
    const id = await amb.idAula('O arroz perfeito (shari)');
    expect((await request(amb.app).get(`/api/aulas/${id}`)).status).toBe(401);
  });

  it('aluna matriculada assiste, com anterior/próxima e materiais', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const id = await amb.idAula('O arroz perfeito (shari)');
    const r = await n.get(`/api/aulas/${id}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      titulo: 'O arroz perfeito (shari)',
      modulo_titulo: 'Fundamentos',
      anterior_id: await amb.idAula('Boas-vindas e o que você vai precisar'),
      proxima_id: await amb.idAula('Peixe: compra, higiene e conservação'),
      curso: { slug: 'sushi-em-casa' },
    });
    expect(r.body.materiais).toHaveLength(1);
  });

  it('quem não comprou recebe 403 com o curso (para o botão de comprar), mas assiste a prévia', async () => {
    const amb = await criarAmbiente();
    const n = await amb.visitante();
    const fechada = await n.get(`/api/aulas/${await amb.idAula('O arroz perfeito (shari)')}`);
    expect(fechada.status).toBe(403);
    expect(fechada.body.curso.slug).toBe('sushi-em-casa');
    expect((await n.get(`/api/aulas/${await amb.idAula('Boas-vindas e o que você vai precisar')}`)).status).toBe(200);
  });

  it('matrícula revogada (reembolso) ou vencida corta o acesso', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const url = `/api/aulas/${await amb.idAula('O arroz perfeito (shari)')}`;

    await amb.banco.query('UPDATE matriculas SET valida_ate = $1', [new Date(amb.agora().getTime() + DIA)]);
    expect((await n.get(url)).status).toBe(200);
    amb.avancar(DIA + 1);
    expect((await n.get(url)).status).toBe(403);

    await amb.banco.query('UPDATE matriculas SET valida_ate = NULL, revogada_em = now()');
    expect((await n.get(url)).status).toBe(403);
  });
});

describe('progresso', () => {
  it('conclui sozinha ao passar de 90% e não "desconclui" ao voltar o vídeo', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const id = await amb.idAula('Hossomaki passo a passo'); // 780 s
    const url = `/api/aulas/${id}/progresso`;

    expect((await n.put(url).send({ segundos: 600 })).body).toEqual({ segundos: 600, concluida: false });
    expect((await n.put(url).send({ segundos: 703 })).body.concluida).toBe(true); // 703 ≥ 702
    expect((await n.put(url).send({ segundos: 10 })).body).toEqual({ segundos: 10, concluida: true });
    // não passa da duração
    expect((await n.put(url).send({ segundos: 50000 })).body.segundos).toBe(780);
  });

  it('botão de concluir marca e desmarca', async () => {
    const amb = await criarAmbiente();
    const n = await amb.aluna();
    const id = await amb.idAula('Hot roll crocante');
    await n.put(`/api/aulas/${id}/concluida`).send({ concluida: true });
    expect((await n.get(`/api/aulas/${id}`)).body.progresso.concluida).toBe(true);
    await n.put(`/api/aulas/${id}/concluida`).send({ concluida: false });
    expect((await n.get(`/api/aulas/${id}`)).body.progresso.concluida).toBe(false);
  });

  it('sem acesso não grava progresso', async () => {
    const amb = await criarAmbiente();
    const n = await amb.visitante();
    const r = await n.put(`/api/aulas/${await amb.idAula('Hot roll crocante')}/progresso`).send({ segundos: 100 });
    expect(r.status).toBe(403);
  });
});
