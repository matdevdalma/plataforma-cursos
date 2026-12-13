import { describe, expect, it } from 'vitest';
import { criarAmbiente, DEMO } from './ajuda.js';

describe('painel do criador', () => {
  it('aluno não entra no admin', async () => {
    const amb = await criarAmbiente();
    expect((await (await amb.aluna()).get('/api/admin/cursos')).status).toBe(403);
  });

  it('monta um curso: curso → módulo → aula → material', async () => {
    const amb = await criarAmbiente();
    const n = await amb.admin();
    const c = await n.post('/api/admin/cursos').send({ slug: 'molhos-japoneses', titulo: 'Molhos Japoneses' });
    expect(c.status).toBe(201);
    const m = await n.post(`/api/admin/cursos/${c.body.id}/modulos`).send({ titulo: 'Base' });
    const a = await n.post(`/api/admin/modulos/${m.body.id}/aulas`).send({ titulo: 'Tarê caseiro', duracao_seg: 420 });
    expect(a.body.ordem).toBe(1);
    const mat = await n.post(`/api/admin/aulas/${a.body.id}/materiais`).send({ titulo: 'Receita', url: 'javascript:alert(1)' });
    expect(mat.status).toBe(400); // só http/https

    const arvore = (await n.get(`/api/admin/cursos/${c.body.id}`)).body;
    expect(arvore.modulos[0].aulas[0].titulo).toBe('Tarê caseiro');
  });

  it('reordena e move aula entre módulos, e recusa ordem com aula de outro curso', async () => {
    const amb = await criarAmbiente();
    const n = await amb.admin();
    const { rows } = await amb.banco.query<{ id: number }>("SELECT id FROM cursos WHERE slug = 'sushi-em-casa'");
    const cursoId = rows[0]!.id;
    const arvore = (await n.get(`/api/admin/cursos/${cursoId}`)).body;
    const modulos = arvore.modulos.map((m: { id: number; aulas: { id: number }[] }) => ({ id: m.id, aulas: m.aulas.map((a) => a.id) }));

    // inverte os módulos e move a 1ª aula do módulo 1 para o fim do último
    const nova = [...modulos].reverse();
    const aula = modulos[0].aulas[0];
    nova.at(-1).aulas = nova.at(-1).aulas.filter((x: number) => x !== aula);
    nova[0].aulas.push(aula);
    expect((await n.put(`/api/admin/cursos/${cursoId}/ordem`).send({ modulos: nova })).status).toBe(200);

    const depois = (await n.get('/api/cursos/sushi-em-casa')).body;
    expect(depois.modulos[0].titulo).toBe('Niguiri, temaki e apresentação');
    expect(depois.modulos[0].aulas.at(-1).id).toBe(aula);

    nova[0].aulas.push(999);
    expect((await n.put(`/api/admin/cursos/${cursoId}/ordem`).send({ modulos: nova })).status).toBe(400);
  });

  it('libera e revoga acesso de um aluno pelo e-mail', async () => {
    const amb = await criarAmbiente();
    const admin = await amb.admin();
    const visitante = await amb.visitante();
    const { rows } = await amb.banco.query<{ id: number }>("SELECT id FROM cursos WHERE slug = 'sushi-em-casa'");
    const url = `/api/aulas/${await amb.idAula('O arroz perfeito (shari)')}`;

    const m = await admin.post('/api/admin/matriculas').send({ email: DEMO.visitante.email.toUpperCase(), curso_id: rows[0]!.id });
    expect(m.status).toBe(201);
    expect((await visitante.get(url)).status).toBe(200);

    await admin.delete(`/api/admin/matriculas/${m.body.id}`);
    expect((await visitante.get(url)).status).toBe(403);

    const alunos = (await admin.get('/api/admin/alunos?busca=bruno')).body;
    expect(alunos).toHaveLength(1);
    expect(alunos[0].matriculas[0].revogada_em).not.toBeNull();
  });

  it('não apaga curso com alunos', async () => {
    const amb = await criarAmbiente();
    const n = await amb.admin();
    const { rows } = await amb.banco.query<{ id: number }>("SELECT id FROM cursos WHERE slug = 'sushi-em-casa'");
    expect((await n.delete(`/api/admin/cursos/${rows[0]!.id}`)).status).toBe(409);
  });

  it('suspender a conta derruba o aluno na hora; o admin não suspende a si mesmo', async () => {
    const amb = await criarAmbiente();
    const admin = await amb.admin();
    const aluna = await amb.aluna();
    const alunaId = (await aluna.get('/api/auth/eu')).body.id;
    const adminId = (await admin.get('/api/auth/eu')).body.id;

    const r = await admin.patch(`/api/admin/usuarios/${alunaId}`).send({ bloqueado: true });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty('senha_hash');
    expect((await aluna.get('/api/auth/eu')).status).toBe(401);
    expect((await admin.patch(`/api/admin/usuarios/${adminId}`).send({ bloqueado: true })).status).toBe(400);
  });

  it('muda o nome e a cor da plataforma', async () => {
    const amb = await criarAmbiente();
    const n = await amb.admin();
    expect((await n.patch('/api/admin/config').send({ cor_primaria: 'vermelho' })).status).toBe(400);
    await n.patch('/api/admin/config').send({ nome: 'Escola do Chef' });
    expect((await n.get('/api/config')).body.nome).toBe('Escola do Chef');
  });
});
