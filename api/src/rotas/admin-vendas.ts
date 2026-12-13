import { Router } from 'express';
import { z } from 'zod';
import type { Banco } from '../banco.js';
import type { Correio } from '../email.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { reembolsar, type Pedido } from '../pagamento/pedidos.js';
import type { Provedor } from '../pagamento/provedor.js';
import { exigirPapel } from '../seguranca/autenticar.js';
import * as v from '../validacao.js';

/**
 * Painel do criador, parte de negócio (só admin):
 *   GET   /admin/painel                 visão geral: alunos ativos, retenção por aula, dúvidas sem resposta, alertas
 *   GET   /admin/vendas?dias=30         receita, pedidos, por dia, por método, últimos pedidos
 *   POST  /admin/pedidos/:codigo/reembolso
 *   GET   /admin/cupons   POST /admin/cupons   PATCH /admin/cupons/:id
 *   GET   /admin/modulos/:id/quiz       PUT /admin/modulos/:id/quiz   (troca a lista inteira)
 */
export function rotasAdminVendas(banco: Banco, op: { agora: () => Date; provedor: Provedor; correio: Correio; urlPublica: string }) {
  const r = Router();
  r.use(exigirPapel('admin'));
  const dia = 86_400_000;

  // ---------------------------------------------------------------- visão geral
  r.get('/painel', async (req, res) => {
    const agora = op.agora();
    const semana = new Date(agora.getTime() - 7 * dia);
    const { rows: cursos } = await banco.query<{ id: number; titulo: string; slug: string }>(
      'SELECT id, titulo, slug FROM cursos ORDER BY id',
    );
    const cursoId = req.query.curso ? v.lerId(req.query.curso) : cursos[0]?.id;

    const [{ rows: numeros }, { rows: retencao }, { rows: duvidas }, { rows: alertas }] = await Promise.all([
      banco.query<{ ativos: number; ativos_7d: number; receita_30d: number; vendas_30d: number; moderacao: number }>(
        `SELECT
           (SELECT count(DISTINCT usuario_id)::int FROM matriculas WHERE revogada_em IS NULL AND (valida_ate IS NULL OR valida_ate > $1)) AS ativos,
           (SELECT count(DISTINCT usuario_id)::int FROM progresso WHERE atualizado_em > $2) AS ativos_7d,
           (SELECT coalesce(sum(total_centavos), 0)::int FROM pedidos WHERE status = 'aprovado' AND aprovado_em > $3) AS receita_30d,
           (SELECT count(*)::int FROM pedidos WHERE status = 'aprovado' AND aprovado_em > $3) AS vendas_30d,
           (SELECT count(DISTINCT coalesce('c' || comentario_id, 'p' || post_id))::int FROM denuncias WHERE resolvida_em IS NULL) AS moderacao`,
        [agora, semana, new Date(agora.getTime() - 30 * dia)],
      ),
      // Retenção: de quem tem acesso, quantos % concluíram cada aula (na ordem do curso).
      // Onde a curva despenca é a aula que precisa de atenção.
      banco.query<{ aula_id: number; titulo: string; modulo: string; concluiram: number; alunos: number }>(
        `WITH alunos AS (
           SELECT usuario_id FROM matriculas
            WHERE curso_id = $1 AND revogada_em IS NULL AND (valida_ate IS NULL OR valida_ate > $2)
         )
         SELECT a.id AS aula_id, a.titulo, m.titulo AS modulo,
                (SELECT count(*)::int FROM progresso p WHERE p.aula_id = a.id AND p.concluida_em IS NOT NULL
                   AND p.usuario_id IN (SELECT usuario_id FROM alunos)) AS concluiram,
                (SELECT count(*)::int FROM alunos) AS alunos
           FROM aulas a JOIN modulos m ON m.id = a.modulo_id
          WHERE m.curso_id = $1 ORDER BY m.ordem, m.id, a.ordem, a.id`,
        [cursoId ?? 0, agora],
      ),
      // Dúvidas sem resposta da equipe (últimos 30 dias): comentário raiz de aula sem resposta de admin/moderador.
      banco.query(
        `SELECT c.id, c.texto, c.criado_em, c.aula_id, a.titulo AS aula, u.nome
           FROM comentarios c JOIN aulas a ON a.id = c.aula_id JOIN usuarios u ON u.id = c.usuario_id
          WHERE c.pai_id IS NULL AND c.removido_em IS NULL AND c.criado_em > $1 AND u.papel = 'aluno'
            AND NOT EXISTS (SELECT 1 FROM comentarios r JOIN usuarios ur ON ur.id = r.usuario_id
                             WHERE r.pai_id = c.id AND r.removido_em IS NULL AND (ur.papel <> 'aluno' OR r.util_em IS NOT NULL))
          ORDER BY c.criado_em LIMIT 30`,
        [new Date(agora.getTime() - 30 * dia)],
      ),
      // Sinais de conta dividida: muitos IPs ou muitas trocas de aparelho no player em 30 dias.
      banco.query(
        `SELECT u.id, u.nome, u.email,
                (SELECT count(DISTINCT ip)::int FROM sessoes s WHERE s.usuario_id = u.id AND s.usada_em > $1) AS ips,
                (SELECT count(*)::int FROM reproducoes r WHERE r.usuario_id = u.id AND r.motivo = 'outro_aparelho' AND r.iniciada_em > $1) AS trocas
           FROM usuarios u
          WHERE u.papel = 'aluno' AND u.bloqueado_em IS NULL
            AND ((SELECT count(DISTINCT ip) FROM sessoes s WHERE s.usuario_id = u.id AND s.usada_em > $1) > 5
              OR (SELECT count(*) FROM reproducoes r WHERE r.usuario_id = u.id AND r.motivo = 'outro_aparelho' AND r.iniciada_em > $1) > 10)
          ORDER BY u.id LIMIT 20`,
        [new Date(agora.getTime() - 30 * dia)],
      ),
    ]);
    const { rows: contestados } = await banco.query(
      `SELECT p.codigo, p.nome, p.email, p.total_centavos, p.reembolsado_em FROM pedidos p WHERE p.status = 'contestado' ORDER BY p.reembolsado_em DESC LIMIT 10`,
    );
    res.json({ ...numeros[0], cursos, curso_id: cursoId ?? null, retencao, duvidas, alertas, contestados });
  });

  // ---------------------------------------------------------------- vendas
  r.get('/vendas', async (req, res) => {
    const dias = z.coerce.number().int().min(1).max(365).catch(30).parse(req.query.dias);
    const desde = new Date(op.agora().getTime() - dias * dia);
    const [{ rows: resumo }, { rows: porDia }, { rows: porMetodo }, { rows: pedidos }] = await Promise.all([
      banco.query<{ receita: number; aprovados: number; reembolsados: number; valor_reembolsado: number; pendentes: number; descontos: number }>(
        `SELECT coalesce(sum(total_centavos) FILTER (WHERE status = 'aprovado'), 0)::int AS receita,
                count(*) FILTER (WHERE status = 'aprovado')::int AS aprovados,
                count(*) FILTER (WHERE status IN ('reembolsado', 'contestado'))::int AS reembolsados,
                coalesce(sum(total_centavos) FILTER (WHERE status IN ('reembolsado', 'contestado')), 0)::int AS valor_reembolsado,
                count(*) FILTER (WHERE status = 'pendente')::int AS pendentes,
                coalesce(sum(desconto_centavos) FILTER (WHERE status = 'aprovado'), 0)::int AS descontos
           FROM pedidos WHERE criado_em > $1`,
        [desde],
      ),
      // Por dia no fuso de Brasília (UTC-3 fixo, sem horário de verão desde 2019).
      banco.query(
        `SELECT to_char(aprovado_em - interval '3 hours', 'YYYY-MM-DD') AS dia, count(*)::int AS vendas, sum(total_centavos)::int AS receita
           FROM pedidos WHERE status = 'aprovado' AND aprovado_em > $1 GROUP BY 1 ORDER BY 1`,
        [desde],
      ),
      banco.query(
        `SELECT coalesce(metodo, '?') AS metodo, count(*)::int AS vendas FROM pedidos
          WHERE status = 'aprovado' AND aprovado_em > $1 GROUP BY 1 ORDER BY 2 DESC`,
        [desde],
      ),
      banco.query(
        `SELECT p.codigo, p.nome, p.email, p.status, p.total_centavos, p.desconto_centavos, p.metodo, p.provedor, p.criado_em, p.aprovado_em,
                p.reembolsado_em, p.motivo_reembolso, c.titulo AS curso, cp.codigo AS cupom
           FROM pedidos p JOIN cursos c ON c.id = p.curso_id LEFT JOIN cupons cp ON cp.id = p.cupom_id
          WHERE p.criado_em > $1 ORDER BY p.criado_em DESC LIMIT 100`,
        [desde],
      ),
    ]);
    const r0 = resumo[0]!;
    res.json({
      dias,
      ...r0,
      ticket_medio: r0.aprovados ? Math.round(r0.receita / r0.aprovados) : 0,
      taxa_reembolso: r0.aprovados + r0.reembolsados ? r0.reembolsados / (r0.aprovados + r0.reembolsados) : 0,
      por_dia: porDia,
      por_metodo: porMetodo,
      pedidos,
    });
  });

  r.post('/pedidos/:codigo/reembolso', async (req, res) => {
    const { motivo } = z.object({ motivo: z.string().trim().max(500).default('') }).parse(req.body);
    const { rows } = await banco.query<Pedido>('SELECT * FROM pedidos WHERE codigo = $1', [req.params.codigo]);
    if (!rows[0]) throw naoEncontrado('Pedido');
    await reembolsar(banco, op.provedor, rows[0], motivo || 'Reembolso pelo criador', { agora: op.agora(), correio: op.correio, urlPublica: op.urlPublica });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- cupons
  const esquemaCupom = z.object({
    codigo: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,30}$/, 'Use de 3 a 30 letras, números, - ou _ (ex.: BLACKFRIDAY)'),
    tipo: z.enum(['percentual', 'valor']),
    valor: z.number().int().positive(),
    curso_id: v.id.nullable().default(null),
    valido_ate: z.iso.datetime({ offset: true }).nullable().default(null),
    max_usos: z.number().int().positive().nullable().default(null),
  });

  r.get('/cupons', async (_req, res) => {
    const { rows } = await banco.query(
      `SELECT cp.*, c.titulo AS curso FROM cupons cp LEFT JOIN cursos c ON c.id = cp.curso_id ORDER BY cp.ativo DESC, cp.id DESC`,
    );
    res.json(rows);
  });

  r.post('/cupons', async (req, res) => {
    const c = esquemaCupom.parse(req.body);
    if (c.tipo === 'percentual' && c.valor > 100) throw new ErroHttp(400, 'Desconto percentual vai de 1 a 100.');
    const { rows } = await banco.query(
      `INSERT INTO cupons (codigo, tipo, valor, curso_id, valido_ate, max_usos, criado_em) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [c.codigo, c.tipo, c.valor, c.curso_id, c.valido_ate, c.max_usos, op.agora()],
    );
    res.status(201).json(rows[0]);
  });

  r.patch('/cupons/:id', async (req, res) => {
    const { ativo } = z.object({ ativo: z.boolean() }).parse(req.body);
    const { rows } = await banco.query('UPDATE cupons SET ativo = $2 WHERE id = $1 RETURNING *', [v.lerId(req.params.id), ativo]);
    if (!rows[0]) throw naoEncontrado('Cupom');
    res.json(rows[0]);
  });

  // ---------------------------------------------------------------- quiz
  r.get('/modulos/:id/quiz', async (req, res) => {
    const { rows } = await banco.query(
      'SELECT enunciado, opcoes, correta, explicacao FROM perguntas WHERE modulo_id = $1 ORDER BY ordem, id',
      [v.lerId(req.params.id)],
    );
    res.json(rows);
  });

  r.put('/modulos/:id/quiz', async (req, res) => {
    const id = v.lerId(req.params.id);
    const { perguntas } = z
      .object({
        perguntas: z
          .array(
            z
              .object({
                enunciado: z.string().trim().min(3).max(500),
                opcoes: z.array(z.string().trim().min(1).max(200)).min(2).max(5),
                correta: z.number().int().min(0),
                explicacao: z.string().trim().max(1000).default(''),
              })
              .refine((p) => p.correta < p.opcoes.length, 'A resposta certa precisa ser uma das opções.'),
          )
          .max(30),
      })
      .parse(req.body);
    const { rows } = await banco.query('SELECT 1 FROM modulos WHERE id = $1', [id]);
    if (!rows[0]) throw naoEncontrado('Módulo');
    // Troca a lista inteira numa transação (ou fica a nova, ou fica a antiga).
    await banco.transacao(async (tx) => {
      await tx.query('DELETE FROM perguntas WHERE modulo_id = $1', [id]);
      for (const [i, p] of perguntas.entries()) {
        await tx.query('INSERT INTO perguntas (modulo_id, enunciado, opcoes, correta, explicacao, ordem) VALUES ($1, $2, $3, $4, $5, $6)', [
          id, p.enunciado, p.opcoes, p.correta, p.explicacao, i + 1,
        ]);
      }
    });
    res.json({ ok: true, perguntas: perguntas.length });
  });

  return r;
}
