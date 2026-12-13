import { Router } from 'express';
import { z } from 'zod';
import { liberaEm, temMatricula } from '../acesso.js';
import type { Banco } from '../banco.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { darPontos } from '../pontos.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import type { UsuarioLogado } from '../seguranca/sessao.js';
import * as v from '../validacao.js';

/** Aprovado com 70% de acertos. */
export const MINIMO_QUIZ = 0.7;

interface Pergunta {
  id: number;
  enunciado: string;
  opcoes: string[];
  correta: number;
  explicacao: string;
}

/**
 * Quiz do fim do módulo.
 *   GET  /modulos/:id/quiz     perguntas SEM o gabarito
 *   POST /modulos/:id/quiz     { respostas: [índice, ...] } → acertos, correção e pontos (uma vez)
 * O gabarito só sai DEPOIS de responder, e a conta é feita no servidor.
 */
export function rotasQuiz(banco: Banco, op: { agora: () => Date }) {
  const r = Router();

  async function moduloLiberado(id: number, usuario: UsuarioLogado) {
    const agora = op.agora();
    const { rows } = await banco.query<{ id: number; titulo: string; curso_id: number; slug: string; liberar_apos_dias: number; publicado: boolean }>(
      `SELECT m.id, m.titulo, m.curso_id, c.slug, m.liberar_apos_dias, c.publicado
         FROM modulos m JOIN cursos c ON c.id = m.curso_id WHERE m.id = $1`,
      [id],
    );
    const m = rows[0];
    if (!m || (!m.publicado && usuario.papel === 'aluno')) throw naoEncontrado('Módulo');
    if (!(await temMatricula(banco, usuario, m.curso_id, agora))) throw new ErroHttp(403, 'O quiz é para alunos do curso.');
    const libera = await liberaEm(banco, usuario, m.curso_id, m.liberar_apos_dias);
    if (libera && libera > agora) throw new ErroHttp(403, 'Este módulo ainda não foi liberado.');
    const { rows: perguntas } = await banco.query<Pergunta>(
      'SELECT id, enunciado, opcoes, correta, explicacao FROM perguntas WHERE modulo_id = $1 ORDER BY ordem, id',
      [m.id],
    );
    if (!perguntas.length) throw naoEncontrado('Quiz');
    return { m, perguntas };
  }

  r.get('/modulos/:id/quiz', async (req, res) => {
    const usuario = usuarioDe(res);
    const { m, perguntas } = await moduloLiberado(v.lerId(req.params.id), usuario);
    const { rows } = await banco.query<{ acertos: number; total: number }>(
      'SELECT acertos, total FROM quiz_tentativas WHERE usuario_id = $1 AND modulo_id = $2 ORDER BY acertos::float / total DESC, em LIMIT 1',
      [usuario.id, m.id],
    );
    res.json({
      modulo: { id: m.id, titulo: m.titulo, curso_slug: m.slug },
      perguntas: perguntas.map(({ id, enunciado, opcoes }) => ({ id, enunciado, opcoes })),
      melhor: rows[0] ?? null,
      minimo: MINIMO_QUIZ,
    });
  });

  r.post('/modulos/:id/quiz', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { m, perguntas } = await moduloLiberado(v.lerId(req.params.id), usuario);
    const { respostas } = z.object({ respostas: z.array(z.number().int().min(0).max(4)).max(50) }).parse(req.body);
    if (respostas.length !== perguntas.length) throw new ErroHttp(400, 'Responda todas as perguntas.');

    // Chutar até acertar: no máximo uma tentativa a cada 20 segundos.
    const { rows: ultima } = await banco.query<{ em: Date }>(
      'SELECT em FROM quiz_tentativas WHERE usuario_id = $1 AND modulo_id = $2 ORDER BY em DESC LIMIT 1',
      [usuario.id, m.id],
    );
    if (ultima[0] && agora.getTime() - new Date(ultima[0].em).getTime() < 20_000) {
      throw new ErroHttp(429, 'Respire e revise as respostas: tente de novo em alguns segundos.');
    }

    const correcao = perguntas.map((p, i) => ({ id: p.id, correta: p.correta, acertou: respostas[i] === p.correta, explicacao: p.explicacao }));
    const acertos = correcao.filter((c) => c.acertou).length;
    const aprovado = acertos / perguntas.length >= MINIMO_QUIZ;
    const pontos = await banco.transacao(async (tx) => {
      await tx.query('INSERT INTO quiz_tentativas (usuario_id, modulo_id, acertos, total, em) VALUES ($1, $2, $3, $4, $5)', [
        usuario.id, m.id, acertos, perguntas.length, agora,
      ]);
      return aprovado ? darPontos(tx, usuario.id, 'quiz', String(m.id), agora) : 0;
    });
    res.json({ acertos, total: perguntas.length, aprovado, pontos, correcao });
  });

  return r;
}
