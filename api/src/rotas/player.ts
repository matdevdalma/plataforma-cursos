import { Router, type Response } from 'express';
import { z } from 'zod';
import { acessoAula } from '../acesso.js';
import type { Banco } from '../banco.js';
import { ErroHttp, naoEncontrado } from '../erros.js';
import { registrarConclusao } from '../pontos.js';
import { usuarioDe } from '../seguranca/autenticar.js';
import { hashToken, novoToken } from '../seguranca/tokens.js';
import * as v from '../validacao.js';
import type { Armazenamento } from '../video/armazenamento.js';
import { reescreverMaster, reescreverVariante } from '../video/playlist.js';

/** Links dos pedaços valem 2 h: dá para pausar e voltar, mas não para guardar e reusar. */
const VALIDADE_PEDACO_SEG = 2 * 60 * 60;
/** O player manda sinal a cada 30 s. Sem sinal por 3 min, a reprodução é considerada encerrada. */
export const SEM_SINAL_MS = 3 * 60 * 1000;
/** Aula concluída quando o aluno ASSISTIU (de verdade) 85% do vídeo. */
export const ASSISTIDO_PARA_CONCLUIR = 0.85;
/** Velocidade máxima do player: em 30 s de relógio dá para ver no máximo 60 s de vídeo. */
const VELOCIDADE_MAX = 2;

interface Reproducao {
  id: number;
  usuario_id: number;
  aula_id: number;
  ultimo_sinal: Date;
  posicao_seg: number;
  encerrada_em: Date | null;
  motivo: string | null;
  pasta: string;
  chave: Uint8Array;
  qualidades: string[];
  duracao_seg: number;
}

/**
 * Player protegido.
 *
 *   POST /aulas/:id/reproducao           → começa a assistir (derruba outro aparelho da mesma conta)
 *   GET  /reproducoes/:t/master.m3u8      → lista de qualidades
 *   GET  /reproducoes/:t/q/:q.m3u8        → pedaços daquela qualidade (links temporários)
 *   GET  /reproducoes/:t/chave            → os 16 bytes que abrem os pedaços
 *   POST /reproducoes/:t/sinal            → "estou na posição X" a cada 30 s
 *   POST /reproducoes/:t/encerrar         → saiu da aula
 *
 * Tudo que é da reprodução exige o COOKIE do mesmo usuário que a criou. Copiar a URL da
 * playlist e abrir em outro navegador (ou mandar para alguém) não funciona.
 */
export function rotasPlayer(banco: Banco, op: { agora: () => Date; armazenamento: Armazenamento }) {
  const r = Router();

  // Playlists não mudam (cada envio de vídeo vai para uma pasta nova), então guardamos em memória.
  const cache = new Map<string, string>();
  async function lerTexto(caminho: string) {
    let t = cache.get(caminho);
    if (t === undefined) {
      t = (await op.armazenamento.ler(caminho)).toString('utf8');
      if (cache.size > 500) cache.clear();
      cache.set(caminho, t);
    }
    return t;
  }

  r.post('/aulas/:id/reproducao', async (req, res) => {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { aula, pode } = await acessoAula(banco, usuario, v.lerId(req.params.id), agora);
    if (!aula) throw naoEncontrado('Aula');
    if (!pode) throw new ErroHttp(403, 'Esta aula é exclusiva para alunos do curso.');
    const { rows: videos } = await banco.query<{ duracao_seg: number }>('SELECT duracao_seg FROM videos WHERE aula_id = $1', [aula.id]);
    if (!videos[0]) throw new ErroHttp(404, 'Esta aula ainda não tem vídeo.');

    const token = novoToken();
    const id = await banco.transacao(async (tx) => {
      // Uma reprodução por conta: começar aqui encerra a de qualquer outro aparelho.
      await tx.query(
        `UPDATE reproducoes SET encerrada_em = $2, motivo = 'outro_aparelho'
          WHERE usuario_id = $1 AND encerrada_em IS NULL`,
        [usuario.id, agora],
      );
      const { rows } = await tx.query<{ id: number }>(
        `INSERT INTO reproducoes (token_hash, usuario_id, aula_id, sessao_id, ip, iniciada_em, ultimo_sinal)
         VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
        [hashToken(token), usuario.id, aula.id, usuario.sessaoId, req.ip ?? '', agora],
      );
      return rows[0]!.id;
    });

    const { rows: prog } = await banco.query<{ segundos: number }>(
      'SELECT segundos FROM progresso WHERE usuario_id = $1 AND aula_id = $2',
      [usuario.id, aula.id],
    );
    const parou = prog[0]?.segundos ?? 0;
    const duracao = videos[0].duracao_seg;
    res.status(201).json({
      token,
      master: `/api/reproducoes/${token}/master.m3u8`,
      // Se parou quase no fim, recomeça do início.
      posicao: parou < duracao * 0.95 ? parou : 0,
      // Marca d'água: o código identifica ESTA reprodução (quem, quando, de onde) se o vídeo vazar.
      marca: { nome: usuario.nome, email: usuario.email, codigo: `R${id.toString(36).toUpperCase()}` },
    });
  });

  /**
   * Busca a reprodução pelo token e confere: mesmo usuário do cookie, ainda ativa, com sinal
   * recente e o aluno ainda com acesso (se o acesso foi revogado no meio, o vídeo para).
   */
  async function reproducaoAtiva(token: string, res: Response): Promise<Reproducao> {
    const usuario = usuarioDe(res);
    const agora = op.agora();
    const { rows } = await banco.query<Reproducao>(
      `SELECT r.id, r.usuario_id, r.aula_id, r.ultimo_sinal, r.posicao_seg, r.encerrada_em, r.motivo,
              v.pasta, v.chave, v.qualidades, v.duracao_seg
         FROM reproducoes r JOIN videos v ON v.aula_id = r.aula_id
        WHERE r.token_hash = $1`,
      [hashToken(token)],
    );
    const rep = rows[0];
    // Outro usuário com o link: 404 (nem confirmamos que o link existe).
    if (!rep || rep.usuario_id !== usuario.id) throw naoEncontrado('Reprodução');
    if (!rep.encerrada_em && agora.getTime() - new Date(rep.ultimo_sinal).getTime() > SEM_SINAL_MS) {
      await banco.query(`UPDATE reproducoes SET encerrada_em = $2, motivo = 'sem_sinal' WHERE id = $1`, [rep.id, agora]);
      rep.encerrada_em = agora;
      rep.motivo = 'sem_sinal';
    }
    if (rep.encerrada_em) throw new ErroReproducao(rep.motivo ?? 'saiu');
    const { pode } = await acessoAula(banco, usuario, rep.aula_id, agora);
    if (!pode) throw new ErroHttp(403, 'Seu acesso a este curso terminou.');
    return rep;
  }

  const playlist = (res: Response, texto: string) => {
    res.type('application/vnd.apple.mpegurl').send(texto);
  };

  r.get('/reproducoes/:token/master.m3u8', async (req, res) => {
    const rep = await reproducaoAtiva(req.params.token, res);
    const texto = await lerTexto(`${rep.pasta}/master.m3u8`);
    playlist(res, reescreverMaster(texto, (q) => `/api/reproducoes/${req.params.token}/q/${q}.m3u8`, rep.qualidades));
  });

  r.get('/reproducoes/:token/q/:arquivo', async (req, res) => {
    const qualidade = req.params.arquivo.match(/^(\d+)\.m3u8$/)?.[1];
    const rep = await reproducaoAtiva(req.params.token, res);
    if (!qualidade || !rep.qualidades.includes(qualidade)) throw naoEncontrado('Qualidade');
    const agora = op.agora();
    const texto = await lerTexto(`${rep.pasta}/v${qualidade}.m3u8`);
    playlist(
      res,
      reescreverVariante(texto, `/api/reproducoes/${req.params.token}/chave`, (nome) =>
        op.armazenamento.urlTemporaria(`${rep.pasta}/${nome}`, VALIDADE_PEDACO_SEG, agora),
      ),
    );
  });

  r.get('/reproducoes/:token/chave', async (req, res) => {
    const rep = await reproducaoAtiva(req.params.token, res);
    res.type('application/octet-stream').send(Buffer.from(rep.chave));
  });

  /**
   * Sinal do player. Mede quanto vídeo foi REALMENTE assistido: o avanço da posição desde o
   * último sinal só conta se for possível no tempo que passou (até 2x de velocidade).
   * Pular para o fim, ou mandar um sinal falso de "assisti tudo", não soma nada.
   */
  r.post('/reproducoes/:token/sinal', async (req, res) => {
    const { posicao, tocando } = z.object({ posicao: z.number().int().min(0).max(24 * 3600), tocando: z.boolean() }).parse(req.body);
    let rep: Reproducao;
    try {
      rep = await reproducaoAtiva(req.params.token, res);
    } catch (e) {
      // Para o player, "encerrada" não é erro: ele mostra o aviso e para.
      if (e instanceof ErroReproducao) return void res.json({ ativa: false, motivo: e.motivo });
      throw e;
    }
    const agora = op.agora();
    const pos = Math.min(posicao, rep.duracao_seg);
    const segundosReais = (agora.getTime() - new Date(rep.ultimo_sinal).getTime()) / 1000;
    const avanco = pos - rep.posicao_seg;
    const valeu = tocando && avanco > 0 && avanco <= segundosReais * VELOCIDADE_MAX + 2;

    const { concluida, pontos } = await banco.transacao(async (tx) => {
      await tx.query(
        `UPDATE reproducoes SET ultimo_sinal = $2, posicao_seg = $3, assistido_seg = assistido_seg + $4 WHERE id = $1`,
        [rep.id, agora, pos, valeu ? avanco : 0],
      );
      const { rows: total } = await tx.query<{ assistido: number }>(
        'SELECT coalesce(sum(assistido_seg), 0)::int AS assistido FROM reproducoes WHERE usuario_id = $1 AND aula_id = $2',
        [rep.usuario_id, rep.aula_id],
      );
      const concluiu = (total[0]?.assistido ?? 0) >= rep.duracao_seg * ASSISTIDO_PARA_CONCLUIR;
      const { rows } = await tx.query<{ concluida: boolean; agora_concluiu: boolean }>(
        `INSERT INTO progresso (usuario_id, aula_id, segundos, concluida_em, atualizado_em)
         VALUES ($1, $2, $3, CASE WHEN $4::boolean THEN $5::timestamptz END, $5)
         ON CONFLICT (usuario_id, aula_id) DO UPDATE
            SET segundos = EXCLUDED.segundos, atualizado_em = EXCLUDED.atualizado_em,
                concluida_em = coalesce(progresso.concluida_em, EXCLUDED.concluida_em)
         RETURNING concluida_em IS NOT NULL AS concluida, concluida_em = $5 AS agora_concluiu`,
        [rep.usuario_id, rep.aula_id, pos, concluiu, agora],
      );
      // Acabou de concluir (85% assistidos de verdade): pontos da aula, do módulo, do curso...
      const pontos = rows[0]?.agora_concluiu ? await registrarConclusao(tx, rep.usuario_id, rep.aula_id, agora) : 0;
      return { concluida: rows[0]?.concluida ?? false, pontos };
    });
    res.json({ ativa: true, concluida, pontos });
  });

  r.post('/reproducoes/:token/encerrar', async (req, res) => {
    const usuario = usuarioDe(res);
    await banco.query(
      `UPDATE reproducoes SET encerrada_em = $3, motivo = 'saiu'
        WHERE token_hash = $1 AND usuario_id = $2 AND encerrada_em IS NULL`,
      [hashToken(req.params.token), usuario.id, op.agora()],
    );
    res.json({ ok: true });
  });

  return r;
}

const MENSAGENS: Record<string, string> = {
  outro_aparelho: 'Sua conta começou a assistir em outro aparelho.',
  sem_sinal: 'A reprodução ficou parada por muito tempo.',
  saiu: 'Reprodução encerrada.',
};

/** 409 com o motivo: o player decide se mostra o aviso ou só recomeça sozinho. */
export class ErroReproducao extends ErroHttp {
  constructor(public readonly motivo: string) {
    super(409, MENSAGENS[motivo] ?? 'Reprodução encerrada.');
  }
}
