import { describe, expect, it } from 'vitest';
import { gerarHash } from '../src/seguranca/senha.js';
import { limparJpeg } from '../src/social.js';
import { MIN, criarAmbiente } from './ajuda.js';

type Amb = Awaited<ReturnType<typeof criarAmbiente>>;
const SENHA = 'Tamago-Unagi-Ikura-31';

/** Mais um aluno de verdade (consegue entrar), matriculado no curso de sushi. */
async function novoAluno(amb: Amb, nome: string) {
  const email = `${nome.toLowerCase()}@teste.local`;
  const { rows } = await amb.banco.query<{ id: number }>(
    `INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1, $2, $3) RETURNING id`,
    [`${nome} Teste`, email, await gerarHash(SENHA)],
  );
  await amb.banco.query(
    `INSERT INTO matriculas (usuario_id, curso_id, origem, criada_em)
     SELECT $1, id, 'manual', $2 FROM cursos WHERE slug = 'sushi-em-casa'`,
    [rows[0]!.id, amb.agora()],
  );
  return amb.logado(email, SENHA);
}

/** JPEG mínimo com EXIF (que leva o "GPS"): o servidor tem que tirar. */
function jpegComGps() {
  const seg = (marcador: number, dados: Buffer) => {
    const cab = Buffer.alloc(4);
    cab.writeUInt16BE(0xff00 | marcador, 0);
    cab.writeUInt16BE(dados.length + 2, 2);
    return Buffer.concat([cab, dados]);
  };
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.from('Exif\0\0GPS-SECRETO-23.5505S-46.6333W', 'latin1')),
    seg(0xdb, Buffer.alloc(65, 1)),
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0x11, 0x22, 0x33, 0xff, 0xd9]),
  ]);
}

describe('comentários nas aulas', () => {
  it('fio de respostas, curtida, resposta útil (pontos) e apagar o próprio', async () => {
    const amb = await criarAmbiente();
    const aula = await amb.idAula('Afiação e cuidado com a faca');
    const ana = await amb.aluna();
    const bia = await novoAluno(amb, 'Bia');
    const chef = await amb.admin();

    const pergunta = await ana.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'Qual pedra usar primeiro?' });
    expect(pergunta.status).toBe(201);
    expect(pergunta.body.pontos).toBe(2);
    const resposta = await bia.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'Comece pela 1000.', pai_id: pergunta.body.id });
    // Resposta de resposta vira resposta do comentário original.
    const r2 = await ana.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'Valeu!', pai_id: resposta.body.id });
    expect(r2.status).toBe(201);

    await ana.put(`/api/comentarios/${resposta.body.id}/curtida`).send({ curtir: true });
    const dupla = await ana.put(`/api/comentarios/${resposta.body.id}/curtida`).send({ curtir: true });
    expect(dupla.body).toEqual({ curti: true, curtidas: 1 });

    // Só a equipe marca útil.
    expect((await ana.put(`/api/comentarios/${resposta.body.id}/util`).send({ util: true })).status).toBe(403);
    expect((await chef.put(`/api/comentarios/${pergunta.body.id}/util`).send({ util: true })).status).toBe(400); // não é resposta
    expect((await chef.put(`/api/comentarios/${resposta.body.id}/util`).send({ util: true })).status).toBe(200);

    let lista = (await ana.get(`/api/aulas/${aula}/comentarios`)).body;
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ texto: 'Qual pedra usar primeiro?', resolvido: true, meu: true });
    expect(lista[0].respostas.map((x: { texto: string }) => x.texto)).toEqual(['Comece pela 1000.', 'Valeu!']);
    expect(lista[0].respostas[0]).toMatchObject({ util: true, curtidas: 1, curti: true, autor: { nome: 'Bia T.', equipe: false } });

    const perfilBia = (await bia.get('/api/perfil')).body;
    expect(perfilBia.nivel.pontos).toBe(2 + 15);

    // A Bia não apaga o comentário da Ana; a Ana apaga o dela (e os pontos saem).
    expect((await bia.delete(`/api/comentarios/${pergunta.body.id}`)).status).toBe(403);
    expect((await ana.delete(`/api/comentarios/${pergunta.body.id}`)).status).toBe(204);
    lista = (await bia.get(`/api/aulas/${aula}/comentarios`)).body;
    // Removido com respostas: fica o "comentário removido" para a conversa fazer sentido.
    expect(lista[0]).toMatchObject({ removido: true, texto: '', autor: null });
    expect(lista[0].respostas).toHaveLength(2);
  });

  it('sem acesso à aula, sem comentários; ritmo máximo de 5 por minuto', async () => {
    const amb = await criarAmbiente();
    const aula = await amb.idAula('Afiação e cuidado com a faca');
    const visitante = await amb.visitante();
    expect((await visitante.get(`/api/aulas/${aula}/comentarios`)).status).toBe(403);
    expect((await visitante.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'oi' })).status).toBe(403);
    expect((await amb.navegador().get(`/api/aulas/${aula}/comentarios`)).status).toBe(401);

    const ana = await amb.aluna();
    for (let i = 0; i < 5; i++) expect((await ana.post(`/api/aulas/${aula}/comentarios`).send({ texto: `oi ${i}` })).status).toBe(201);
    expect((await ana.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'spam' })).status).toBe(429);
    amb.avancar(MIN + 1000);
    expect((await ana.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'voltei' })).status).toBe(201);
  });
});

describe('comunidade', () => {
  it('só quem tem curso entra; aviso é da equipe; fixado vem primeiro', async () => {
    const amb = await criarAmbiente();
    expect((await (await amb.visitante()).get('/api/comunidade/posts')).status).toBe(403);

    const ana = await amb.aluna();
    expect((await ana.post('/api/comunidade/posts').send({ categoria: 'avisos', texto: 'Oi' })).status).toBe(403);
    const p = await ana.post('/api/comunidade/posts').send({ categoria: 'conversa', texto: 'Olá, turma!' });
    expect(p.status).toBe(201);
    expect(p.body.pontos).toBe(2);

    const feed = (await ana.get('/api/comunidade/posts')).body;
    expect(feed.posts[0]).toMatchObject({ categoria: 'avisos', fixado: true });
    expect(feed.posts[1]).toMatchObject({ texto: 'Olá, turma!', meu: true, autor: { nome: 'Ana S.' } });
    const duvidas = (await ana.get('/api/comunidade/posts?categoria=duvidas')).body.posts;
    expect(duvidas.every((x: { categoria: string }) => x.categoria === 'duvidas')).toBe(true);

    const chef = await amb.admin();
    expect((await ana.put(`/api/comunidade/posts/${p.body.id}/fixado`).send({ fixado: true })).status).toBe(403);
    expect((await chef.put(`/api/comunidade/posts/${p.body.id}/fixado`).send({ fixado: true })).status).toBe(200);
  });

  it('foto do resultado: tira o GPS, vale 20 pontos e só o dono usa a foto', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const bia = await novoAluno(amb, 'Bia');

    expect((await ana.post('/api/comunidade/fotos').set('Content-Type', 'image/jpeg').send(Buffer.from('não é jpeg'))).status).toBe(400);
    const f = await ana.post('/api/comunidade/fotos').set('Content-Type', 'image/jpeg').send(jpegComGps());
    expect(f.status).toBe(201);
    expect(f.body.foto).toMatch(/^fotos\/u\d+-[0-9a-f]{32}\.jpg$/);

    // A Bia não consegue publicar a foto que a Ana enviou.
    expect((await bia.post('/api/comunidade/posts').send({ categoria: 'resultados', texto: 'minha', foto: f.body.foto })).status).toBe(400);

    const p = await ana.post('/api/comunidade/posts').send({ categoria: 'resultados', texto: 'Meu uramaki!', foto: f.body.foto });
    expect(p.body.pontos).toBe(20);
    const post = (await bia.get(`/api/comunidade/posts/${p.body.id}`)).body;
    const foto = await bia.get(post.foto_url).buffer(true);
    expect(foto.status).toBe(200);
    expect(foto.headers['content-type']).toMatch(/image\/jpeg/);
    const bytes = foto.body as Buffer;
    expect(bytes.includes(Buffer.from('JFIF'))).toBe(true);
    expect(bytes.includes(Buffer.from('GPS-SECRETO'))).toBe(false);
  });

  it('limparJpeg recusa arquivo quebrado', () => {
    expect(() => limparJpeg(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))).toThrow();
    expect(() => limparJpeg(Buffer.from('GIF89a'))).toThrow();
  });

  it('3 denúncias ocultam; a moderação remove (e os pontos saem) ou mantém', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const [bia, caio, duda] = [await novoAluno(amb, 'Bia'), await novoAluno(amb, 'Caio'), await novoAluno(amb, 'Duda')];
    const chef = await amb.admin();

    const p = await ana.post('/api/comunidade/posts').send({ categoria: 'conversa', texto: 'Compre meu curso de bolo!' });
    expect((await ana.post(`/api/comunidade/posts/${p.body.id}/denuncia`).send({ motivo: 'teste' })).status).toBe(400);
    for (const n of [bia, caio]) expect((await n.post(`/api/comunidade/posts/${p.body.id}/denuncia`).send({ motivo: 'Propaganda' })).status).toBe(201);
    // Denunciar duas vezes não conta duas.
    await bia.post(`/api/comunidade/posts/${p.body.id}/denuncia`).send({ motivo: 'Propaganda de novo' });
    expect((await duda.get(`/api/comunidade/posts/${p.body.id}`)).status).toBe(200);
    await duda.post(`/api/comunidade/posts/${p.body.id}/denuncia`).send({ motivo: 'Spam' });

    // Oculto para os alunos; o autor e a equipe ainda veem.
    expect((await bia.get(`/api/comunidade/posts/${p.body.id}`)).status).toBe(404);
    expect((await ana.get(`/api/comunidade/posts/${p.body.id}`)).status).toBe(200);
    expect((await ana.get('/api/moderacao/denuncias')).status).toBe(403);
    const fila = (await chef.get('/api/moderacao/denuncias')).body;
    const item = fila.find((d: { id: number; tipo: string }) => d.tipo === 'post' && d.id === p.body.id);
    expect(item).toMatchObject({ quantas: 3, oculto: true, autor: { nome: 'Ana Souza' } });

    // Manter: volta a aparecer.
    await chef.post('/api/moderacao/decisao').send({ tipo: 'post', id: p.body.id, decisao: 'manter' });
    expect((await bia.get(`/api/comunidade/posts/${p.body.id}`)).status).toBe(200);

    // Remover: some e o ponto do post sai.
    const antes = (await ana.get('/api/perfil')).body.nivel.pontos;
    await chef.post('/api/moderacao/decisao').send({ tipo: 'post', id: p.body.id, decisao: 'remover' });
    expect((await ana.get(`/api/comunidade/posts/${p.body.id}`)).status).toBe(404);
    expect((await ana.get('/api/perfil')).body.nivel.pontos).toBe(antes - 2);
  });

  it('comentário em post da comunidade', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const feed = (await ana.get('/api/comunidade/posts?categoria=duvidas')).body.posts;
    const r = await ana.post(`/api/comunidade/posts/${feed[0].id}/comentarios`).send({ texto: 'Também quero saber!' });
    expect(r.status).toBe(201);
    const post = (await ana.get(`/api/comunidade/posts/${feed[0].id}`)).body;
    expect(post.comentarios[0].texto).toBe('Também quero saber!');
    expect(post.respostas).toBe(feed[0].respostas + 1);
  });
});

describe('anotações e avaliações', () => {
  it('anotações são só minhas', async () => {
    const amb = await criarAmbiente();
    const aula = await amb.idAula('O arroz perfeito (shari)');
    const ana = await amb.aluna();
    const bia = await novoAluno(amb, 'Bia');
    const a = await ana.post(`/api/aulas/${aula}/anotacoes`).send({ segundo: 95, texto: 'Proporção do vinagre' });
    expect(a.status).toBe(201);
    await ana.post(`/api/aulas/${aula}/anotacoes`).send({ segundo: 12, texto: 'Lavar até ficar clara' });
    expect((await ana.get(`/api/aulas/${aula}/anotacoes`)).body.map((x: { segundo: number }) => x.segundo)).toEqual([12, 95]);
    expect((await bia.get(`/api/aulas/${aula}/anotacoes`)).body).toEqual([]);
    expect((await bia.delete(`/api/anotacoes/${a.body.id}`)).status).toBe(404);
    expect((await ana.delete(`/api/anotacoes/${a.body.id}`)).status).toBe(204);
  });

  it('avaliar aula exige ter visto; avaliar curso exige 30% concluído; depoimento aparece', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const pendente = await amb.idAula('Afiação e cuidado com a faca');
    const feita = await amb.idAula('O arroz perfeito (shari)');
    expect((await ana.put(`/api/aulas/${pendente}/avaliacao`).send({ estrelas: 5 })).status).toBe(403);
    const r = await ana.put(`/api/aulas/${feita}/avaliacao`).send({ estrelas: 4 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ minha: 4, pode: true, pontos: 5 });
    // Mudar a nota não dá pontos de novo.
    expect((await ana.put(`/api/aulas/${feita}/avaliacao`).send({ estrelas: 5 })).body.pontos).toBe(0);
    expect((await ana.get(`/api/aulas/${feita}`)).body.avaliacao).toMatchObject({ minha: 5, pode: true });

    // 3 de 11 aulas = 27%: ainda não avalia o curso.
    const avaliar = () => ana.put('/api/cursos/sushi-em-casa/avaliacao').send({ estrelas: 5, depoimento: 'Mudou meus domingos!' });
    expect((await avaliar()).status).toBe(403);
    await ana.put(`/api/aulas/${pendente}/concluida`).send({ concluida: true });
    expect((await avaliar()).status).toBe(200);

    const curso = (await ana.get('/api/cursos/sushi-em-casa')).body;
    expect(curso.avaliacoes.total).toBe(5); // 4 da turma de demonstração + a Ana
    expect(curso.avaliacoes.depoimentos.some((d: { nome: string }) => d.nome === 'Ana S.')).toBe(true);
    expect((await ana.get('/api/cursos')).body[0]).toMatchObject({ avaliacoes: 5 });

    // A moderação oculta o depoimento.
    const chef = await amb.admin();
    const { rows } = await amb.banco.query<{ id: number; curso: number }>(
      `SELECT u.id, c.id AS curso FROM usuarios u, cursos c WHERE u.email = 'aluna@demo.local' AND c.slug = 'sushi-em-casa'`,
    );
    await chef.put('/api/moderacao/depoimentos').send({ curso_id: rows[0]!.curso, usuario_id: rows[0]!.id, oculto: true });
    const depois = (await ana.get('/api/cursos/sushi-em-casa')).body;
    expect(depois.avaliacoes.depoimentos.some((d: { nome: string }) => d.nome === 'Ana S.')).toBe(false);
  });
});
