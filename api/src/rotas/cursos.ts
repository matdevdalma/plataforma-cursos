import { Router } from 'express';
import { z } from 'zod';
import { acessoAula, liberaEm } from '../acesso.js';
import type { Banco } from '../banco.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { registrarConclusao } from '../pontos.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import { resumoAvaliacaoAula, resumoAvaliacaoCurso } from './estudo.js';
import * as v from '../validacao.js';

interface LinhaAula {
  modulo_id: number;
  modulo_titulo: string;
  liberar_apos_dias: number;
  perguntas: number;
  quiz_ok: boolean;
  aula_id: number | null;
  titulo: string | null;
  duracao_seg: number | null;
  previa: boolean | null;
  segundos: number | null;
  concluida: boolean | null;
}

/**
 * Parte do aluno: vitrine de cursos, página do curso (módulos e aulas), aula e progresso.
 * A vitrine e a página do curso são públicas (servem de página de vendas). A aula exige login + acesso.
 */
export function rotasCursos(banco: Banco, op: { agora: () => Date }) {
  const r = Router();

  r.get('/config', async (_req, res) => {
    const { rows } = await banco.query(
      'SELECT nome, slogan, criador, instagram, cor_primaria, cadastro_aberto, garantia_dias FROM config',
    );
    res.json(rows[0]);
  });

  /** Quem é da equipe (admin/moderador) enxerga tudo como se tivesse comprado. */
  const quem = (u: { id: number; papel: string } | undefined) => ({ id: u?.id ?? 0, equipe: u ? u.papel !== 'aluno' : false });

  r.get('/cursos', async (_req, res) => {
    const u = quem(res.locals.usuario);
    const { rows } = await banco.query(
      `SELECT c.id, c.slug, c.titulo, c.subtitulo, c.capa_url, c.preco_centavos,
              (SELECT count(*)::int FROM aulas a JOIN modulos m ON m.id = a.modulo_id WHERE m.curso_id = c.id) AS total_aulas,
              (SELECT coalesce(sum(a.duracao_seg), 0)::int FROM aulas a JOIN modulos m ON m.id = a.modulo_id WHERE m.curso_id = c.id) AS duracao_total,
              (SELECT count(*)::int FROM progresso p JOIN aulas a ON a.id = p.aula_id JOIN modulos m ON m.id = a.modulo_id
                WHERE m.curso_id = c.id AND p.usuario_id = $1 AND p.concluida_em IS NOT NULL) AS concluidas,
              ($3::boolean OR EXISTS (
                 SELECT 1 FROM matriculas mt WHERE mt.usuario_id = $1 AND mt.curso_id = c.id
                    AND mt.revogada_em IS NULL AND (mt.valida_ate IS NULL OR mt.valida_ate > $2))) AS tem_acesso,
              -- "Continuar": a última aula que ele abriu e não terminou; senão, a primeira não concluída.
              coalesce(
                (SELECT p.aula_id FROM progresso p JOIN aulas a ON a.id = p.aula_id JOIN modulos m ON m.id = a.modulo_id
                  WHERE m.curso_id = c.id AND p.usuario_id = $1 AND p.concluida_em IS NULL
                  ORDER BY p.atualizado_em DESC LIMIT 1),
                (SELECT a.id FROM aulas a JOIN modulos m ON m.id = a.modulo_id
                   LEFT JOIN progresso p ON p.aula_id = a.id AND p.usuario_id = $1
                  WHERE m.curso_id = c.id AND p.concluida_em IS NULL
                  ORDER BY m.ordem, a.ordem, a.id LIMIT 1)
              ) AS continuar_aula_id,
              (SELECT round(avg(av.estrelas)::numeric, 1)::float FROM avaliacoes_curso av WHERE av.curso_id = c.id) AS nota,
              (SELECT count(*)::int FROM avaliacoes_curso av WHERE av.curso_id = c.id) AS avaliacoes
         FROM cursos c
        WHERE c.publicado
        ORDER BY c.id`,
      [u.id, op.agora(), u.equipe],
    );
    res.json(rows);
  });

  r.get('/cursos/:slug', async (req, res) => {
    const slug = v.slug.parse(req.params.slug);
    const u = quem(res.locals.usuario);
    const { rows: cursos } = await banco.query<{ id: number; publicado: boolean; tem_acesso: boolean }>(
      `SELECT c.id, c.slug, c.titulo, c.subtitulo, c.descricao, c.capa_url, c.preco_centavos, c.publicado,
              ($3::boolean OR EXISTS (
                 SELECT 1 FROM matriculas mt WHERE mt.usuario_id = $2 AND mt.curso_id = c.id
                    AND mt.revogada_em IS NULL AND (mt.valida_ate IS NULL OR mt.valida_ate > $4))) AS tem_acesso
         FROM cursos c WHERE c.slug = $1`,
      [slug, u.id, u.equipe, op.agora()],
    );
    const curso = cursos[0];
    if (!curso || (!curso.publicado && !u.equipe)) throw naoEncontrado('Curso');

    // LEFT JOIN: módulo sem aula também aparece (com aula_id nulo).
    const { rows } = await banco.query<LinhaAula>(
      `SELECT m.id AS modulo_id, m.titulo AS modulo_titulo, m.liberar_apos_dias,
              (SELECT count(*)::int FROM perguntas q WHERE q.modulo_id = m.id) AS perguntas,
              EXISTS (SELECT 1 FROM pontos_eventos pe WHERE pe.usuario_id = $2 AND pe.tipo = 'quiz' AND pe.ref = m.id::text) AS quiz_ok,
              a.id AS aula_id, a.titulo, a.duracao_seg, a.previa,
              coalesce(p.segundos, 0) AS segundos, (p.concluida_em IS NOT NULL) AS concluida
         FROM modulos m
         LEFT JOIN aulas a ON a.modulo_id = m.id
         LEFT JOIN progresso p ON p.aula_id = a.id AND p.usuario_id = $2
        WHERE m.curso_id = $1
        ORDER BY m.ordem, m.id, a.ordem, a.id`,
      [curso.id, u.id],
    );
    const avaliacoes = await resumoAvaliacaoCurso(banco, res.locals.usuario, curso.id, op.agora());
    // Drip: quando cada módulo libera para ESTE aluno (pela data da matrícula dele).
    const logado = res.locals.usuario;
    const modulos = await Promise.all(
      montarModulos(rows).map(async (m) => {
        const libera = logado && curso.tem_acesso ? await liberaEm(banco, logado, curso.id, m.liberar_apos_dias) : null;
        const { liberar_apos_dias: _, ...resto } = m;
        return { ...resto, libera_em: libera && libera > op.agora() ? libera : null };
      }),
    );
    res.json({ ...curso, modulos, avaliacoes });
  });

  r.get('/aulas/:id', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { aula, pode, libera_em } = await acessoAula(banco, usuario, v.lerId(req.params.id), agora);
    if (!aula) throw naoEncontrado('Aula');

    const { rows: cursos } = await banco.query<{ id: number; slug: string; titulo: string }>(
      'SELECT id, slug, titulo FROM cursos WHERE id = $1',
      [aula.curso_id],
    );
    const curso = cursos[0]!;
    if (!pode) {
      if (libera_em) {
        const data = libera_em.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', timeZone: 'America/Sao_Paulo' });
        res.status(403).json({ erro: `Este módulo libera em ${data}.`, curso, libera_em });
        return;
      }
      // 403 com o curso: o site mostra "esta aula é para alunos" com o botão de comprar.
      res.status(403).json({ erro: 'Esta aula é exclusiva para alunos do curso.', curso });
      return;
    }

    const [{ rows: materiais }, { rows: sequencia }, { rows: prog }, { rows: modulo }, { rows: video }] = await Promise.all([
      banco.query('SELECT id, titulo, url FROM materiais WHERE aula_id = $1 ORDER BY id', [aula.id]),
      banco.query<{ id: number }>(
        `SELECT a.id FROM aulas a JOIN modulos m ON m.id = a.modulo_id
          WHERE m.curso_id = $1 ORDER BY m.ordem, m.id, a.ordem, a.id`,
        [aula.curso_id],
      ),
      banco.query<{ segundos: number; concluida: boolean }>(
        'SELECT segundos, concluida_em IS NOT NULL AS concluida FROM progresso WHERE usuario_id = $1 AND aula_id = $2',
        [usuario.id, aula.id],
      ),
      banco.query<{ titulo: string }>('SELECT titulo FROM modulos WHERE id = $1', [aula.modulo_id]),
      banco.query('SELECT qualidades, duracao_seg FROM videos WHERE aula_id = $1', [aula.id]),
    ]);
    const [avaliacao, { rows: coment }] = await Promise.all([
      resumoAvaliacaoAula(banco, usuario, aula),
      banco.query<{ n: number }>('SELECT count(*)::int AS n FROM comentarios WHERE aula_id = $1 AND removido_em IS NULL', [aula.id]),
    ]);
    const i = sequencia.findIndex((s) => s.id === aula.id);
    const { publicado: _, liberar_apos_dias: __, ...dados } = aula;
    res.json({
      ...dados,
      modulo_titulo: modulo[0]?.titulo ?? '',
      curso,
      materiais,
      anterior_id: sequencia[i - 1]?.id ?? null,
      proxima_id: sequencia[i + 1]?.id ?? null,
      progresso: prog[0] ?? { segundos: 0, concluida: false },
      // O progresso de quem tem vídeo vem do player (rotas/player.ts), medido no servidor.
      video: video[0] ?? null,
      avaliacao,
      total_comentarios: coment[0]?.n ?? 0,
    });
  });

  /**
   * Botão "marcar como concluída" (ou desmarcar). Aula COM vídeo só conclui assistindo
   * (o player mede no servidor); senão o botão viraria atalho para ganhar pontos.
   */
  r.put('/aulas/:id/concluida', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { aula, pode } = await acessoAula(banco, usuario, v.lerId(req.params.id), agora);
    if (!aula) throw naoEncontrado('Aula');
    if (!pode) throw new ErroHttp(403, 'Sem acesso a esta aula.');
    const { concluida } = z.object({ concluida: z.boolean() }).parse(req.body);
    const { rows: temVideo } = await banco.query('SELECT 1 FROM videos WHERE aula_id = $1', [aula.id]);
    if (concluida && temVideo[0] && usuario.papel === 'aluno') {
      throw new ErroHttp(409, 'Esta aula conclui sozinha quando você assiste ao vídeo.');
    }

    const { rows } = await banco.query<{ agora_concluiu: boolean }>(
      `INSERT INTO progresso (usuario_id, aula_id, concluida_em, atualizado_em)
       VALUES ($1, $2, CASE WHEN $3::boolean THEN $4::timestamptz END, $4)
       ON CONFLICT (usuario_id, aula_id) DO UPDATE
          SET concluida_em = CASE WHEN $3::boolean THEN coalesce(progresso.concluida_em, $4::timestamptz) END,
              atualizado_em = $4
       RETURNING concluida_em = $4 AS agora_concluiu`,
      [usuario.id, aula.id, concluida, agora],
    );
    const pontos = rows[0]?.agora_concluiu ? await registrarConclusao(banco, usuario.id, aula.id, agora) : 0;
    res.json({ concluida, pontos });
  });

  return r;
}

/** Linhas "planas" do SQL → [{ módulo, aulas: [...] }]. */
function montarModulos(linhas: LinhaAula[]) {
  const modulos: { id: number; titulo: string; liberar_apos_dias: number; perguntas: number; quiz_ok: boolean; aulas: object[] }[] = [];
  for (const l of linhas) {
    let m = modulos.at(-1);
    if (!m || m.id !== l.modulo_id) {
      m = { id: l.modulo_id, titulo: l.modulo_titulo, liberar_apos_dias: l.liberar_apos_dias, perguntas: l.perguntas, quiz_ok: l.quiz_ok, aulas: [] };
      modulos.push(m);
    }
    if (l.aula_id !== null) {
      m.aulas.push({
        id: l.aula_id,
        titulo: l.titulo,
        duracao_seg: l.duracao_seg,
        previa: l.previa,
        segundos: l.segundos,
        concluida: l.concluida,
      });
    }
  }
  return modulos;
}
