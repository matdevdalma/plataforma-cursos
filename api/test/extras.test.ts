import { describe, expect, it } from 'vitest';
import { DIA, criarAmbiente } from './ajuda.js';

type Amb = Awaited<ReturnType<typeof criarAmbiente>>;

async function ids(amb: Amb) {
  const { rows } = await amb.banco.query<{ curso: number; modulo: number; titulo: string }>(
    `SELECT c.id AS curso, m.id AS modulo, m.titulo FROM modulos m JOIN cursos c ON c.id = m.curso_id
      WHERE c.slug = 'sushi-em-casa' ORDER BY m.ordem`,
  );
  return { curso: rows[0]!.curso, modulos: rows.map((r) => r.modulo) };
}

/** Conclui todas as aulas do curso para a aluna (direto no banco). */
async function concluirTudo(amb: Amb) {
  await amb.banco.query(
    `INSERT INTO progresso (usuario_id, aula_id, segundos, concluida_em, atualizado_em)
     SELECT u.id, a.id, 0, $1, $1 FROM usuarios u, aulas a JOIN modulos m ON m.id = a.modulo_id JOIN cursos c ON c.id = m.curso_id
      WHERE u.email = 'aluna@demo.local' AND c.slug = 'sushi-em-casa'
     ON CONFLICT (usuario_id, aula_id) DO UPDATE SET concluida_em = $1`,
    [amb.agora()],
  );
}

describe('liberação programada (drip)', () => {
  it('módulo com "libera após 30 dias" só abre 30 dias depois da matrícula', async () => {
    const amb = await criarAmbiente();
    const { modulos } = await ids(amb);
    const chef = await amb.admin();
    // PATCH só com o número de dias não pode mexer no título (nem em nada mais).
    expect((await chef.patch(`/api/admin/modulos/${modulos[3]}`).send({ liberar_apos_dias: 30 })).body).toMatchObject({
      titulo: 'Niguiri, temaki e apresentação',
      liberar_apos_dias: 30,
    });
    const ana = await amb.aluna();
    const aula = await amb.idAula('Niguiri: o bolinho certo');
    const r = await ana.get(`/api/aulas/${aula}`);
    expect(r.status).toBe(403);
    expect(r.body.erro).toMatch(/libera em/);
    const curso = (await ana.get('/api/cursos/sushi-em-casa')).body;
    expect(curso.modulos[3].libera_em).not.toBeNull();
    expect(curso.modulos[0].libera_em).toBeNull();
    expect((await ana.post(`/api/aulas/${aula}/comentarios`).send({ texto: 'oi' })).status).toBe(403);

    amb.avancar(31 * DIA);
    expect((await (await amb.aluna()).get(`/api/aulas/${aula}`)).status).toBe(200);
    // A equipe sempre vê tudo (novo login: a sessão antiga expirou com os 31 dias).
    expect((await (await amb.admin()).get(`/api/aulas/${aula}`)).status).toBe(200);
  });

  it('PATCH parcial do curso não despublica nem zera o preço', async () => {
    const amb = await criarAmbiente();
    const { curso } = await ids(amb);
    const chef = await amb.admin();
    const r = await chef.patch(`/api/admin/cursos/${curso}`).send({ titulo: 'Sushi em Casa (2ª edição)' });
    expect(r.body).toMatchObject({ titulo: 'Sushi em Casa (2ª edição)', publicado: true, preco_centavos: 19700 });
  });
});

describe('quiz do módulo', () => {
  it('perguntas sem gabarito; 70% aprova; pontos uma vez só', async () => {
    const amb = await criarAmbiente();
    const { modulos } = await ids(amb);
    const chef = await amb.admin();
    const perguntas = [
      { enunciado: 'Quantas vezes lavar o arroz?', opcoes: ['Nenhuma', 'Até a água sair clara'], correta: 1, explicacao: 'Tira o amido solto.' },
      { enunciado: 'O vinagre do shari leva…', opcoes: ['Açúcar e sal', 'Shoyu'], correta: 0 },
      { enunciado: 'Arroz ideal para sushi', opcoes: ['Agulhinha', 'Japonês (grão curto)', 'Parboilizado'], correta: 1 },
    ];
    expect((await chef.put(`/api/admin/modulos/${modulos[0]}/quiz`).send({ perguntas: [{ ...perguntas[0], correta: 5 }] })).status).toBe(400);
    expect((await chef.put(`/api/admin/modulos/${modulos[0]}/quiz`).send({ perguntas })).status).toBe(200);

    const ana = await amb.aluna();
    const q = (await ana.get(`/api/modulos/${modulos[0]}/quiz`)).body;
    expect(q.perguntas).toHaveLength(3);
    expect(JSON.stringify(q)).not.toContain('correta');
    expect(JSON.stringify(q)).not.toContain('amido');

    const errou = await ana.post(`/api/modulos/${modulos[0]}/quiz`).send({ respostas: [0, 1, 0] });
    expect(errou.body).toMatchObject({ acertos: 0, aprovado: false, pontos: 0 });
    expect(errou.body.correcao[0].explicacao).toBe('Tira o amido solto.');
    // Chutar em sequência: espera.
    expect((await ana.post(`/api/modulos/${modulos[0]}/quiz`).send({ respostas: [1, 0, 1] })).status).toBe(429);
    amb.avancar(30_000);
    const passou = await ana.post(`/api/modulos/${modulos[0]}/quiz`).send({ respostas: [1, 0, 0] });
    expect(passou.body).toMatchObject({ acertos: 2, aprovado: false }); // 2/3 = 67%
    amb.avancar(30_000);
    expect((await ana.post(`/api/modulos/${modulos[0]}/quiz`).send({ respostas: [1, 0, 1] })).body).toMatchObject({ aprovado: true, pontos: 30 });
    amb.avancar(30_000);
    expect((await ana.post(`/api/modulos/${modulos[0]}/quiz`).send({ respostas: [1, 0, 1] })).body.pontos).toBe(0);
    expect((await ana.post(`/api/modulos/${modulos[0]}/quiz`).send({ respostas: [1] })).status).toBe(400);

    // Quem não comprou não vê o quiz.
    expect((await (await amb.visitante()).get(`/api/modulos/${modulos[0]}/quiz`)).status).toBe(403);
    const curso = (await ana.get('/api/cursos/sushi-em-casa')).body;
    expect(curso.modulos[0]).toMatchObject({ perguntas: 3, quiz_ok: true });
  });
});

describe('certificado', () => {
  it('só com todas as aulas; PDF com o nome; o mesmo código sempre; verificação pública', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    const r = await ana.get('/api/cursos/sushi-em-casa/certificado');
    expect(r.status).toBe(403);
    expect(r.body.erro).toMatch(/3 de 11/);

    await concluirTudo(amb);
    const pdf = await ana.get('/api/cursos/sushi-em-casa/certificado').buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (c: Buffer) => partes.push(c));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const bytes = pdf.body as Buffer;
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.toString('latin1')).toContain('Ana Souza');
    expect(bytes.toString('latin1')).toContain('CERTIFICADO DE CONCLUS\xc3O'); // "Ã" em WinAnsi
    expect(bytes.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);

    const { rows } = await amb.banco.query<{ codigo: string }>('SELECT codigo FROM certificados');
    expect(rows).toHaveLength(1);
    await ana.get('/api/cursos/sushi-em-casa/certificado'); // pedir de novo não cria outro
    expect((await amb.banco.query('SELECT codigo FROM certificados')).rows).toHaveLength(1);

    const publico = await amb.navegador().get(`/api/certificados/${rows[0]!.codigo.toLowerCase()}`);
    expect(publico.status).toBe(200);
    expect(publico.body).toMatchObject({ nome_aluno: 'Ana Souza', escola: 'Sushi com Dalma' });
    expect(publico.body.carga_horas).toBeGreaterThan(0);
    expect((await amb.navegador().get('/api/certificados/AAAA-BBBB-CC')).status).toBe(404);
    expect((await amb.navegador().get('/api/certificados/qualquer')).status).toBe(400);
  });
});

describe('LGPD', () => {
  it('baixar meus dados e excluir a conta (exige a senha; anonimiza; sai do ranking)', async () => {
    const amb = await criarAmbiente();
    const ana = await amb.aluna();
    await ana.post(`/api/aulas/${await amb.idAula('O arroz perfeito (shari)')}/anotacoes`).send({ segundo: 3, texto: 'segredo meu' });
    const dados = await ana.get('/api/conta/dados');
    expect(dados.headers['content-disposition']).toMatch(/meus-dados\.json/);
    expect(dados.body.conta.email).toBe('aluna@demo.local');
    expect(dados.body.anotacoes[0].texto).toBe('segredo meu');
    expect(dados.body.matriculas.length).toBeGreaterThan(0);

    expect((await ana.post('/api/conta/excluir').send({ senha: 'errada-errada' })).status).toBe(400);
    expect((await ana.post('/api/conta/excluir').send({ senha: 'Arroz-Kombu-Gengibre-9' })).status).toBe(200);
    expect((await ana.get('/api/auth/eu')).status).toBe(401);
    expect((await amb.navegador().post('/api/auth/login').send({ email: 'aluna@demo.local', senha: 'Arroz-Kombu-Gengibre-9' })).status).toBe(401);

    const { rows } = await amb.banco.query<{ nome: string; email: string }>(`SELECT nome, email FROM usuarios WHERE excluido_em IS NOT NULL`);
    expect(rows[0]!.nome).toBe('Conta excluída');
    expect(rows[0]!.email).toMatch(/@excluido\.invalid$/);
    expect((await amb.banco.query(`SELECT 1 FROM anotacoes WHERE texto = 'segredo meu'`)).rows).toHaveLength(0);
    const id = (await amb.banco.query<{ id: number }>(`SELECT id FROM usuarios WHERE excluido_em IS NOT NULL`)).rows[0]!.id;
    for (const t of ['progresso', 'pontos_eventos', 'avaliacoes_aula', 'certificados', 'sessoes']) {
      const r = await amb.banco.query(`SELECT 1 FROM ${t} WHERE usuario_id = $1${t === 'sessoes' ? ' AND revogada_em IS NULL' : ''}`, [id]);
      expect(r.rows, t).toHaveLength(0);
    }
    const ranking = (await (await amb.visitante()).get('/api/ranking?periodo=geral')).body;
    expect(ranking.lista.some((l: { nome: string }) => l.nome === 'Ana S.')).toBe(false);

    // O criador não se exclui por aqui.
    expect((await (await amb.admin()).post('/api/conta/excluir').send({ senha: 'Hashi-Nori-Wasabi-27' })).status).toBe(400);
  });
});
