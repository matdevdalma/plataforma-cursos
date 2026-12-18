import { Router } from 'express';
import { z } from 'zod';
import type { Banco } from '../banco.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { exigirPapel, usuarioDe } from '../seguranca/autenticar.js';
import { revogarTodas } from '../seguranca/sessao.js';
import * as v from '../validacao.js';

/**
 * Painel do criador (papel admin). Tudo aqui passa por exigirPapel('admin'), que está no topo do Router.
 * Sem isso bastaria um aluno descobrir a URL para editar o curso.
 */
export function rotasAdmin(banco: Banco, op: { agora: () => Date }) {
  const r = Router();
  r.use(exigirPapel('admin'));

  /**
   * Monta "SET a = $2, b = $3" só com os campos enviados (PATCH parcial). Nomes vêm do zod, nunca do cliente.
   * "enviados" = o corpo do pedido: o zod 4 preenche os valores padrão mesmo no .partial(), e sem esse
   * filtro um PATCH só com o título despublicaria o curso (publicado volta ao padrão false).
   */
  async function atualizar(tabela: string, id: number, campos: Record<string, unknown>, enviados?: unknown) {
    const veio = (k: string) => enviados === undefined || (typeof enviados === 'object' && enviados !== null && k in enviados);
    const chaves = Object.keys(campos).filter((k) => campos[k] !== undefined && veio(k));
    if (chaves.length === 0) throw new ErroHttp(400, 'Nada para alterar.');
    const set = chaves.map((k, i) => `${k} = $${i + 2}`).join(', ');
    const { rows } = await banco.query(`UPDATE ${tabela} SET ${set} WHERE id = $1 RETURNING *`, [
      id,
      ...chaves.map((k) => campos[k]),
    ]);
    if (!rows[0]) throw naoEncontrado();
    return rows[0];
  }

  // ================================================================ config
  const esquemaConfig = z.object({
    nome: z.string().trim().min(2).max(60),
    slogan: z.string().trim().max(140),
    criador: z.string().trim().max(60),
    instagram: z.string().trim().max(40),
    cor_primaria: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor no formato #RRGGBB'),
    cadastro_aberto: z.boolean(),
    garantia_dias: z.number().int().min(7, 'A garantia mínima por lei é de 7 dias').max(60),
  });
  r.patch('/config', async (req, res) => {
    res.json(await atualizar('config', 1, esquemaConfig.partial().parse(req.body), req.body));
  });

  // ================================================================ cursos
  const esquemaCurso = z.object({
    slug: v.slug,
    titulo: z.string().trim().min(3).max(120),
    subtitulo: z.string().trim().max(200).default(''),
    descricao: z.string().trim().max(5000).default(''),
    capa_url: v.url.nullable().default(null),
    preco_centavos: z.number().int().min(0).max(100_000_00).default(0),
    publicado: z.boolean().default(false),
    acesso_dias: z.number().int().min(1).max(3650).nullable().default(null),
  });

  r.get('/cursos', async (_req, res) => {
    const { rows } = await banco.query(
      `SELECT c.*,
              (SELECT count(*)::int FROM modulos m WHERE m.curso_id = c.id) AS total_modulos,
              (SELECT count(*)::int FROM aulas a JOIN modulos m ON m.id = a.modulo_id WHERE m.curso_id = c.id) AS total_aulas,
              (SELECT count(*)::int FROM matriculas mt WHERE mt.curso_id = c.id AND mt.revogada_em IS NULL) AS alunos
         FROM cursos c ORDER BY c.id`,
    );
    res.json(rows);
  });

  r.post('/cursos', async (req, res) => {
    const c = esquemaCurso.parse(req.body);
    const { rows } = await banco.query(
      `INSERT INTO cursos (slug, titulo, subtitulo, descricao, capa_url, preco_centavos, publicado)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [c.slug, c.titulo, c.subtitulo, c.descricao, c.capa_url, c.preco_centavos, c.publicado],
    );
    res.status(201).json(rows[0]);
  });

  r.patch('/cursos/:id', async (req, res) => {
    const campos = esquemaCurso.partial().parse(req.body);
    res.json(await atualizar('cursos', v.lerId(req.params.id), campos, req.body));
  });

  r.delete('/cursos/:id', async (req, res) => {
    const id = v.lerId(req.params.id);
    // Com aluno matriculado, apagar levaria junto o acesso de quem pagou: melhor despublicar.
    const { rows } = await banco.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM matriculas WHERE curso_id = $1 AND revogada_em IS NULL',
      [id],
    );
    if ((rows[0]?.n ?? 0) > 0) throw new ErroHttp(409, 'Este curso tem alunos. Despublique em vez de apagar.');
    await banco.query('DELETE FROM cursos WHERE id = $1', [id]);
    res.status(204).end();
  });

  /** Curso completo para o editor: módulos → aulas → materiais. */
  r.get('/cursos/:id', async (req, res) => {
    const id = v.lerId(req.params.id);
    const { rows: cursos } = await banco.query('SELECT * FROM cursos WHERE id = $1', [id]);
    if (!cursos[0]) throw naoEncontrado('Curso');
    const { rows: modulos } = await banco.query<{ id: number }>(
      `SELECT id, titulo, ordem, liberar_apos_dias,
              (SELECT count(*)::int FROM perguntas q WHERE q.modulo_id = modulos.id) AS perguntas
         FROM modulos WHERE curso_id = $1 ORDER BY ordem, id`,
      [id],
    );
    const { rows: aulas } = await banco.query<{ id: number; modulo_id: number }>(
      `SELECT a.*, CASE WHEN v.aula_id IS NULL THEN NULL
                        ELSE json_build_object('qualidades', v.qualidades, 'publicado_em', v.publicado_em) END AS video
         FROM aulas a JOIN modulos m ON m.id = a.modulo_id LEFT JOIN videos v ON v.aula_id = a.id
        WHERE m.curso_id = $1 ORDER BY a.ordem, a.id`,
      [id],
    );
    const { rows: materiais } = await banco.query<{ aula_id: number }>(
      `SELECT mt.* FROM materiais mt JOIN aulas a ON a.id = mt.aula_id JOIN modulos m ON m.id = a.modulo_id
        WHERE m.curso_id = $1 ORDER BY mt.id`,
      [id],
    );
    res.json({
      ...cursos[0],
      modulos: modulos.map((m) => ({
        ...m,
        aulas: aulas
          .filter((a) => a.modulo_id === m.id)
          .map((a) => ({ ...a, materiais: materiais.filter((mt) => mt.aula_id === a.id) })),
      })),
    });
  });

  /**
   * Reordenar (arrastar e soltar): o site manda a árvore inteira na ordem nova.
   * Dá para mover aula de um módulo para outro. Tudo numa transação: ou muda tudo, ou nada.
   */
  r.put('/cursos/:id/ordem', async (req, res) => {
    const cursoId = v.lerId(req.params.id);
    const { modulos } = z
      .object({ modulos: z.array(z.object({ id: v.id, aulas: z.array(v.id).max(500) })).max(100) })
      .parse(req.body);

    await banco.transacao(async (tx) => {
      const { rows: mods } = await tx.query<{ id: number }>('SELECT id FROM modulos WHERE curso_id = $1', [cursoId]);
      const { rows: auls } = await tx.query<{ id: number }>(
        'SELECT a.id FROM aulas a JOIN modulos m ON m.id = a.modulo_id WHERE m.curso_id = $1',
        [cursoId],
      );
      // A lista enviada tem que ser EXATAMENTE os módulos e aulas deste curso: nem faltar
      // (sumiria da ordem), nem sobrar (seria puxar aula de outro curso para cá).
      const mesmo = (a: number[], b: number[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
      if (!mesmo(modulos.map((m) => m.id), mods.map((m) => m.id)) || !mesmo(modulos.flatMap((m) => m.aulas), auls.map((a) => a.id))) {
        throw new ErroHttp(400, 'A ordem enviada não bate com o curso. Recarregue a página.');
      }
      for (const [i, m] of modulos.entries()) {
        await tx.query('UPDATE modulos SET ordem = $2 WHERE id = $1', [m.id, i + 1]);
        for (const [j, aulaId] of m.aulas.entries()) {
          await tx.query('UPDATE aulas SET modulo_id = $2, ordem = $3 WHERE id = $1', [aulaId, m.id, j + 1]);
        }
      }
    });
    res.json({ ok: true });
  });

  // =============================================================== módulos
  const esquemaModulo = z.object({
    titulo: z.string().trim().min(2).max(120),
    liberar_apos_dias: z.number().int().min(0).max(3650).default(0),
  });

  r.post('/cursos/:id/modulos', async (req, res) => {
    const cursoId = v.lerId(req.params.id);
    const { titulo } = esquemaModulo.parse(req.body);
    const { rows } = await banco.query(
      `INSERT INTO modulos (curso_id, titulo, ordem)
       VALUES ($1, $2, (SELECT coalesce(max(ordem), 0) + 1 FROM modulos WHERE curso_id = $1)) RETURNING *`,
      [cursoId, titulo],
    );
    res.status(201).json(rows[0]);
  });

  r.patch('/modulos/:id', async (req, res) => {
    res.json(await atualizar('modulos', v.lerId(req.params.id), esquemaModulo.partial().parse(req.body), req.body));
  });

  r.delete('/modulos/:id', async (req, res) => {
    await banco.query('DELETE FROM modulos WHERE id = $1', [v.lerId(req.params.id)]);
    res.status(204).end();
  });

  // ================================================================= aulas
  const esquemaAula = z.object({
    titulo: z.string().trim().min(2).max(160),
    descricao: z.string().trim().max(5000).default(''),
    duracao_seg: z.number().int().min(0).max(12 * 3600).default(0),
    previa: z.boolean().default(false),
  });

  r.post('/modulos/:id/aulas', async (req, res) => {
    const moduloId = v.lerId(req.params.id);
    const a = esquemaAula.parse(req.body);
    const { rows } = await banco.query(
      `INSERT INTO aulas (modulo_id, titulo, descricao, duracao_seg, previa, ordem)
       VALUES ($1, $2, $3, $4, $5, (SELECT coalesce(max(ordem), 0) + 1 FROM aulas WHERE modulo_id = $1)) RETURNING *`,
      [moduloId, a.titulo, a.descricao, a.duracao_seg, a.previa],
    );
    res.status(201).json(rows[0]);
  });

  r.patch('/aulas/:id', async (req, res) => {
    res.json(await atualizar('aulas', v.lerId(req.params.id), esquemaAula.partial().parse(req.body), req.body));
  });

  r.delete('/aulas/:id', async (req, res) => {
    await banco.query('DELETE FROM aulas WHERE id = $1', [v.lerId(req.params.id)]);
    res.status(204).end();
  });

  r.post('/aulas/:id/materiais', async (req, res) => {
    const aulaId = v.lerId(req.params.id);
    const m = z.object({ titulo: z.string().trim().min(2).max(120), url: v.url }).parse(req.body);
    const { rows } = await banco.query('INSERT INTO materiais (aula_id, titulo, url) VALUES ($1, $2, $3) RETURNING *', [
      aulaId,
      m.titulo,
      m.url,
    ]);
    res.status(201).json(rows[0]);
  });

  r.delete('/materiais/:id', async (req, res) => {
    await banco.query('DELETE FROM materiais WHERE id = $1', [v.lerId(req.params.id)]);
    res.status(204).end();
  });

  // ================================================================ alunos
  r.get('/alunos', async (req, res) => {
    const busca = z.string().trim().max(80).default('').parse(req.query.busca);
    // ILIKE com % no valor (não no SQL): continua sendo parâmetro, sem risco de injection.
    const { rows } = await banco.query(
      `SELECT u.id, u.nome, u.email, u.papel, u.criado_em, u.bloqueado_em,
              (SELECT max(s.usada_em) FROM sessoes s WHERE s.usuario_id = u.id) AS ultimo_acesso,
              (SELECT count(DISTINCT s.ip)::int FROM sessoes s WHERE s.usuario_id = u.id AND s.criada_em > $2) AS ips_30d,
              -- Muitas reproduções derrubadas por "outro aparelho" = conta sendo dividida.
              (SELECT count(*)::int FROM reproducoes r WHERE r.usuario_id = u.id AND r.motivo = 'outro_aparelho'
                  AND r.encerrada_em > $2) AS trocas_aparelho_30d,
              coalesce((SELECT json_agg(json_build_object(
                         'id', mt.id, 'curso_id', mt.curso_id, 'curso', c.titulo, 'origem', mt.origem,
                         'valida_ate', mt.valida_ate, 'revogada_em', mt.revogada_em) ORDER BY mt.id)
                         FROM matriculas mt JOIN cursos c ON c.id = mt.curso_id WHERE mt.usuario_id = u.id), '[]') AS matriculas
         FROM usuarios u
        WHERE $1 = '' OR u.nome ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%'
        ORDER BY u.criado_em DESC
        LIMIT 200`,
      [busca, new Date(op.agora().getTime() - 30 * 86400_000)],
    );
    res.json(rows);
  });

  /** Liberar acesso na mão (ex.: recebeu Pix direto, ou cortesia para um parceiro). */
  r.post('/matriculas', async (req, res) => {
    const d = z
      .object({
        email: v.email,
        curso_id: v.id,
        origem: z.enum(['manual', 'cortesia']).default('manual'),
        valida_ate: z.iso.datetime({ offset: true }).nullable().default(null),
      })
      .parse(req.body);
    const { rows: us } = await banco.query<{ id: number }>('SELECT id FROM usuarios WHERE email = $1', [d.email]);
    if (!us[0]) throw new ErroHttp(404, 'Nenhuma conta com esse e-mail. Peça para a pessoa se cadastrar primeiro.');
    // Se já existia (mesmo revogada), reativa.
    const { rows } = await banco.query(
      `INSERT INTO matriculas (usuario_id, curso_id, origem, criada_em, valida_ate)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (usuario_id, curso_id) DO UPDATE
          SET revogada_em = NULL, valida_ate = EXCLUDED.valida_ate, origem = EXCLUDED.origem
       RETURNING *`,
      [us[0].id, d.curso_id, d.origem, op.agora(), d.valida_ate],
    );
    res.status(201).json(rows[0]);
  });

  r.delete('/matriculas/:id', async (req, res) => {
    await banco.query('UPDATE matriculas SET revogada_em = $2 WHERE id = $1 AND revogada_em IS NULL', [
      v.lerId(req.params.id),
      op.agora(),
    ]);
    res.json({ ok: true });
  });

  /** Mudar papel ou suspender conta. Suspender derruba todos os aparelhos na hora. */
  r.patch('/usuarios/:id', async (req, res) => {
    const eu = usuarioDe(res);
    const id = v.lerId(req.params.id);
    const d = z.object({ papel: z.enum(['aluno', 'moderador', 'admin']).optional(), bloqueado: z.boolean().optional() }).parse(req.body);
    if (id === eu.id) throw new ErroHttp(400, 'Você não pode mudar a sua própria conta por aqui.');
    const agora = op.agora();
    const campos: Record<string, unknown> = { papel: d.papel };
    if (d.bloqueado !== undefined) campos.bloqueado_em = d.bloqueado ? agora : null;
    const u = await atualizar('usuarios', id, campos);
    if (d.bloqueado) await revogarTodas(banco, id, agora);
    const { senha_hash: _, ...semSenha } = u as { senha_hash: string };
    res.json(semSenha);
  });

  return r;
}
