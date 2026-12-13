import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reescreverMaster, reescreverVariante } from '../src/video/playlist.js';
import { preassinar } from '../src/video/sigv4.js';
import { transcodificar } from '../src/video/transcodificar.js';

describe('URL pré-assinada (SigV4)', () => {
  it('bate com o exemplo oficial da documentação da AWS', () => {
    // docs.aws.amazon.com → "Authenticating Requests: Using Query Parameters (AWS Signature Version 4)"
    const url = preassinar({
      metodo: 'GET',
      host: 'examplebucket.s3.amazonaws.com',
      caminho: '/test.txt',
      credenciais: { chaveId: 'AKIAIOSFODNN7EXAMPLE', segredo: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', regiao: 'us-east-1' },
      agora: new Date('2013-05-24T00:00:00Z'),
      expiraEmSeg: 86400,
    });
    expect(url).toContain('X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request');
    expect(url).toMatch(/X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
  });
});

describe('reescrita das playlists', () => {
  it('troca qualidades, chave e pedaços pelas rotas protegidas', () => {
    const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv360.m3u8\n';
    expect(reescreverMaster(master, (q) => `/q/${q}`, ['360'])).toContain('\n/q/360\n');
    expect(() => reescreverMaster(master.replace('360', '999'), (q) => q, ['360'])).toThrow();

    const variante = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="chave",IV=0x01\n#EXTINF:4,\nv360_0000.ts\n#EXT-X-ENDLIST';
    const r = reescreverVariante(variante, '/minha-chave', (n) => `https://cdn/${n}?assinado`);
    expect(r).toContain('URI="/minha-chave"');
    expect(r).toContain('https://cdn/v360_0000.ts?assinado');
  });
});

const temFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

describe.skipIf(!temFfmpeg)('conversão com ffmpeg', () => {
  it('gera HLS com pedaços criptografados e devolve a chave (que não fica nos arquivos)', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'teste-hls-'));
    const origem = join(pasta, 'origem.mp4');
    spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=6', '-f', 'lavfi', '-i', 'sine=d=6', '-shortest', '-pix_fmt', 'yuv420p', origem]);
    const saida = join(pasta, 'saida');
    await (await import('node:fs/promises')).mkdir(saida);

    const r = await transcodificar(origem, saida);
    expect(r.qualidades).toEqual(['360']); // original tem 360p: não "inventa" 720p
    expect(r.duracao).toBe(6);
    expect(r.chave).toHaveLength(16);

    const arquivos = await readdir(saida);
    expect(arquivos).toContain('master.m3u8');
    expect(arquivos.some((a) => a.includes('chave'))).toBe(false);
    const pedaco = await readFile(join(saida, arquivos.find((a) => a.endsWith('.ts'))!));
    expect(pedaco[0]).not.toBe(0x47); // 0x47 = início de um .ts comum; criptografado não começa assim
    expect(await readFile(join(saida, 'v360.m3u8'), 'utf8')).toContain('METHOD=AES-128');
  }, 60_000);
});

export async function hlsFalso(pastaBase: string, pasta: string) {
  const dir = join(pastaBase, pasta);
  await (await import('node:fs/promises')).mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'master.m3u8'), '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nv360.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2800000\nv720.m3u8\n');
  for (const q of ['360', '720']) {
    await writeFile(
      join(dir, `v${q}.m3u8`),
      `#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-KEY:METHOD=AES-128,URI="chave",IV=0x0\n#EXTINF:4,\nv${q}_0000.ts\n#EXT-X-ENDLIST\n`,
    );
    await writeFile(join(dir, `v${q}_0000.ts`), Buffer.from(`pedaco-${q}`));
  }
}
