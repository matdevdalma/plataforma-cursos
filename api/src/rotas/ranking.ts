import { Router } from 'express';
import { z } from 'zod';
import type { Banco } from '../banco.js';
import { naoEncontrado } from '../erros.js';
import { inicioDoPeriodo, nivelDe, resumoDe, type Periodo } from '../pontos.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import { nomeCurto } from '../social.js';
import * as v from '../validacao.js';

const TOP = 50;

/**
 * Ranking e perfil.
 *
 *   GET /ranking?periodo=semana|mes|geral    top 50 + a minha posição
 *   GET /perfil                              o meu (com histórico de pontos)
 *   GET /perfil/:id                          de outro aluno (nível e conquistas)
 *
 * Só alunos entram no ranking (a equipe não disputa) e contas bloqueadas saem.
 */
export function rotasRanking(banco: Banco, op: { agora: () => Date }) {
  const r = Router();

  /** Posição de todo mundo no período. Empate: quem chegou primeiro aos pontos fica na frente. */
  const SQL_POSICOES = `
    WITH soma AS (
      SELECT pe.usuario_id, sum(pe.pontos)::int AS pontos, max(pe.em) AS ultimo
        FROM pontos_eventos pe JOIN usuarios u ON u.id = pe.usuario_id
       WHERE pe.em >= $1 AND u.papel = 'aluno' AND u.bloqueado_em IS NULL
       GROUP BY pe.usuario_id
      HAVING sum(pe.pontos) > 0
    )
    SELECT s.usuario_id, u.nome, s.pontos,
           (SELECT coalesce(sum(t.pontos), 0)::int FROM pontos_eventos t WHERE t.usuario_id = s.usuario_id) AS total,
           row_number() OVER (ORDER BY s.pontos DESC, s.ultimo, s.usuario_id)::int AS posicao
      FROM soma s JOIN usuarios u ON u.id = s.usuario_id`;

  r.get('/ranking', async (req, res) => {
    const usuario = usuarioDe(res);
    const periodo: Periodo = z.enum(['semana', 'mes', 'geral']).catch('semana').parse(req.query.periodo);
    const desde = inicioDoPeriodo(periodo, op.agora());
    const { rows } = await banco.query<{ usuario_id: number; nome: string; pontos: number; total: number; posicao: number }>(
      `SELECT * FROM (${SQL_POSICOES}) x WHERE x.posicao <= ${TOP} OR x.usuario_id = $2 ORDER BY x.posicao`,
      [desde, usuario.id],
    );
    const linha = (l: (typeof rows)[number]) => ({
      posicao: l.posicao,
      id: l.usuario_id,
      nome: nomeCurto(l.nome),
      pontos: l.pontos,
      nivel: nivelDe(l.total).nome,
      eu: l.usuario_id === usuario.id,
    });
    const eu = rows.find((l) => l.usuario_id === usuario.id);
    res.json({
      periodo,
      desde,
      lista: rows.filter((l) => l.posicao <= TOP).map(linha),
      eu: eu ? linha(eu) : null,
    });
  });

  async function perfil(id: number, proprio: boolean) {
    const { rows } = await banco.query<{ id: number; nome: string; papel: string; criado_em: Date }>(
      'SELECT id, nome, papel, criado_em FROM usuarios WHERE id = $1 AND bloqueado_em IS NULL',
      [id],
    );
    const u = rows[0];
    if (!u) throw naoEncontrado('Perfil');
    const { nivel, conquistas } = await resumoDe(banco, u.id);
    const { rows: pos } = await banco.query<{ posicao: number }>(
      `SELECT posicao FROM (${SQL_POSICOES}) x WHERE x.usuario_id = $2`,
      [new Date(0), u.id],
    );
    const historico = proprio
      ? (
          await banco.query('SELECT tipo, pontos, em FROM pontos_eventos WHERE usuario_id = $1 ORDER BY em DESC, id DESC LIMIT 30', [u.id])
        ).rows
      : undefined;
    return {
      id: u.id,
      nome: proprio ? u.nome : nomeCurto(u.nome),
      equipe: u.papel !== 'aluno',
      desde: u.criado_em,
      nivel,
      conquistas,
      posicao_geral: pos[0]?.posicao ?? null,
      historico,
    };
  }

  r.get('/perfil', async (_req, res) => {
    const usuario = usuarioDe(res);
    res.json(await perfil(usuario.id, true));
  });

  r.get('/perfil/:id', async (req, res) => {
    const usuario = usuarioDe(res);
    const id = v.lerId(req.params.id);
    res.json(await perfil(id, id === usuario.id));
  });

  return r;
}
