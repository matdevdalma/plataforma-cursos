import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Armazenamento } from './armazenamento.js';

/**
 * Converte um MP4 em HLS criptografado com o ffmpeg:
 *  - várias qualidades (360p, 720p, 1080p, até a altura do original): o player escolhe
 *    conforme a internet do aluno;
 *  - pedaços de ~4 s (.ts), cada um criptografado com AES-128;
 *  - a chave de 16 bytes é sorteada aqui, usada pelo ffmpeg e devolvida para ir ao BANCO.
 *    Ela não vai junto com os arquivos.
 */
const ESCADA = [
  { altura: 360, video: '800k', audio: '96k' },
  { altura: 720, video: '2800k', audio: '128k' },
  { altura: 1080, video: '5000k', audio: '128k' },
];
const SEGUNDOS_POR_PEDACO = 4;

export interface ResultadoHls {
  chave: Buffer;
  qualidades: string[];
  duracao: number;
}

function rodar(programa: string, args: string[]): Promise<string> {
  // spawn com lista de argumentos (sem shell): nome de arquivo estranho não vira comando.
  return new Promise((ok, falha) => {
    const p = spawn(programa, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = '';
    let erro = '';
    p.stdout.on('data', (d) => (saida += d));
    p.stderr.on('data', (d) => (erro += d));
    p.on('error', (e) => falha(new Error(`Não consegui rodar o ${programa}. Ele está instalado? (${e.message})`)));
    p.on('close', (codigo) => (codigo === 0 ? ok(saida) : falha(new Error(`${programa} falhou (${codigo}): ${erro.slice(-800)}`))));
  });
}

async function examinar(arquivo: string) {
  const json = await rodar('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,height', '-of', 'json', arquivo]);
  const info = JSON.parse(json) as { format: { duration: string }; streams: { codec_type: string; height?: number }[] };
  const video = info.streams.find((s) => s.codec_type === 'video');
  if (!video?.height) throw new Error('O arquivo não tem vídeo.');
  return {
    duracao: Math.round(Number(info.format.duration)),
    altura: video.height,
    temAudio: info.streams.some((s) => s.codec_type === 'audio'),
  };
}

/** Gera os arquivos HLS em `saida`. A chave fica numa pasta temporária separada e é apagada. */
export async function transcodificar(arquivo: string, saida: string): Promise<ResultadoHls> {
  const { duracao, altura, temAudio } = await examinar(arquivo);
  const degraus = ESCADA.filter((d, i) => i === 0 || d.altura <= altura);

  const pastaChave = await mkdtemp(join(tmpdir(), 'chave-'));
  const chave = randomBytes(16);
  try {
    const arquivoChave = join(pastaChave, 'chave.bin');
    await writeFile(arquivoChave, chave);
    // keyinfo: 1ª linha = URI que vai na playlist ("chave": a API troca pela rota real),
    // 2ª = onde o ffmpeg lê a chave, 3ª = vetor de inicialização (IV) aleatório.
    const keyinfo = join(pastaChave, 'keyinfo');
    await writeFile(keyinfo, `chave\n${arquivoChave}\n${randomBytes(16).toString('hex')}\n`);

    const divisao = `[0:v]split=${degraus.length}${degraus.map((_, i) => `[s${i}]`).join('')};` +
      degraus.map((d, i) => `[s${i}]scale=-2:${d.altura}[v${i}]`).join(';');
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', arquivo, '-filter_complex', divisao];
    degraus.forEach((d, i) => {
      args.push('-map', `[v${i}]`);
      if (temAudio) args.push('-map', '0:a:0');
      args.push(`-b:v:${i}`, d.video, `-maxrate:v:${i}`, d.video, `-bufsize:v:${i}`, d.video);
      if (temAudio) args.push(`-b:a:${i}`, d.audio);
    });
    args.push(
      '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-pix_fmt', 'yuv420p',
      // quadro-chave a cada 4 s: cada pedaço começa num quadro completo
      '-force_key_frames', `expr:gte(t,n_forced*${SEGUNDOS_POR_PEDACO})`, '-sc_threshold', '0',
      ...(temAudio ? ['-c:a', 'aac', '-ac', '2'] : []),
      '-f', 'hls', '-hls_time', String(SEGUNDOS_POR_PEDACO), '-hls_playlist_type', 'vod',
      '-hls_key_info_file', keyinfo,
      '-hls_segment_filename', join(saida, 'v%v_%04d.ts'),
      '-master_pl_name', 'master.m3u8',
      '-var_stream_map', degraus.map((d, i) => (temAudio ? `v:${i},a:${i},name:${d.altura}` : `v:${i},name:${d.altura}`)).join(' '),
      join(saida, 'v%v.m3u8'),
    );
    await rodar('ffmpeg', args);
    return { chave, qualidades: degraus.map((d) => String(d.altura)), duracao };
  } finally {
    await rm(pastaChave, { recursive: true, force: true });
  }
}

/** Envia todos os arquivos de uma pasta local para o armazenamento, sob um prefixo. */
export async function enviarPasta(armazenamento: Armazenamento, pastaLocal: string, prefixo: string, log = (_: string) => {}) {
  const arquivos = await readdir(pastaLocal);
  let n = 0;
  for (const nome of arquivos) {
    const tipo = nome.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t';
    await armazenamento.gravar(`${prefixo}/${nome}`, await readFile(join(pastaLocal, nome)), tipo);
    if (++n % 20 === 0) log(`  enviados ${n}/${arquivos.length}`);
  }
  log(`  enviados ${arquivos.length} arquivos para ${prefixo}`);
}
