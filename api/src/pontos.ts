import type { Banco } from './banco.js';

/**
 * Pontos, níveis e conquistas. ÚNICA porta de entrada para dar pontos: nenhuma rota grava
 * em pontos_eventos direto. Assim as regras (valores, teto diário, equipe não pontua)
 * ficam num lugar só.
 */
export const REGRAS = {
  aula: 10, //            concluiu uma aula
  modulo: 50, //          concluiu todas as aulas de um módulo
  curso: 200, //          concluiu o curso inteiro
  sequencia: 5, //        bônus por dia seguido concluindo aula (a partir do 2º dia)
  comentario: 2, //       comentário ou post sem foto
  resultado: 20, //       post com foto na categoria "Resultados"
  resposta_util: 15, //   a equipe marcou sua resposta como útil
  avaliacao: 5, //        avaliou uma aula ou o curso
  quiz: 30, //            passou no quiz do módulo (70% de acertos)
} as const;
export type TipoPonto = keyof typeof REGRAS;

/**
 * Teto por dia, contra "farm" de pontos (100 comentários "legal!" não viram 200 pontos).
 * Passou do teto, a ação continua valendo, só não rende pontos.
 */
const TETO_DIARIO: Partial<Record<TipoPonto, number>> = { comentario: 10, resultado: 1, avaliacao: 10 };

/**
 * Níveis por pontos acumulados. Os nomes são do primeiro cliente (curso de sushi);
 * para outro criador, troque só esta lista.
 */
export const NIVEIS = [
  { nome: 'Aprendiz', minimo: 0 },
  { nome: 'Ajudante de bancada', minimo: 100 },
  { nome: 'Itamae', minimo: 350 },
  { nome: 'Mestre itamae', minimo: 800 },
  { nome: 'Shokunin', minimo: 1500 },
] as const;

export function nivelDe(pontos: number) {
  let i = 0;
  while (i + 1 < NIVEIS.length && pontos >= NIVEIS[i + 1]!.minimo) i++;
  const atual = NIVEIS[i]!;
  const proximo = NIVEIS[i + 1] ?? null;
  return {
    numero: i + 1,
    nome: atual.nome,
    pontos,
    minimo: atual.minimo,
    proximo: proximo ? { nome: proximo.nome, minimo: proximo.minimo } : null,
  };
}

// ------------------------------------------------------------------ dias e períodos
/**
 * O "dia" do aluno é o de Brasília. O Brasil não tem horário de verão desde 2019,
 * então o fuso é fixo: UTC-3.
 */
const FUSO_MS = -3 * 60 * 60 * 1000;
export const diaDe = (d: Date) => new Date(d.getTime() + FUSO_MS).toISOString().slice(0, 10);
/** Meia-noite (de Brasília) do dia "AAAA-MM-DD", como instante UTC. */
const meiaNoite = (dia: string) => new Date(new Date(`${dia}T00:00:00Z`).getTime() - FUSO_MS);
const diaAnterior = (dia: string) => new Date(new Date(`${dia}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);

export type Periodo = 'semana' | 'mes' | 'geral';
/** Início do período no fuso de Brasília. Semana começa na segunda-feira. */
export function inicioDoPeriodo(periodo: Periodo, agora: Date): Date {
  if (periodo === 'geral') return new Date(0);
  const dia = diaDe(agora);
  if (periodo === 'mes') return meiaNoite(`${dia.slice(0, 8)}01`);
  const semana = new Date(`${dia}T00:00:00Z`).getUTCDay(); // 0 = domingo
  const voltar = (semana + 6) % 7;
  return meiaNoite(new Date(new Date(`${dia}T00:00:00Z`).getTime() - voltar * 86_400_000).toISOString().slice(0, 10));
}

// ------------------------------------------------------------------ dar e tirar pontos
/**
 * Dá pontos (se a regra permitir). Devolve quantos pontos entraram (0 se não rendeu).
 * Idempotente: chamar de novo com o mesmo tipo + ref não soma nada.
 */
export async function darPontos(banco: Banco, usuarioId: number, tipo: TipoPonto, ref: string, agora: Date): Promise<number> {
  const { rows: u } = await banco.query<{ papel: string }>('SELECT papel FROM usuarios WHERE id = $1', [usuarioId]);
  // A equipe (criador e moderadores) não disputa o ranking com os alunos.
  if (u[0]?.papel !== 'aluno') return 0;

  const teto = TETO_DIARIO[tipo];
  if (teto !== undefined) {
    const { rows } = await banco.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM pontos_eventos WHERE usuario_id = $1 AND tipo = $2 AND em >= $3',
      [usuarioId, tipo, meiaNoite(diaDe(agora))],
    );
    if ((rows[0]?.n ?? 0) >= teto) return 0;
  }
  const { rows } = await banco.query<{ pontos: number }>(
    `INSERT INTO pontos_eventos (usuario_id, tipo, ref, pontos, em) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (usuario_id, tipo, ref) DO NOTHING RETURNING pontos`,
    [usuarioId, tipo, ref, REGRAS[tipo], agora],
  );
  return rows[0]?.pontos ?? 0;
}

/** Tira os pontos de um feito desfeito (comentário removido, resposta desmarcada como útil). */
export async function tirarPontos(banco: Banco, usuarioId: number, tipo: TipoPonto, ref: string) {
  await banco.query('DELETE FROM pontos_eventos WHERE usuario_id = $1 AND tipo = $2 AND ref = $3', [usuarioId, tipo, ref]);
}

/**
 * Aula concluída: pontos da aula, do módulo (se fechou), do curso (se fechou) e da sequência
 * de dias. Chamado pelo player (quando o servidor confirma os 85%) e pelo botão das aulas sem vídeo.
 */
export async function registrarConclusao(banco: Banco, usuarioId: number, aulaId: number, agora: Date) {
  let total = await darPontos(banco, usuarioId, 'aula', String(aulaId), agora);

  const { rows } = await banco.query<{ modulo_id: number; curso_id: number; modulo_ok: boolean; curso_ok: boolean }>(
    `SELECT a.modulo_id, m.curso_id,
            (SELECT bool_and(p.concluida_em IS NOT NULL) FROM aulas x
               LEFT JOIN progresso p ON p.aula_id = x.id AND p.usuario_id = $1 WHERE x.modulo_id = a.modulo_id) AS modulo_ok,
            (SELECT bool_and(p.concluida_em IS NOT NULL) FROM aulas x JOIN modulos y ON y.id = x.modulo_id
               LEFT JOIN progresso p ON p.aula_id = x.id AND p.usuario_id = $1 WHERE y.curso_id = m.curso_id) AS curso_ok
       FROM aulas a JOIN modulos m ON m.id = a.modulo_id WHERE a.id = $2`,
    [usuarioId, aulaId],
  );
  const r = rows[0];
  if (r?.modulo_ok) total += await darPontos(banco, usuarioId, 'modulo', String(r.modulo_id), agora);
  if (r?.curso_ok) total += await darPontos(banco, usuarioId, 'curso', String(r.curso_id), agora);

  // Sequência: concluiu aula hoje E ontem → bônus de hoje (uma vez por dia).
  const dias = await diasComAula(banco, usuarioId);
  const hoje = diaDe(agora);
  if (dias.has(hoje) && dias.has(diaAnterior(hoje))) total += await darPontos(banco, usuarioId, 'sequencia', hoje, agora);
  return total;
}

async function diasComAula(banco: Banco, usuarioId: number) {
  const { rows } = await banco.query<{ em: Date }>(`SELECT em FROM pontos_eventos WHERE usuario_id = $1 AND tipo = 'aula'`, [usuarioId]);
  return new Set(rows.map((r) => diaDe(new Date(r.em))));
}

/** Maior sequência de dias seguidos concluindo aula (para as conquistas). */
function maiorSequencia(dias: Set<string>) {
  let maior = 0;
  for (const dia of dias) {
    if (dias.has(diaAnterior(dia))) continue; // não é começo de sequência
    let n = 1;
    let d = dia;
    for (;;) {
      const seguinte = new Date(new Date(`${d}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
      if (!dias.has(seguinte)) break;
      n++;
      d = seguinte;
    }
    maior = Math.max(maior, n);
  }
  return maior;
}

// ------------------------------------------------------------------ conquistas
/**
 * Conquistas (selos). Não ficam guardadas: saem dos eventos de pontos na hora.
 * Mudar uma regra aqui vale para todo mundo, inclusive para o passado.
 */
const CONQUISTAS = [
  { id: 'primeira-aula', emoji: '🎬', nome: 'Primeira aula', descricao: 'Concluiu a primeira aula.', confere: (c: Contas) => c.aula >= 1 },
  { id: 'modulo', emoji: '📦', nome: 'Módulo fechado', descricao: 'Concluiu um módulo inteiro.', confere: (c: Contas) => c.modulo >= 1 },
  { id: 'curso', emoji: '🎓', nome: 'Curso completo', descricao: 'Concluiu um curso do começo ao fim.', confere: (c: Contas) => c.curso >= 1 },
  { id: 'sequencia-3', emoji: '🔥', nome: '3 dias seguidos', descricao: 'Concluiu aula em 3 dias seguidos.', confere: (c: Contas) => c.sequencia >= 3 },
  { id: 'sequencia-7', emoji: '☄️', nome: '7 dias seguidos', descricao: 'Uma semana inteira sem parar.', confere: (c: Contas) => c.sequencia >= 7 },
  { id: 'conversa', emoji: '💬', nome: 'Puxou conversa', descricao: 'Fez o primeiro comentário.', confere: (c: Contas) => c.comentario >= 1 },
  { id: 'participativo', emoji: '🗣️', nome: 'Participativo', descricao: 'Fez 25 comentários.', confere: (c: Contas) => c.comentario >= 25 },
  { id: 'ajudou', emoji: '🤝', nome: 'Ajudou a turma', descricao: 'Teve uma resposta marcada como útil.', confere: (c: Contas) => c.resposta_util >= 1 },
  { id: 'resultado', emoji: '📸', nome: 'Mostrou o resultado', descricao: 'Postou a foto do que fez.', confere: (c: Contas) => c.resultado >= 1 },
  { id: 'quiz', emoji: '🧠', nome: 'Mandou bem no quiz', descricao: 'Passou no quiz de um módulo.', confere: (c: Contas) => c.quiz >= 1 },
  { id: 'avaliador', emoji: '⭐', nome: 'Deu sua opinião', descricao: 'Avaliou uma aula ou o curso.', confere: (c: Contas) => c.avaliacao >= 1 },
] as const;

type Contas = Record<TipoPonto, number>;

export async function resumoDe(banco: Banco, usuarioId: number) {
  const { rows } = await banco.query<{ tipo: TipoPonto; n: number; pontos: number }>(
    'SELECT tipo, count(*)::int AS n, sum(pontos)::int AS pontos FROM pontos_eventos WHERE usuario_id = $1 GROUP BY tipo',
    [usuarioId],
  );
  const contas = Object.fromEntries(Object.keys(REGRAS).map((t) => [t, 0])) as Contas;
  let pontos = 0;
  for (const r of rows) {
    contas[r.tipo] = r.n;
    pontos += r.pontos;
  }
  // Comentários contam mesmo depois do teto diário (o teto só corta os pontos).
  const { rows: coment } = await banco.query<{ n: number }>(
    `SELECT ((SELECT count(*) FROM comentarios WHERE usuario_id = $1 AND removido_em IS NULL)
           + (SELECT count(*) FROM posts WHERE usuario_id = $1 AND removido_em IS NULL))::int AS n`,
    [usuarioId],
  );
  contas.comentario = Math.max(contas.comentario, coment[0]?.n ?? 0);
  contas.sequencia = maiorSequencia(await diasComAula(banco, usuarioId));
  return {
    nivel: nivelDe(pontos),
    conquistas: CONQUISTAS.map(({ confere, ...c }) => ({ ...c, obtida: confere(contas) })),
  };
}
