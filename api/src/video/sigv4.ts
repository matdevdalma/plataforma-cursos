import { createHash, createHmac } from 'node:crypto';

/**
 * URL pré-assinada no padrão da Amazon S3 (Signature Version 4), que o Cloudflare R2 aceita.
 *
 * O bucket é PRIVADO: ninguém baixa nada sem assinatura. A API (que tem a chave secreta)
 * gera um link que vale só para AQUELE arquivo, AQUELE método (GET/PUT) e por POUCO tempo.
 * Quem copia o link consegue usá-lo até expirar, mas sem a chave da playlist (que só sai
 * com cookie) o arquivo continua criptografado.
 *
 * Feito à mão (sem o SDK da AWS, que tem vários MB) e conferido no teste contra o exemplo
 * oficial da documentação da AWS.
 */
export interface Credenciais {
  chaveId: string;
  segredo: string;
  regiao: string; // no R2 é "auto"
}

const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');
const hmac = (chave: string | Buffer, t: string) => createHmac('sha256', chave).update(t).digest();

/** encodeURIComponent no padrão RFC 3986 (a AWS também codifica ! ' ( ) *). */
const codificar = (t: string) => encodeURIComponent(t).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Codifica cada pedaço do caminho, mantendo as barras. */
export const codificarCaminho = (caminho: string) => caminho.split('/').map(codificar).join('/');

export function preassinar(op: {
  metodo: 'GET' | 'PUT';
  host: string;
  /** Caminho já com a barra inicial, ex.: /meu-bucket/aulas/1/v360.m3u8 */
  caminho: string;
  credenciais: Credenciais;
  agora: Date;
  expiraEmSeg: number;
}): string {
  const { chaveId, segredo, regiao } = op.credenciais;
  const amzData = op.agora.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20130524T000000Z
  const dia = amzData.slice(0, 8);
  const escopo = `${dia}/${regiao}/s3/aws4_request`;

  const parametros: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${chaveId}/${escopo}`,
    'X-Amz-Date': amzData,
    'X-Amz-Expires': String(op.expiraEmSeg),
    'X-Amz-SignedHeaders': 'host',
  };
  const consulta = Object.keys(parametros)
    .sort()
    .map((k) => `${codificar(k)}=${codificar(parametros[k]!)}`)
    .join('&');
  const caminho = codificarCaminho(op.caminho);

  const pedidoCanonico = [op.metodo, caminho, consulta, `host:${op.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const textoAssinar = ['AWS4-HMAC-SHA256', amzData, escopo, sha256(pedidoCanonico)].join('\n');
  const chaveAssinatura = hmac(hmac(hmac(hmac(`AWS4${segredo}`, dia), regiao), 's3'), 'aws4_request');
  const assinatura = createHmac('sha256', chaveAssinatura).update(textoAssinar).digest('hex');

  return `https://${op.host}${caminho}?${consulta}&X-Amz-Signature=${assinatura}`;
}
