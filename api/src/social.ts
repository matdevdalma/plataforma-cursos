import type { Banco } from './banco.js';
import { ErroHttp } from './erros.js';
import { nivelDe } from './pontos.js';
import type { UsuarioLogado } from './seguranca/sessao.js';

/** Com 3 denúncias abertas, o conteúdo some para os alunos até a moderação decidir. */
export const OCULTAR_COM_DENUNCIAS = 3;
/** No máximo 5 comentários/posts por minuto por pessoa (contra spam e robô). */
const RITMO_MAX = 5;

export const ehEquipe = (u: { papel: string }) => u.papel !== 'aluno';

/** A comunidade é para quem comprou algum curso (e para a equipe). */
export async function exigirComunidade(banco: Banco, usuario: UsuarioLogado, agora: Date) {
  if (ehEquipe(usuario)) return;
  const { rows } = await banco.query<{ ok: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM matriculas m
                     WHERE m.usuario_id = $1 AND m.revogada_em IS NULL
                       AND (m.valida_ate IS NULL OR m.valida_ate > $2)) AS ok`,
    [usuario.id, agora],
  );
  if (!rows[0]?.ok) throw new ErroHttp(403, 'A comunidade é exclusiva para alunos. Garanta seu curso para participar.');
}

export async function conferirRitmo(banco: Banco, usuarioId: number, agora: Date) {
  const { rows } = await banco.query<{ n: number }>(
    `SELECT ((SELECT count(*) FROM comentarios WHERE usuario_id = $1 AND criado_em > $2)
           + (SELECT count(*) FROM posts WHERE usuario_id = $1 AND criado_em > $2))::int AS n`,
    [usuarioId, new Date(agora.getTime() - 60_000)],
  );
  if ((rows[0]?.n ?? 0) >= RITMO_MAX) throw new ErroHttp(429, 'Calma! Espere um minutinho antes de publicar de novo.');
}

/**
 * Como o autor aparece para os outros: aluno com nome curto ("Ana S.", privacidade),
 * equipe com nome inteiro e selo. Recebe as colunas autor_* das consultas.
 */
export function autor(l: { autor_id: number; autor_nome: string; autor_papel: string; autor_pontos: number }) {
  const equipe = l.autor_papel !== 'aluno';
  return {
    id: l.autor_id,
    nome: equipe ? l.autor_nome : nomeCurto(l.autor_nome),
    equipe,
    nivel: equipe ? null : nivelDe(l.autor_pontos).nome,
  };
}

export function nomeCurto(nome: string) {
  const partes = nome.trim().split(/\s+/);
  return partes.length > 1 ? `${partes[0]} ${partes.at(-1)![0]!.toUpperCase()}.` : partes[0]!;
}

/** Colunas do autor para juntar numa consulta (u = usuarios). */
export const SQL_AUTOR = `u.id AS autor_id, u.nome AS autor_nome, u.papel AS autor_papel,
  (SELECT coalesce(sum(pe.pontos), 0)::int FROM pontos_eventos pe WHERE pe.usuario_id = u.id) AS autor_pontos`;

/**
 * Foto enviada pelo aluno. Aceita só JPEG (o site já reduz a foto no navegador antes de mandar)
 * e TIRA os metadados: foto de celular costuma levar o GPS de onde foi tirada (a casa do aluno).
 * Mantém só os segmentos de imagem; APP1..APP15 (EXIF, XMP, ICC...) e comentários saem.
 */
export function limparJpeg(dados: Buffer): Buffer {
  if (dados.length < 4 || dados[0] !== 0xff || dados[1] !== 0xd8) throw new ErroHttp(400, 'A foto precisa ser JPEG.');
  const partes: Buffer[] = [dados.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= dados.length) {
    if (dados[i] !== 0xff) throw new ErroHttp(400, 'Foto corrompida.');
    const marcador = dados[i + 1]!;
    if (marcador === 0xda) {
      // Início dos dados da imagem: daqui para frente vai tudo como está.
      partes.push(dados.subarray(i));
      return Buffer.concat(partes);
    }
    const tamanho = dados.readUInt16BE(i + 2);
    const fim = i + 2 + tamanho;
    if (tamanho < 2 || fim > dados.length) throw new ErroHttp(400, 'Foto corrompida.');
    const metadado = (marcador >= 0xe1 && marcador <= 0xef) || marcador === 0xfe;
    if (!metadado) partes.push(dados.subarray(i, fim));
    i = fim;
  }
  throw new ErroHttp(400, 'Foto corrompida.');
}
