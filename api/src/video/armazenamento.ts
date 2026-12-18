import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preassinar, type Credenciais } from './sigv4.js';

/**
 * Onde ficam os arquivos dos vídeos. As rotas só conhecem esta interface:
 *  - "local": uma pasta no servidor (desenvolvimento e testes). Os links temporários
 *    apontam para a própria API (/api/midia/...), assinados com HMAC.
 *  - "r2": Cloudflare R2 (produção). Bucket privado, links pré-assinados (SigV4)
 *    direto para o R2: os pedaços do vídeo não passam pelo nosso servidor.
 */
export interface Armazenamento {
  ler(caminho: string): Promise<Buffer>;
  gravar(caminho: string, dados: Buffer, tipo: string): Promise<void>;
  /** Link que expira para o navegador baixar um arquivo (os pedaços .ts). */
  urlTemporaria(caminho: string, segundos: number, agora: Date): string;
  /** Host externo de onde o navegador baixa (entra no CSP connect-src). null = a própria API. */
  origemExterna: string | null;
}

/** Caminhos vêm do nosso banco, mas conferimos assim mesmo: nada de ".." ou barra no começo. */
export function caminhoSeguro(caminho: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/.test(caminho) || caminho.includes('..')) {
    throw new Error(`Caminho inválido: ${caminho}`);
  }
  return caminho;
}

// ------------------------------------------------------------------ local
export function armazenamentoLocal(pastaBase: string, segredo: string): Armazenamento & {
  conferir(caminho: string, expira: string, assinatura: string, agora: Date): string | null;
} {
  const base = resolve(pastaBase);
  const assinar = (caminho: string, expira: string) => createHmac('sha256', segredo).update(`${caminho}\n${expira}`).digest('hex');
  const absoluto = (caminho: string) => {
    const p = resolve(base, caminhoSeguro(caminho));
    if (!p.startsWith(base + sep)) throw new Error('Fora da pasta de vídeos');
    return p;
  };

  return {
    origemExterna: null,
    ler: (caminho) => readFile(absoluto(caminho)),
    async gravar(caminho, dados) {
      const p = absoluto(caminho);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, dados);
    },
    urlTemporaria(caminho, segundos, agora) {
      const expira = String(Math.floor(agora.getTime() / 1000) + segundos);
      return `/api/midia/${caminhoSeguro(caminho)}?exp=${expira}&sig=${assinar(caminho, expira)}`;
    },
    /** Usado pela rota /api/midia: devolve o arquivo no disco se a assinatura vale, senão null. */
    conferir(caminho, expira, assinatura, agora) {
      try {
        caminhoSeguro(caminho);
      } catch {
        return null;
      }
      if (!/^\d+$/.test(expira) || Number(expira) * 1000 < agora.getTime()) return null;
      const certa = Buffer.from(assinar(caminho, expira), 'hex');
      const veio = Buffer.from(/^[0-9a-f]{64}$/.test(assinatura) ? assinatura : '', 'hex');
      if (veio.length !== certa.length || !timingSafeEqual(veio, certa)) return null;
      return absoluto(caminho);
    },
  };
}

// --------------------------------------------------------------------- R2
export function armazenamentoR2(op: { conta: string; bucket: string; credenciais: Credenciais }): Armazenamento {
  const host = `${op.conta}.r2.cloudflarestorage.com`;
  const url = (metodo: 'GET' | 'PUT', caminho: string, segundos: number, agora: Date) =>
    preassinar({ metodo, host, caminho: `/${op.bucket}/${caminhoSeguro(caminho)}`, credenciais: op.credenciais, agora, expiraEmSeg: segundos });

  return {
    origemExterna: `https://${host}`,
    async ler(caminho) {
      const r = await fetch(url('GET', caminho, 60, new Date()), { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`R2 GET ${caminho}: ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    },
    async gravar(caminho, dados, tipo) {
      const r = await fetch(url('PUT', caminho, 600, new Date()), {
        method: 'PUT',
        body: new Uint8Array(dados),
        headers: { 'content-type': tipo },
        signal: AbortSignal.timeout(120_000),
      });
      if (!r.ok) throw new Error(`R2 PUT ${caminho}: ${r.status} ${await r.text()}`);
    },
    urlTemporaria: (caminho, segundos, agora) => url('GET', caminho, segundos, agora),
  };
}

/** api/videos (tanto rodando de src/ quanto de dist/). Só a pasta demo/ vai para o Git. */
export const pastaVideosPadrao = () => fileURLToPath(new URL('../../videos/', import.meta.url));
