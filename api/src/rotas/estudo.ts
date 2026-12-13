import { Router } from 'express';
import { z } from 'zod';
import { acessoAula, temMatricula, type AulaComCurso } from '../acesso.js';
import type { Banco } from '../banco.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { darPontos } from '../pontos.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import type { UsuarioLogado } from '../seguranca/sessao.js';
import { ehEquipe, nomeCurto } from '../social.js';
import * as v from '../validacao.js';

/** Só avalia quem já viu uma parte de verdade (evita nota de quem nem assistiu). */
export const MINIMO_PARA_AVALIAR = 0.3;

/**
 * Anotações pessoais e avaliações.
 *
 *   GET    /aulas/:id/anotacoes       minhas anotações nesta aula
 *   POST   /aulas/:id/anotacoes       { segundo, texto }
 *   DELETE /anotacoes/:id             (só as minhas)
 *   PUT    /aulas/:id/avaliacao       { estrelas }
 *   PUT    /cursos/:slug/avaliacao    { estrelas, depoimento }
 */
export function rotasEstudo(banco: Banco, op: { agora: () => Date }) {
  const r = Router();

  async function aulaLiberada(id: unknown, usuario: UsuarioLogado) {
    const { aula, pode } = await acessoAula(banco, usuario, v.lerId(id), op.agora());
    if (!aula) throw naoEncontrado('Aula');
    if (!pode) throw new ErroHttp(403, 'Sem acesso a esta aula.');
    return aula;
  }

  r.get('/aulas/:id/anotacoes', async (req, res) => {
    const usuario = usuarioDe(res);
    const aula = await aulaLiberada(req.params.id, usuario);
    const { rows } = await banco.query(
      'SELECT id, segundo, texto, criada_em FROM anotacoes WHERE usuario_id = $1 AND aula_id = $2 ORDER BY segundo, id',
      [usuario.id, aula.id],
    );
    res.json(rows);
  });

  r.post('/aulas/:id/anotacoes', async (req, res) => {
    const usuario = usuarioDe(res);
    const aula = await aulaLiberada(req.params.id, usuario);
    const { segundo, texto } = z
      .object({ segundo: z.number().int().min(0).max(24 * 3600), texto: z.string().trim().min(1, 'Escreva a anotação').max(1000) })
      .parse(req.body);
    const { rows: conta } = await banco.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM anotacoes WHERE usuario_id = $1 AND aula_id = $2',
      [usuario.id, aula.id],
    );
    if ((conta[0]?.n ?? 0) >= 200) throw new ErroHttp(400, 'Limite de 200 anotações por aula.');
    const { rows } = await banco.query(
      `INSERT INTO anotacoes (usuario_id, aula_id, segundo, texto, criada_em) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, segundo, texto, criada_em`,
      [usuario.id, aula.id, segundo, texto, op.agora()],
    );
    res.status(201).json(rows[0]);
  });

  r.delete('/anotacoes/:id', async (req, res) => {
    const usuario = usuarioDe(res);
    // Só apaga se for do próprio usuário. Anotação de outro dá 404 (nem confirmamos que existe).
    const { rows } = await banco.query('DELETE FROM anotacoes WHERE id = $1 AND usuario_id = $2 RETURNING id', [
      v.lerId(req.params.id),
      usuario.id,
    ]);
    if (!rows[0]) throw naoEncontrado('Anotação');
    res.status(204).end();
  });

  r.put('/aulas/:id/avaliacao', async (req, res) => {
    const usuario = usuarioDe(res);
    const aula = await aulaLiberada(req.params.id, usuario);
    const { estrelas } = z.object({ estrelas: z.number().int().min(1).max(5) }).parse(req.body);
    if (!(await podeAvaliarAula(banco, usuario, aula))) {
      throw new ErroHttp(403, 'Assista a pelo menos 30% da aula para avaliar.');
    }
    const agora = op.agora();
    const pontos = await banco.transacao(async (tx) => {
      await tx.query(
        `INSERT INTO avaliacoes_aula (usuario_id, aula_id, estrelas, em) VALUES ($1, $2, $3, $4)
         ON CONFLICT (usuario_id, aula_id) DO UPDATE SET estrelas = EXCLUDED.estrelas, em = EXCLUDED.em`,
        [usuario.id, aula.id, estrelas, agora],
      );
      return darPontos(tx, usuario.id, 'avaliacao', `a:${aula.id}`, agora);
    });
    res.json({ ...(await resumoAvaliacaoAula(banco, usuario, aula)), pontos });
  });

  r.put('/cursos/:slug/avaliacao', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { rows: cursos } = await banco.query<{ id: number; publicado: boolean }>('SELECT id, publicado FROM cursos WHERE slug = $1', [
      v.slug.parse(req.params.slug),
    ]);
    const curso = cursos[0];
    if (!curso || !curso.publicado) throw naoEncontrado('Curso');
    const { estrelas, depoimento } = z
      .object({ estrelas: z.number().int().min(1).max(5), depoimento: z.string().trim().max(1000).default('') })
      .parse(req.body);
    if (!(await podeAvaliarCurso(banco, usuario, curso.id, agora))) {
      throw new ErroHttp(403, 'Conclua pelo menos 30% das aulas para avaliar o curso.');
    }
    const pontos = await banco.transacao(async (tx) => {
      // Mudou o depoimento: volta a aparecer (a moderação revê se precisar).
      await tx.query(
        `INSERT INTO avaliacoes_curso (usuario_id, curso_id, estrelas, depoimento, em) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (usuario_id, curso_id) DO UPDATE
            SET estrelas = EXCLUDED.estrelas, depoimento = EXCLUDED.depoimento, em = EXCLUDED.em,
                oculto_em = CASE WHEN avaliacoes_curso.depoimento = EXCLUDED.depoimento THEN avaliacoes_curso.oculto_em END`,
        [usuario.id, curso.id, estrelas, depoimento, agora],
      );
      return darPontos(tx, usuario.id, 'avaliacao', `c:${curso.id}`, agora);
    });
    res.json({ ...(await resumoAvaliacaoCurso(banco, usuario, curso.id, agora)), pontos });
  });

  return r;
}

/** Aula: concluída, ou vídeo assistido (de verdade, medido no servidor) em pelo menos 30%. */
export async function podeAvaliarAula(banco: Banco, usuario: UsuarioLogado, aula: Pick<AulaComCurso, 'id'>) {
  if (ehEquipe(usuario)) return false;
  const { rows } = await banco.query<{ ok: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM progresso WHERE usuario_id = $1 AND aula_id = $2 AND concluida_em IS NOT NULL)
         OR (EXISTS (SELECT 1 FROM videos v WHERE v.aula_id = $2)
             AND coalesce((SELECT sum(r.assistido_seg) FROM reproducoes r WHERE r.usuario_id = $1 AND r.aula_id = $2), 0)
                 >= (SELECT v.duracao_seg FROM videos v WHERE v.aula_id = $2) * $3::float) AS ok`,
    [usuario.id, aula.id, MINIMO_PARA_AVALIAR],
  );
  return rows[0]?.ok === true;
}

/** Curso: aluno com matrícula ativa que concluiu pelo menos 30% das aulas. */
export async function podeAvaliarCurso(banco: Banco, usuario: UsuarioLogado, cursoId: number, agora: Date) {
  if (ehEquipe(usuario)) return false;
  if (!(await temMatricula(banco, usuario, cursoId, agora))) return false;
  const { rows } = await banco.query<{ total: number; feitas: number }>(
    `SELECT count(*)::int AS total, count(p.concluida_em)::int AS feitas
       FROM aulas a JOIN modulos m ON m.id = a.modulo_id
       LEFT JOIN progresso p ON p.aula_id = a.id AND p.usuario_id = $1
      WHERE m.curso_id = $2`,
    [usuario.id, cursoId],
  );
  const { total = 0, feitas = 0 } = rows[0] ?? {};
  return total > 0 && feitas / total >= MINIMO_PARA_AVALIAR;
}

export async function resumoAvaliacaoAula(banco: Banco, usuario: UsuarioLogado, aula: Pick<AulaComCurso, 'id'>) {
  const { rows } = await banco.query<{ media: number | null; total: number; minha: number | null }>(
    `SELECT round(avg(estrelas)::numeric, 1)::float AS media, count(*)::int AS total,
            (SELECT estrelas FROM avaliacoes_aula WHERE aula_id = $1 AND usuario_id = $2) AS minha
       FROM avaliacoes_aula WHERE aula_id = $1`,
    [aula.id, usuario.id],
  );
  return { ...rows[0]!, pode: await podeAvaliarAula(banco, usuario, aula) };
}

/** Para a página do curso: média, total, minha avaliação e os depoimentos visíveis. */
export async function resumoAvaliacaoCurso(banco: Banco, usuario: UsuarioLogado | undefined, cursoId: number, agora: Date) {
  const { rows } = await banco.query<{ media: number | null; total: number }>(
    `SELECT round(avg(estrelas)::numeric, 1)::float AS media, count(*)::int AS total FROM avaliacoes_curso WHERE curso_id = $1`,
    [cursoId],
  );
  const equipe = usuario ? ehEquipe(usuario) : false;
  const { rows: depo } = await banco.query<{ usuario_id: number; nome: string; estrelas: number; depoimento: string; em: Date; oculto: boolean }>(
    `SELECT a.usuario_id, u.nome, a.estrelas, a.depoimento, a.em, a.oculto_em IS NOT NULL AS oculto
       FROM avaliacoes_curso a JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.curso_id = $1 AND a.depoimento <> '' AND ($2::boolean OR a.oculto_em IS NULL)
      ORDER BY a.oculto_em IS NOT NULL, a.estrelas DESC, a.em DESC LIMIT ${equipe ? 50 : 6}`,
    [cursoId, equipe],
  );
  let minha = null;
  let pode = false;
  if (usuario) {
    const { rows: m } = await banco.query('SELECT estrelas, depoimento FROM avaliacoes_curso WHERE curso_id = $1 AND usuario_id = $2', [
      cursoId,
      usuario.id,
    ]);
    minha = m[0] ?? null;
    pode = await podeAvaliarCurso(banco, usuario, cursoId, agora);
  }
  return {
    ...rows[0]!,
    minha,
    pode,
    depoimentos: depo.map((d) => ({
      usuario_id: d.usuario_id,
      nome: nomeCurto(d.nome),
      estrelas: d.estrelas,
      depoimento: d.depoimento,
      em: d.em,
      ...(equipe ? { oculto: d.oculto } : {}),
    })),
  };
}
