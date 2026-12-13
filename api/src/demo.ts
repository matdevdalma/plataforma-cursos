import type { Banco } from './banco.js';
import { gerarHash } from './seguranca/senha.js';

/**
 * Dados de demonstração: o curso de sushi do Chef Dalma (primeiro cliente da plataforma).
 * Senhas de demo passam na checagem de força. Servem só para testar e mostrar: nunca em produção real.
 */
export const DEMO = {
  admin: { nome: 'Chef Dalma', email: 'chef@demo.local', senha: 'Hashi-Nori-Wasabi-27' },
  aluno: { nome: 'Ana Souza', email: 'aluna@demo.local', senha: 'Arroz-Kombu-Gengibre-9' },
  visitante: { nome: 'Bruno Lima', email: 'visitante@demo.local', senha: 'Shoyu-Mirin-Panko-44' },
};

const CURSO = {
  slug: 'sushi-em-casa',
  titulo: 'Sushi em Casa: do Arroz ao Uramaki',
  subtitulo: 'O método do Chef Dalma para fazer sushi de restaurante na sua cozinha.',
  descricao:
    'Do zero ao primeiro rodízio em casa. Você aprende o arroz no ponto certo, a escolher e cortar o peixe com segurança, ' +
    'e a montar hossomaki, uramaki, niguiri, sashimi e temaki. Aulas curtas, direto na bancada, com lista de compras ' +
    'e fichas de receita para baixar.',
  preco_centavos: 19700,
  modulos: [
    {
      titulo: 'Fundamentos',
      aulas: [
        ['Boas-vindas e o que você vai precisar', 312, true, 'Os utensílios que importam (e os que não precisa comprar) e como aproveitar o curso.'],
        ['O arroz perfeito (shari)', 1084, false, 'Lavagem, descanso, cozimento e o tempero com vinagre na proporção certa.'],
        ['Peixe: compra, higiene e conservação', 862, false, 'Como escolher salmão e atum, cadeia de frio e o que observar no fornecedor.'],
      ],
    },
    {
      titulo: 'Cortes e facas',
      aulas: [
        ['Afiação e cuidado com a faca', 640, false, 'Pedra, ângulo e manutenção do fio.'],
        ['Cortes para sashimi e niguiri', 955, false, 'Hirazukuri, sogizukuri e o sentido da fibra.'],
      ],
    },
    {
      titulo: 'Enrolados',
      aulas: [
        ['Hossomaki passo a passo', 780, false, 'Posição da alga, quantidade de arroz e o fechamento firme.'],
        ['Uramaki (arroz por fora)', 1012, false, 'O enrolado mais pedido do Brasil, com finalização em gergelim.'],
        ['Hot roll crocante', 690, false, 'Empanamento leve que não encharca.'],
      ],
    },
    {
      titulo: 'Niguiri, temaki e apresentação',
      aulas: [
        ['Niguiri: o bolinho certo', 720, false, 'Modelagem do shari e pressão na medida.'],
        ['Temaki sem desmanchar', 540, false, 'O cone firme e o recheio equilibrado.'],
        ['Montando a barca para receber', 830, false, 'Composição, cores e quantidade por pessoa.'],
      ],
    },
  ] as const,
};

/** Cria (ou recria) os dados de demonstração. Rodar duas vezes não duplica nada. */
export async function cadastrarDemo(banco: Banco, agora = new Date()) {
  await banco.transacao(async (tx) => {
    await tx.query(
      `UPDATE config SET nome = 'Sushi com Dalma', slogan = 'Sushi de restaurante na sua cozinha.',
              criador = 'Chef Dalma', instagram = 'chef.dalma', cor_primaria = '#e4572e', cadastro_aberto = true`,
    );

    const ids: Record<string, number> = {};
    for (const [chave, papel] of [['admin', 'admin'], ['aluno', 'aluno'], ['visitante', 'aluno']] as const) {
      const u = DEMO[chave];
      const { rows } = await tx.query<{ id: number }>(
        `INSERT INTO usuarios (nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE SET senha_hash = EXCLUDED.senha_hash, papel = EXCLUDED.papel, bloqueado_em = NULL
         RETURNING id`,
        [u.nome, u.email, await gerarHash(u.senha), papel],
      );
      ids[chave] = rows[0]!.id;
    }

    // Recria o curso do zero (apaga em cascata módulos, aulas, progresso e matrículas dele).
    // Pedidos não apagam em cascata (registro fiscal): os da demonstração saem antes.
    await tx.query(
      'DELETE FROM pedidos WHERE curso_id IN (SELECT id FROM cursos WHERE slug = ANY($1))',
      [[CURSO.slug, 'temakeria-em-casa']],
    );
    await tx.query('DELETE FROM cursos WHERE slug = ANY($1)', [[CURSO.slug, 'temakeria-em-casa']]);
    const { rows: c } = await tx.query<{ id: number }>(
      `INSERT INTO cursos (slug, titulo, subtitulo, descricao, preco_centavos, publicado)
       VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
      [CURSO.slug, CURSO.titulo, CURSO.subtitulo, CURSO.descricao, CURSO.preco_centavos],
    );
    const cursoId = c[0]!.id;
    const aulaIds: number[] = [];
    const modulos: { id: number; aulas: number }[] = [];
    for (const [i, m] of CURSO.modulos.entries()) {
      const { rows: mod } = await tx.query<{ id: number }>(
        'INSERT INTO modulos (curso_id, titulo, ordem) VALUES ($1, $2, $3) RETURNING id',
        [cursoId, m.titulo, i + 1],
      );
      modulos.push({ id: mod[0]!.id, aulas: m.aulas.length });
      for (const [j, [titulo, duracao, previa, descricao]] of m.aulas.entries()) {
        const { rows: a } = await tx.query<{ id: number }>(
          `INSERT INTO aulas (modulo_id, titulo, descricao, duracao_seg, previa, ordem)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [mod[0]!.id, titulo, descricao, duracao, previa, j + 1],
        );
        aulaIds.push(a[0]!.id);
      }
    }
    await tx.query(
      `INSERT INTO materiais (aula_id, titulo, url) VALUES ($1, 'Sushi: história e tipos (Wikipédia)', 'https://pt.wikipedia.org/wiki/Sushi')`,
      [aulaIds[1]],
    );

    // Segundo curso, publicado mas sem matrícula da aluna: mostra o estado "bloqueado" na vitrine.
    await tx.query(
      `INSERT INTO cursos (slug, titulo, subtitulo, preco_centavos, publicado)
       VALUES ('temakeria-em-casa', 'Temakeria em Casa', 'Monte um delivery de temaki com custo na ponta do lápis.', 14700, true)`,
    );

    // A aluna comprou o curso principal e já assistiu às 3 primeiras aulas (está no meio da 4ª).
    await tx.query(
      `INSERT INTO matriculas (usuario_id, curso_id, origem, criada_em) VALUES ($1, $2, 'compra', $3)`,
      [ids.aluno, cursoId, agora],
    );
    for (const [i, aulaId] of aulaIds.slice(0, 4).entries()) {
      const fim = i < 3;
      await tx.query(
        `INSERT INTO progresso (usuario_id, aula_id, segundos, concluida_em, atualizado_em) VALUES ($1, $2, $3, $4, $5)`,
        [ids.aluno, aulaId, fim ? 300 : 210, fim ? agora : null, new Date(agora.getTime() - (4 - i) * 3600_000)],
      );
    }

    await cadastrarComunidade(tx, agora, cursoId, aulaIds, ids.admin!, ids.aluno!, modulos);
    await cadastrarVendas(tx, agora, cursoId, modulos);
  });
}

/**
 * Fase 4: quiz do primeiro módulo, um cupom e as vendas da turma fictícia
 * (o painel do criador abre com gráfico em vez de zeros).
 */
async function cadastrarVendas(tx: Banco, agora: Date, cursoId: number, modulos: { id: number }[]) {
  const quiz = [
    ['Por que lavar o arroz antes de cozinhar?', ['Para tirar o amido solto da superfície', 'Para deixar o arroz mais salgado', 'Não precisa lavar'], 0,
      'O amido solto deixa o arroz empapado. Lave até a água sair quase clara.'],
    ['O que vai no tempero do shari?', ['Shoyu e gengibre', 'Vinagre de arroz, açúcar e sal', 'Saquê e missô'], 1,
      'Vinagre de arroz, açúcar e sal, misturados ao arroz ainda morno.'],
    ['Qual arroz dá o ponto certo de sushi?', ['Agulhinha', 'Parboilizado', 'Japonês de grão curto'], 2,
      'O grão curto tem o amido certo para os grãos grudarem sem virar papa.'],
  ] as const;
  for (const [i, [enunciado, opcoes, correta, explicacao]] of quiz.entries()) {
    await tx.query(
      'INSERT INTO perguntas (modulo_id, enunciado, opcoes, correta, explicacao, ordem) VALUES ($1, $2, $3, $4, $5, $6)',
      [modulos[0]!.id, enunciado, opcoes, correta, explicacao, i + 1],
    );
  }
  await tx.query(
    `INSERT INTO cupons (codigo, tipo, valor, criado_em) VALUES ('SUSHI10', 'percentual', 10, $1)
     ON CONFLICT (codigo) DO UPDATE SET ativo = true, valido_ate = NULL, max_usos = NULL`,
    [agora],
  );

  // Cada aluno da turma tem o pedido que gerou a matrícula.
  const { rows } = await tx.query<{ id: number; usuario_id: number; nome: string; email: string; criada_em: Date }>(
    `SELECT m.id, m.usuario_id, u.nome, u.email, m.criada_em FROM matriculas m JOIN usuarios u ON u.id = m.usuario_id
      WHERE m.curso_id = $1 AND u.email LIKE '%@turma.demo.local' ORDER BY m.criada_em`,
    [cursoId],
  );
  for (const [i, m] of rows.entries()) {
    const comCupom = i % 3 === 1;
    const desconto = comCupom ? 1970 : 0;
    const { rows: p } = await tx.query<{ id: number }>(
      `INSERT INTO pedidos (codigo, curso_id, usuario_id, nome, email, preco_centavos, desconto_centavos, total_centavos,
                            status, provedor, pagamento_id, metodo, criado_em, aprovado_em)
       VALUES ($1, $2, $3, $4, $5, 19700, $6, $7, 'aprovado', 'simulado', $8, $9, $10, $10) RETURNING id`,
      [`demo${String(i).padStart(12, '0')}`, cursoId, m.usuario_id, m.nome, m.email, desconto, 19700 - desconto,
        `demo-${i}`, i % 2 ? 'credit_card' : 'pix', m.criada_em],
    );
    await tx.query('UPDATE matriculas SET pedido_id = $1 WHERE id = $2', [p[0]!.id, m.id]);
  }
  if (rows.length) await tx.query(`UPDATE cupons SET usos = $1 WHERE codigo = 'SUSHI10'`, [Math.floor((rows.length + 1) / 3)]);
}

/**
 * Turma fictícia: alunos com pontos espalhados no tempo (o ranking da semana, do mês e o geral
 * ficam diferentes), comentários, posts, avaliações e uma denúncia esperando a moderação.
 * Os alunos fictícios não conseguem entrar (senha desativada).
 */
const TURMA = [
  // nome, aulas concluídas, começou há N dias, intervalo entre aulas (dias)
  ['Carla Menezes', 11, 26, 2],
  ['Diego Ramos', 8, 10, 1],
  ['Fernanda Alves', 6, 5, 0.7],
  ['Gustavo Pires', 5, 18, 3],
  ['Helena Costa', 3, 2, 0.5],
  ['Igor Tavares', 1, 12, 1],
] as const;

async function cadastrarComunidade(
  tx: Banco, agora: Date, cursoId: number, aulaIds: number[], chefId: number, anaId: number, modulos: { id: number; aulas: number }[],
) {
  const atras = (dias: number) => new Date(agora.getTime() - dias * 86_400_000);
  const ids: number[] = [];
  for (const [nome] of TURMA) {
    const email = `${nome.split(' ')[0]!.toLowerCase()}@turma.demo.local`;
    const { rows } = await tx.query<{ id: number }>(
      `INSERT INTO usuarios (nome, email, senha_hash, papel, criado_em) VALUES ($1, $2, 'desativado', 'aluno', $3)
       ON CONFLICT (email) DO UPDATE SET nome = EXCLUDED.nome RETURNING id`,
      [nome, email, atras(40)],
    );
    ids.push(rows[0]!.id);
  }
  const todos = [...ids, anaId];
  // Recria tudo da turma (rodar o demo de novo não duplica).
  await tx.query('DELETE FROM posts WHERE usuario_id = ANY($1) OR usuario_id = $2', [todos, chefId]);
  await tx.query('DELETE FROM pontos_eventos WHERE usuario_id = ANY($1)', [todos]);

  const ponto = (uid: number, tipo: string, ref: string, pontos: number, em: Date) =>
    tx.query('INSERT INTO pontos_eventos (usuario_id, tipo, ref, pontos, em) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [
      uid, tipo, ref, pontos, em,
    ]);

  // Progresso + pontos de aula, módulo e curso, na ordem em que teriam acontecido.
  const progresso = async (uid: number, feitas: number, datas: (i: number) => Date, comPontos = true) => {
    let fimModulo = 0;
    for (let i = 0; i < feitas; i++) {
      const em = datas(i);
      await tx.query(
        `INSERT INTO progresso (usuario_id, aula_id, segundos, concluida_em, atualizado_em) VALUES ($1, $2, 300, $3, $3)
         ON CONFLICT (usuario_id, aula_id) DO NOTHING`,
        [uid, aulaIds[i], em],
      );
      if (!comPontos) continue;
      await ponto(uid, 'aula', String(aulaIds[i]), 10, em);
      // Fechou um módulo?
      let soma = 0;
      for (const [m, mod] of modulos.entries()) {
        soma += mod.aulas;
        if (i + 1 === soma && m >= fimModulo) {
          await ponto(uid, 'modulo', String(mod.id), 50, em);
          fimModulo = m + 1;
        }
      }
      if (i + 1 === aulaIds.length) await ponto(uid, 'curso', String(cursoId), 200, em);
    }
  };
  for (const [k, [, feitas, comecou, passo]] of TURMA.entries()) {
    const uid = ids[k]!;
    await tx.query(
      `INSERT INTO matriculas (usuario_id, curso_id, origem, criada_em) VALUES ($1, $2, 'compra', $3) ON CONFLICT DO NOTHING`,
      [uid, cursoId, atras(comecou + 1)],
    );
    await progresso(uid, feitas, (i) => atras(Math.max(0.05, comecou - i * passo)));
  }
  await progresso(anaId, 3, () => agora);

  // ---- comentários na aula do arroz
  const comentario = async (uid: number, texto: string, em: Date, op: { pai?: number; aula?: number; post?: number; util?: boolean } = {}) => {
    const { rows } = await tx.query<{ id: number }>(
      `INSERT INTO comentarios (usuario_id, aula_id, post_id, pai_id, texto, criado_em, util_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [uid, op.aula ?? null, op.post ?? null, op.pai ?? null, texto, em, op.util ? em : null],
    );
    const id = rows[0]!.id;
    await ponto(uid, 'comentario', `c:${id}`, 2, em);
    if (op.util) await ponto(uid, 'resposta_util', `c:${id}`, 15, em);
    return id;
  };
  const curtir = async (comentarioId: number, quem: number[]) => {
    for (const u of quem) await tx.query('INSERT INTO curtidas_comentario VALUES ($1, $2) ON CONFLICT DO NOTHING', [comentarioId, u]);
  };
  const [carla, diego, fernanda, gustavo, helena, igor] = ids as [number, number, number, number, number, number];
  const arroz = aulaIds[1]!;

  const duvida = await comentario(carla, 'Meu arroz sempre fica empapado. É a quantidade de água ou o tempo de descanso?', atras(20), { aula: arroz });
  await comentario(diego, 'Aqui resolveu usar um pouco menos de água do que o pacote manda e lavar até a água sair clarinha.', atras(19.5), {
    aula: arroz, pai: duvida, util: true,
  });
  const respChef = await comentario(chefId, 'Quase sempre é a lavagem. Lave até a água sair quase transparente e deixe escorrer 30 min antes de cozinhar. 😉', atras(19), {
    aula: arroz, pai: duvida,
  });
  await curtir(respChef, [carla, diego, fernanda]);
  const elogio = await comentario(fernanda, 'A proporção do vinagre dessa aula salvou meu sábado 🍣', atras(3), { aula: arroz });
  await curtir(elogio, [gustavo, helena, anaId]);
  await comentario(helena, 'Dá para fazer com arroz agulhinha ou precisa ser o japonês mesmo?', atras(1), { aula: arroz });

  // ---- feed da comunidade
  const post = async (uid: number, categoria: string, texto: string, em: Date, fixado = false) => {
    const { rows } = await tx.query<{ id: number }>(
      `INSERT INTO posts (usuario_id, categoria, texto, criado_em, fixado_em) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [uid, categoria, texto, em, fixado ? em : null],
    );
    const id = rows[0]!.id;
    await ponto(uid, 'comentario', `p:${id}`, 2, em);
    return id;
  };
  await post(
    chefId, 'avisos',
    'Bem-vindos à comunidade! 🍣 Mostrem o primeiro hossomaki na categoria Resultados, tirem dúvidas em Dúvidas e, toda sexta, eu respondo as perguntas mais curtidas.',
    atras(30), true,
  );
  const faca = await post(helena, 'duvidas', 'Alguém indica uma faca boa para começar, até uns R$ 150?', atras(2));
  await comentario(carla, 'Comprei uma gyuto de aço carbono nessa faixa e estou gostando. Só não pode deixar molhada.', atras(1.8), { post: faca });
  await comentario(chefId, 'Para começar, qualquer faca bem afiada serve. Vale mais investir numa pedra de afiar (aula 4 do módulo 2).', atras(1.5), { post: faca });
  const uramaki = await post(gustavo, 'resultados', 'Primeiro uramaki saiu! O gergelim ainda escapou um pouco no corte, mas a família aprovou. 🙌', atras(4));
  await tx.query('INSERT INTO curtidas_post SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING', [uramaki, [carla, diego, fernanda, anaId, chefId]]);
  await post(diego, 'conversa', 'Quem mais vai fazer rodízio em casa no fim de semana? Vou testar o hot roll da aula 8.', atras(0.5));
  const spam = await post(igor, 'conversa', 'Vendo facas importadas com desconto, chama no direct!!!', atras(0.3));
  for (const [quem, motivo] of [[carla, 'Propaganda'], [fernanda, 'Venda de produto, não tem a ver com o curso']] as const) {
    await tx.query('INSERT INTO denuncias (usuario_id, post_id, motivo, criada_em) VALUES ($1, $2, $3, $4)', [quem, spam, motivo, atras(0.2)]);
  }

  // ---- avaliações do curso (com depoimento)
  const avaliacoes = [
    [carla, 5, 'Fiz o curso inteiro e hoje faço rodízio para a família todo mês. O módulo do arroz vale o curso sozinho.', 6],
    [diego, 5, 'Aulas curtas e diretas. Dá para assistir no celular e ir fazendo junto na bancada.', 3],
    [fernanda, 4, 'Muito bom! Só queria mais receitas de molho.', 1],
    [gustavo, 5, '', 8],
  ] as const;
  for (const [uid, estrelas, depoimento, dias] of avaliacoes) {
    await tx.query('INSERT INTO avaliacoes_curso (usuario_id, curso_id, estrelas, depoimento, em) VALUES ($1, $2, $3, $4, $5)', [
      uid, cursoId, estrelas, depoimento, atras(dias),
    ]);
    await ponto(uid, 'avaliacao', `c:${cursoId}`, 5, atras(dias));
  }
  for (const [uid, estrelas] of [[carla, 5], [diego, 4], [fernanda, 5], [helena, 5]] as const) {
    await tx.query('INSERT INTO avaliacoes_aula (usuario_id, aula_id, estrelas, em) VALUES ($1, $2, $3, $4)', [uid, arroz, estrelas, atras(2)]);
  }
  void igor;
}
