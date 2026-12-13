import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Banco } from '../banco.js';
import { armazenamentoLocal, pastaVideosPadrao } from './armazenamento.js';
import { registrarVideo } from './publicar.js';
import { enviarPasta, transcodificar } from './transcodificar.js';

/**
 * Vídeo de DEMONSTRAÇÃO (desenvolvimento e CI): o ffmpeg gera 60 s de um degradê animado
 * com som, que vira HLS criptografado em api/videos/demo.
 *
 * Exceção consciente: aqui a chave fica num arquivo (manifesto.json) ao lado dos vídeos, porque
 * o banco de desenvolvimento vive em memória e some ao reiniciar. Em produção a chave fica
 * só no banco (publicar.ts).
 */
const PASTA = 'demo/sushi';
const manifestoCaminho = (base: string) => join(base, 'demo', 'manifesto.json');

interface Manifesto {
  pasta: string;
  chave: string;
  qualidades: string[];
  duracao: number;
}

export async function gerarVideoDemo(base = pastaVideosPadrao(), log = console.log) {
  const temp = await mkdtemp(join(tmpdir(), 'demo-'));
  try {
    const mp4 = join(temp, 'demo.mp4');
    log('Gerando o vídeo de demonstração (60 s)...');
    await new Promise<void>((ok, falha) => {
      const p = spawn('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'gradients=s=1280x720:d=60:c0=0x3a1409:c1=0x8a2f17:c2=0x140a07:c3=0x8c5a1f:speed=0.015',
        '-f', 'lavfi', '-i', 'sine=f=220:b=2:d=60',
        '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', mp4,
      ]);
      p.on('error', falha);
      p.on('close', (c) => (c === 0 ? ok() : falha(new Error(`ffmpeg falhou (${c})`))));
    });
    const saida = join(temp, 'hls');
    await (await import('node:fs/promises')).mkdir(saida);
    const hls = await transcodificar(mp4, saida);
    await enviarPasta(armazenamentoLocal(base, 'nao-usado'), saida, PASTA, log);
    const m: Manifesto = { pasta: PASTA, chave: hls.chave.toString('hex'), qualidades: hls.qualidades, duracao: hls.duracao };
    await writeFile(manifestoCaminho(base), JSON.stringify(m, null, 2));
    log(`Pronto: ${m.qualidades.map((q) => `${q}p`).join(', ')} em ${join(base, PASTA)}`);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** Se o vídeo de demonstração existe, liga às 3 primeiras aulas do curso demo. */
export async function anexarVideoDemo(banco: Banco, base = pastaVideosPadrao(), agora = new Date()) {
  const arquivo = manifestoCaminho(base);
  if (!existsSync(arquivo)) return false;
  const m = JSON.parse(await readFile(arquivo, 'utf8')) as Manifesto;
  const { rows } = await banco.query<{ id: number }>(
    `SELECT a.id FROM aulas a JOIN modulos mo ON mo.id = a.modulo_id JOIN cursos c ON c.id = mo.curso_id
      WHERE c.slug = 'sushi-em-casa' ORDER BY mo.ordem, a.ordem LIMIT 3`,
  );
  for (const { id } of rows) {
    await registrarVideo(banco, id, { pasta: m.pasta, chave: Buffer.from(m.chave, 'hex'), qualidades: m.qualidades, duracao: m.duracao }, agora);
  }
  return true;
}
