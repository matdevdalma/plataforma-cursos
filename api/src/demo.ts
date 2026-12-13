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
    await tx.query('DELETE FROM cursos WHERE slug = ANY($1)', [[CURSO.slug, 'temakeria-em-casa']]);
    const { rows: c } = await tx.query<{ id: number }>(
      `INSERT INTO cursos (slug, titulo, subtitulo, descricao, preco_centavos, publicado)
       VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
      [CURSO.slug, CURSO.titulo, CURSO.subtitulo, CURSO.descricao, CURSO.preco_centavos],
    );
    const cursoId = c[0]!.id;
    const aulaIds: number[] = [];
    for (const [i, m] of CURSO.modulos.entries()) {
      const { rows: mod } = await tx.query<{ id: number }>(
        'INSERT INTO modulos (curso_id, titulo, ordem) VALUES ($1, $2, $3) RETURNING id',
        [cursoId, m.titulo, i + 1],
      );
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
  });
}
