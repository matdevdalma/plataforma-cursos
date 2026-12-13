import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Banco } from '../banco.js';
import type { Armazenamento } from './armazenamento.js';
import { enviarPasta, transcodificar } from './transcodificar.js';

/**
 * MP4 → HLS criptografado → armazenamento → banco. Usado pelo comando
 * `npm run video:publicar -w api -- --aula 12 arquivo.mp4`.
 *
 * Cada envio vai para uma pasta NOVA com nome aleatório (aulas/12/x8k2...), com chave nova.
 * Trocar o vídeo de uma aula, portanto, invalida tudo o que alguém tenha guardado do antigo.
 */
export async function publicarVideo(op: {
  banco: Banco;
  armazenamento: Armazenamento;
  aulaId: number;
  arquivo: string;
  agora?: Date;
  log?: (m: string) => void;
}) {
  const log = op.log ?? console.log;
  const { rows } = await op.banco.query<{ titulo: string }>('SELECT titulo FROM aulas WHERE id = $1', [op.aulaId]);
  if (!rows[0]) throw new Error(`A aula ${op.aulaId} não existe.`);

  const temp = await mkdtemp(join(tmpdir(), 'hls-'));
  try {
    log(`Convertendo "${rows[0].titulo}" (isso pode levar alguns minutos)...`);
    const hls = await transcodificar(op.arquivo, temp);
    const pasta = `aulas/${op.aulaId}/${randomBytes(6).toString('hex')}`;
    log(`Pronto: ${hls.qualidades.map((q) => `${q}p`).join(', ')}, ${hls.duracao} s. Enviando...`);
    await enviarPasta(op.armazenamento, temp, pasta, log);
    await registrarVideo(op.banco, op.aulaId, { pasta, ...hls }, op.agora ?? new Date());
    log('Vídeo publicado.');
    return { pasta, ...hls };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function registrarVideo(
  banco: Banco,
  aulaId: number,
  v: { pasta: string; chave: Buffer; qualidades: string[]; duracao: number },
  agora: Date,
) {
  await banco.transacao(async (tx) => {
    await tx.query(
      `INSERT INTO videos (aula_id, pasta, chave, qualidades, duracao_seg, publicado_em)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (aula_id) DO UPDATE
          SET pasta = EXCLUDED.pasta, chave = EXCLUDED.chave, qualidades = EXCLUDED.qualidades,
              duracao_seg = EXCLUDED.duracao_seg, publicado_em = EXCLUDED.publicado_em`,
      [aulaId, v.pasta, v.chave, v.qualidades, v.duracao, agora],
    );
    // A duração da aula passa a ser a do vídeo de verdade.
    await tx.query('UPDATE aulas SET duracao_seg = $2 WHERE id = $1', [aulaId, v.duracao]);
  });
}
