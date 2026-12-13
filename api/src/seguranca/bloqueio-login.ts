import type { Banco } from '../banco.js';

/**
 * Bloqueio por conta: 5 senhas erradas para o MESMO e-mail em 15 minutos = conta travada por 15 min.
 * O limite por IP (express-rate-limit, no app.ts) não basta: um atacante com vários IPs
 * ainda poderia testar muitas senhas na mesma conta. Aqui contamos pelo e-mail.
 */
export const FALHAS_PARA_BLOQUEAR = 5;
export const JANELA_MS = 15 * 60 * 1000;

/** Devolve até quando o e-mail está bloqueado, ou null se pode tentar. */
export async function bloqueadoAte(banco: Banco, email: string, agora: Date): Promise<Date | null> {
  const { rows } = await banco.query<{ falhas: number; ultima: Date | null }>(
    `SELECT count(*)::int AS falhas, max(em) AS ultima
       FROM tentativas_login
      WHERE email = $1 AND NOT sucesso AND em > $2
        -- só contam as falhas depois do último login certo
        AND em > coalesce((SELECT max(em) FROM tentativas_login WHERE email = $1 AND sucesso), '-infinity')`,
    [email, new Date(agora.getTime() - JANELA_MS)],
  );
  const r = rows[0];
  if (!r || r.falhas < FALHAS_PARA_BLOQUEAR || !r.ultima) return null;
  return new Date(new Date(r.ultima).getTime() + JANELA_MS);
}

export async function registrarTentativa(banco: Banco, email: string, ip: string, sucesso: boolean, agora: Date) {
  await banco.query('INSERT INTO tentativas_login (email, ip, sucesso, em) VALUES ($1, $2, $3, $4)', [
    email,
    ip,
    sucesso,
    agora,
  ]);
}
