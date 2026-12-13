import type { Banco } from '../banco.js';
import { hashToken, novoToken } from './tokens.js';

export const DURACAO_SESSAO_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias sem usar = sai sozinho
/**
 * Antifraude: no máximo 3 aparelhos logados por conta. Ao entrar no 4º, o mais antigo cai.
 * Isso atrapalha quem compra o curso e passa a senha para os amigos.
 */
export const MAX_APARELHOS = 3;
/** Para não escrever no banco a cada requisição: só renova a sessão se passou 1 hora. */
const RENOVAR_APOS_MS = 60 * 60 * 1000;

export interface UsuarioLogado {
  id: number;
  nome: string;
  email: string;
  papel: 'aluno' | 'moderador' | 'admin';
  cpf: string | null;
  sessaoId: number;
}

interface Contexto {
  agora: Date;
  ip: string;
  aparelho: string;
}

export async function criarSessao(banco: Banco, usuarioId: number, c: Contexto): Promise<string> {
  const token = novoToken();
  const expira = new Date(c.agora.getTime() + DURACAO_SESSAO_MS);
  await banco.transacao(async (tx) => {
    await tx.query(
      `INSERT INTO sessoes (usuario_id, token_hash, criada_em, usada_em, expira_em, ip, aparelho)
       VALUES ($1, $2, $3, $3, $4, $5, $6)`,
      [usuarioId, hashToken(token), c.agora, expira, c.ip, c.aparelho.slice(0, 300)],
    );
    // Revoga as sessões ativas além das MAX_APARELHOS mais recentes.
    await tx.query(
      `UPDATE sessoes SET revogada_em = $2
        WHERE id IN (
          SELECT id FROM sessoes
           WHERE usuario_id = $1 AND revogada_em IS NULL AND expira_em > $2
           ORDER BY usada_em DESC, id DESC
          OFFSET $3)`,
      [usuarioId, c.agora, MAX_APARELHOS],
    );
  });
  return token;
}

/** Confere o token do cookie. Devolve o usuário ou null (sessão inexistente, revogada, vencida ou conta bloqueada). */
export async function lerSessao(banco: Banco, token: string, agora: Date): Promise<UsuarioLogado | null> {
  const { rows } = await banco.query<UsuarioLogado & { usada_em: Date }>(
    `SELECT u.id, u.nome, u.email, u.papel, u.cpf, s.id AS "sessaoId", s.usada_em
       FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.token_hash = $1 AND s.revogada_em IS NULL AND s.expira_em > $2 AND u.bloqueado_em IS NULL`,
    [hashToken(token), agora],
  );
  const linha = rows[0];
  if (!linha) return null;

  // Sessão "deslizante": quem usa sempre não precisa logar de novo.
  if (agora.getTime() - new Date(linha.usada_em).getTime() > RENOVAR_APOS_MS) {
    await banco.query('UPDATE sessoes SET usada_em = $2, expira_em = $3 WHERE id = $1', [
      linha.sessaoId,
      agora,
      new Date(agora.getTime() + DURACAO_SESSAO_MS),
    ]);
  }
  const { usada_em: _, ...usuario } = linha;
  return usuario;
}

export async function revogarSessao(banco: Banco, sessaoId: number, agora: Date) {
  await banco.query('UPDATE sessoes SET revogada_em = $2 WHERE id = $1 AND revogada_em IS NULL', [sessaoId, agora]);
}

/** Derruba todos os aparelhos da conta (troca de senha, bloqueio), menos o atual se informado. */
export async function revogarTodas(banco: Banco, usuarioId: number, agora: Date, excetoSessaoId?: number) {
  await banco.query(
    `UPDATE sessoes SET revogada_em = $2
      WHERE usuario_id = $1 AND revogada_em IS NULL AND id <> $3`,
    [usuarioId, agora, excetoSessaoId ?? 0],
  );
}
