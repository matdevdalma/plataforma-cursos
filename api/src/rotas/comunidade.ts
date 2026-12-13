import { randomBytes } from 'node:crypto';
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Banco } from '../banco.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { darPontos, tirarPontos } from '../pontos.js';
import { exigirPapel, usuarioDe } from '../seguranca/autenticar.js';
import type { UsuarioLogado } from '../seguranca/sessao.js';
import { autor, ehEquipe, conferirRitmo, exigirComunidade, limparJpeg, OCULTAR_COM_DENUNCIAS, SQL_AUTOR } from '../social.js';
import * as v from '../validacao.js';
import type { Armazenamento } from '../video/armazenamento.js';
import { comentar, corpoDenuncia, listarComentarios, removerComentario } from './comentarios.js';

const CATEGORIAS = ['duvidas', 'resultados', 'conversa', 'avisos'] as const;
const POR_PAGINA = 20;
/** Fotos saem com link temporário, como os vídeos: só quem está logado na comunidade vê. */
const VALIDADE_FOTO_SEG = 60 * 60;
const FOTO_MAX = 3 * 1024 * 1024;

interface LinhaPost {
  id: number;
  categoria: string;
  texto: string;
  foto: string | null;
  fixado: boolean;
  criado_em: Date;
  autor_id: number;
  autor_nome: string;
  autor_papel: string;
  autor_pontos: number;
  curtidas: number;
  curti: boolean;
  denunciei: boolean;
  respostas: number;
  denuncias_abertas: number;
}

/**
 * Comunidade (feed) e moderação.
 *
 *   GET    /comunidade/posts?categoria=&antes=     feed (fixados no topo da 1ª página)
 *   GET    /comunidade/posts/:id                   post + comentários
 *   POST   /comunidade/fotos                       envia a foto (JPEG) → { foto }
 *   POST   /comunidade/posts                       { categoria, texto, foto? }
 *   PUT    /comunidade/posts/:id/curtida           { curtir }
 *   PUT    /comunidade/posts/:id/fixado            { fixado }  equipe
 *   POST   /comunidade/posts/:id/denuncia          { motivo }
 *   POST   /comunidade/posts/:id/comentarios       { texto, pai_id? }
 *   DELETE /comunidade/posts/:id                   autor ou equipe
 *
 *   GET    /moderacao/denuncias                    equipe: o que está esperando decisão
 *   POST   /moderacao/decisao                      equipe: remover ou manter
 *   PUT    /moderacao/depoimentos                  equipe: ocultar/mostrar depoimento de curso
 */
export function rotasComunidade(banco: Banco, op: { agora: () => Date; armazenamento: Armazenamento }) {
  const r = Router();

  const SQL_POST = `
    SELECT p.id, p.categoria, p.texto, p.foto, p.fixado_em IS NOT NULL AS fixado, p.criado_em, ${SQL_AUTOR},
           (SELECT count(*)::int FROM curtidas_post k WHERE k.post_id = p.id) AS curtidas,
           EXISTS (SELECT 1 FROM curtidas_post k WHERE k.post_id = p.id AND k.usuario_id = $1) AS curti,
           EXISTS (SELECT 1 FROM denuncias d WHERE d.post_id = p.id AND d.usuario_id = $1) AS denunciei,
           (SELECT count(*)::int FROM comentarios c WHERE c.post_id = p.id AND c.removido_em IS NULL) AS respostas,
           (SELECT count(*)::int FROM denuncias d WHERE d.post_id = p.id AND d.resolvida_em IS NULL) AS denuncias_abertas
      FROM posts p JOIN usuarios u ON u.id = p.usuario_id
     WHERE p.removido_em IS NULL`;

  function formatarPost(l: LinhaPost, quem: UsuarioLogado) {
    return {
      id: l.id,
      categoria: l.categoria,
      texto: l.texto,
      foto_url: l.foto ? op.armazenamento.urlTemporaria(l.foto, VALIDADE_FOTO_SEG, op.agora()) : null,
      fixado: l.fixado,
      criado_em: l.criado_em,
      autor: autor(l),
      curtidas: l.curtidas,
      curti: l.curti,
      denunciei: l.denunciei,
      respostas: l.respostas,
      meu: l.autor_id === quem.id,
      ...(ehEquipe(quem) ? { denuncias: l.denuncias_abertas } : {}),
    };
  }
  /** Com 3+ denúncias abertas o post some, menos para o autor e a equipe. */
  const SQL_VISIVEL = `AND ($2::boolean OR p.usuario_id = $1
        OR (SELECT count(*) FROM denuncias d WHERE d.post_id = p.id AND d.resolvida_em IS NULL) < ${OCULTAR_COM_DENUNCIAS})`;

  async function postVisivel(id: number, quem: UsuarioLogado) {
    await exigirComunidade(banco, quem, op.agora());
    const { rows } = await banco.query<LinhaPost & { usuario_id: number }>(
      `${SQL_POST} ${SQL_VISIVEL} AND p.id = $3`,
      [quem.id, ehEquipe(quem), id],
    );
    if (!rows[0]) throw naoEncontrado('Post');
    return rows[0];
  }

  r.get('/comunidade/posts', async (req, res) => {
    const usuario = usuarioDe(res);
    await exigirComunidade(banco, usuario, op.agora());
    const q = z
      .object({ categoria: z.enum(CATEGORIAS).optional(), antes: v.id.optional() })
      .parse({ categoria: req.query.categoria || undefined, antes: req.query.antes || undefined });
    const valores: unknown[] = [usuario.id, ehEquipe(usuario)];
    let filtro = '';
    if (q.categoria) {
      valores.push(q.categoria);
      filtro += ` AND p.categoria = $${valores.length}`;
    }
    if (q.antes) {
      valores.push(q.antes);
      filtro += ` AND p.id < $${valores.length}`;
    }
    // Na primeira página, os fixados vêm antes. Nas seguintes, só ordem de chegada (sem repetir fixados).
    const ordem = q.antes ? 'p.id DESC' : '(p.fixado_em IS NOT NULL) DESC, p.fixado_em DESC, p.id DESC';
    const { rows } = await banco.query<LinhaPost>(
      `${SQL_POST} ${SQL_VISIVEL} ${filtro} ${q.antes ? 'AND p.fixado_em IS NULL' : ''} ORDER BY ${ordem} LIMIT ${POR_PAGINA + 1}`,
      valores,
    );
    const posts = rows.slice(0, POR_PAGINA).map((l) => formatarPost(l, usuario));
    const ultimoComum = [...posts].reverse().find((p) => !p.fixado);
    res.json({ posts, mais: rows.length > POR_PAGINA ? (ultimoComum?.id ?? null) : null });
  });

  r.get('/comunidade/posts/:id', async (req, res) => {
    const usuario = usuarioDe(res);
    const post = await postVisivel(v.lerId(req.params.id), usuario);
    res.json({ ...formatarPost(post, usuario), comentarios: await listarComentarios(banco, { post_id: post.id }, usuario) });
  });

  // Fotos: no máximo 20 por hora por pessoa.
  const limiteFotos = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 20,
    keyGenerator: (_req, res) => String(res.locals.usuario?.id ?? 0),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { erro: 'Muitas fotos enviadas. Tente de novo mais tarde.' },
  });
  r.post(
    '/comunidade/fotos',
    (_req, res, next) => {
      usuarioDe(res);
      next();
    },
    limiteFotos,
    express.raw({ type: 'image/jpeg', limit: FOTO_MAX }),
    async (req, res) => {
      const usuario = usuarioDe(res);
      await exigirComunidade(banco, usuario, op.agora());
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new ErroHttp(400, 'Envie a foto em JPEG.');
      const limpa = limparJpeg(req.body);
      // O nome leva o id do dono: um aluno não consegue publicar a foto que outro enviou.
      const foto = `fotos/u${usuario.id}-${randomBytes(16).toString('hex')}.jpg`;
      await op.armazenamento.gravar(foto, limpa, 'image/jpeg');
      res.status(201).json({ foto, url: op.armazenamento.urlTemporaria(foto, VALIDADE_FOTO_SEG, op.agora()) });
    },
  );

  r.post('/comunidade/posts', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    await exigirComunidade(banco, usuario, agora);
    const corpo = z
      .object({
        categoria: z.enum(CATEGORIAS),
        texto: z.string().trim().min(1, 'Escreva alguma coisa').max(3000),
        foto: z.string().regex(new RegExp(`^fotos/u${usuario.id}-[0-9a-f]{32}\\.jpg$`), 'Foto inválida').nullish(),
      })
      .parse(req.body);
    if (corpo.categoria === 'avisos' && !ehEquipe(usuario)) throw new ErroHttp(403, 'Só a equipe publica avisos.');
    await conferirRitmo(banco, usuario.id, agora);
    const resultado = await banco.transacao(async (tx) => {
      const { rows } = await tx.query<{ id: number }>(
        `INSERT INTO posts (usuario_id, categoria, texto, foto, criado_em) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [usuario.id, corpo.categoria, corpo.texto, corpo.foto ?? null, agora],
      );
      const id = rows[0]!.id;
      // Foto do resultado vale mais: é o que dá vida à comunidade (e vende o curso).
      const pontos =
        corpo.categoria === 'resultados' && corpo.foto
          ? await darPontos(tx, usuario.id, 'resultado', `p:${id}`, agora)
          : await darPontos(tx, usuario.id, 'comentario', `p:${id}`, agora);
      return { id, pontos };
    });
    res.status(201).json(resultado);
  });

  r.put('/comunidade/posts/:id/curtida', async (req, res) => {
    const usuario = usuarioDe(res);
    const post = await postVisivel(v.lerId(req.params.id), usuario);
    const { curtir } = z.object({ curtir: z.boolean() }).parse(req.body);
    if (curtir) await banco.query('INSERT INTO curtidas_post (post_id, usuario_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [post.id, usuario.id]);
    else await banco.query('DELETE FROM curtidas_post WHERE post_id = $1 AND usuario_id = $2', [post.id, usuario.id]);
    const { rows } = await banco.query<{ n: number }>('SELECT count(*)::int AS n FROM curtidas_post WHERE post_id = $1', [post.id]);
    res.json({ curti: curtir, curtidas: rows[0]!.n });
  });

  r.put('/comunidade/posts/:id/fixado', exigirPapel('admin', 'moderador'), async (req, res) => {
    const usuario = usuarioDe(res);
    const post = await postVisivel(v.lerId(req.params.id), usuario);
    const { fixado } = z.object({ fixado: z.boolean() }).parse(req.body);
    await banco.query('UPDATE posts SET fixado_em = CASE WHEN $2::boolean THEN $3::timestamptz END WHERE id = $1', [post.id, fixado, op.agora()]);
    res.json({ fixado });
  });

  r.post('/comunidade/posts/:id/denuncia', async (req, res) => {
    const usuario = usuarioDe(res);
    const post = await postVisivel(v.lerId(req.params.id), usuario);
    if (post.autor_id === usuario.id) throw new ErroHttp(400, 'Você não pode denunciar o próprio post.');
    const { motivo } = corpoDenuncia.parse(req.body);
    await banco.query(
      `INSERT INTO denuncias (usuario_id, post_id, motivo, criada_em) VALUES ($1, $2, $3, $4)
       ON CONFLICT (usuario_id, post_id) DO NOTHING`,
      [usuario.id, post.id, motivo, op.agora()],
    );
    res.status(201).json({ ok: true });
  });

  r.post('/comunidade/posts/:id/comentarios', async (req, res) => {
    const usuario = usuarioDe(res);
    const post = await postVisivel(v.lerId(req.params.id), usuario);
    res.status(201).json(await comentar(banco, { post_id: post.id }, usuario, req.body, op.agora()));
  });

  r.delete('/comunidade/posts/:id', async (req, res) => {
    const usuario = usuarioDe(res);
    const post = await postVisivel(v.lerId(req.params.id), usuario);
    if (post.autor_id !== usuario.id && !ehEquipe(usuario)) throw new ErroHttp(403, 'Só o autor ou a equipe podem apagar.');
    await removerPost(post.id, usuario.id);
    res.status(204).end();
  });

  async function removerPost(id: number, quemRemoveu: number) {
    const agora = op.agora();
    await banco.transacao(async (tx) => {
      const { rows } = await tx.query<{ usuario_id: number }>(
        'UPDATE posts SET removido_em = $2, removido_por = $3 WHERE id = $1 AND removido_em IS NULL RETURNING usuario_id',
        [id, agora, quemRemoveu],
      );
      const dono = rows[0]?.usuario_id;
      if (dono === undefined) return;
      await tirarPontos(tx, dono, 'comentario', `p:${id}`);
      await tirarPontos(tx, dono, 'resultado', `p:${id}`);
      await tx.query(
        `UPDATE denuncias SET resolvida_em = $2, resolvida_por = $3, decisao = 'removido' WHERE post_id = $1 AND resolvida_em IS NULL`,
        [id, agora, quemRemoveu],
      );
    });
  }

  // ---------------------------------------------------------------- moderação
  const equipe = exigirPapel('admin', 'moderador');

  r.get('/moderacao/denuncias', equipe, async (_req, res) => {
    const { rows } = await banco.query<{
      comentario_id: number | null; post_id: number | null; texto: string; aula_id: number | null; post_do_comentario: number | null;
      autor_nome: string; autor_id: number; motivos: string[]; quantas: number; primeira: Date;
    }>(
      `SELECT d.comentario_id, d.post_id,
              coalesce(c.texto, p.texto) AS texto, c.aula_id, c.post_id AS post_do_comentario,
              u.nome AS autor_nome, u.id AS autor_id,
              array_agg(d.motivo ORDER BY d.criada_em) AS motivos, count(*)::int AS quantas, min(d.criada_em) AS primeira
         FROM denuncias d
         LEFT JOIN comentarios c ON c.id = d.comentario_id
         LEFT JOIN posts p ON p.id = d.post_id
         JOIN usuarios u ON u.id = coalesce(c.usuario_id, p.usuario_id)
        WHERE d.resolvida_em IS NULL
        GROUP BY d.comentario_id, d.post_id, c.texto, p.texto, c.aula_id, c.post_id, u.nome, u.id
        ORDER BY count(*) DESC, min(d.criada_em)`,
    );
    res.json(
      rows.map((l) => ({
        tipo: l.comentario_id ? 'comentario' : 'post',
        id: l.comentario_id ?? l.post_id,
        texto: l.texto,
        autor: { id: l.autor_id, nome: l.autor_nome },
        // Onde ver no site: a aula ou o post.
        link: l.aula_id ? `#/aula/${l.aula_id}` : `#/comunidade/post/${l.post_do_comentario ?? l.post_id}`,
        motivos: l.motivos,
        quantas: l.quantas,
        oculto: l.quantas >= OCULTAR_COM_DENUNCIAS,
        primeira: l.primeira,
      })),
    );
  });

  r.post('/moderacao/decisao', equipe, async (req, res) => {
    const usuario = usuarioDe(res);
    const d = z
      .object({ tipo: z.enum(['comentario', 'post']), id: v.id, decisao: z.enum(['remover', 'manter']) })
      .parse(req.body);
    const agora = op.agora();
    if (d.decisao === 'remover') {
      if (d.tipo === 'comentario') await removerComentario(banco, d.id, usuario.id, agora);
      else await removerPost(d.id, usuario.id);
    } else {
      await banco.query(
        `UPDATE denuncias SET resolvida_em = $2, resolvida_por = $3, decisao = 'mantido'
          WHERE ${d.tipo === 'comentario' ? 'comentario_id' : 'post_id'} = $1 AND resolvida_em IS NULL`,
        [d.id, agora, usuario.id],
      );
    }
    res.json({ ok: true });
  });

  r.put('/moderacao/depoimentos', equipe, async (req, res) => {
    const d = z.object({ curso_id: v.id, usuario_id: v.id, oculto: z.boolean() }).parse(req.body);
    const { rows } = await banco.query(
      `UPDATE avaliacoes_curso SET oculto_em = CASE WHEN $3::boolean THEN $4::timestamptz END
        WHERE curso_id = $1 AND usuario_id = $2 RETURNING curso_id`,
      [d.curso_id, d.usuario_id, d.oculto, op.agora()],
    );
    if (!rows[0]) throw naoEncontrado('Avaliação');
    res.json({ oculto: d.oculto });
  });

  return r;
}
