import pg from 'pg';

/**
 * O que a API precisa de um banco. As rotas só conhecem esta interface,
 * então o mesmo código roda no PostgreSQL de verdade e no banco em memória dos testes.
 */
export interface Banco {
  /** Um comando SQL. Use $1, $2... para os valores: NUNCA monte SQL juntando strings (SQL injection). */
  query<T>(sql: string, valores?: unknown[]): Promise<{ rows: T[] }>;
  /** Vários comandos de uma vez, sem valores (usado nas migrações). */
  exec(sql: string): Promise<void>;
  /**
   * Roda vários comandos como uma coisa só: se qualquer um falhar, nenhum vale (ROLLBACK).
   * Ex.: trocar a semana inteira de horários (apaga os antigos + grava os novos).
   */
  transacao<R>(fn: (tx: Banco) => Promise<R>): Promise<R>;
  fechar(): Promise<void>;
}

type Consultavel = { query: (sql: string, valores?: unknown[]) => Promise<{ rows: unknown[] }> };

function consultas(alvo: Consultavel): Pick<Banco, 'query' | 'exec'> {
  return {
    async query<T>(sql: string, valores?: unknown[]) {
      const resultado = await alvo.query(sql, valores);
      return { rows: resultado.rows as T[] };
    },
    async exec(sql) {
      await alvo.query(sql);
    },
  };
}

export function bancoPostgres(url: string): Banco {
  // Pool = várias conexões abertas e reaproveitadas (abrir conexão é caro).
  const pool = new pg.Pool({
    connectionString: url,
    // Bancos na nuvem (Neon, Supabase, Render) exigem conexão criptografada.
    ssl: url.includes('sslmode=require') ? { rejectUnauthorized: false } : undefined,
  });

  return {
    ...consultas(pool),
    async transacao(fn) {
      // A transação precisa de UMA conexão fixa: BEGIN, comandos e COMMIT na mesma.
      const cliente = await pool.connect();
      try {
        await cliente.query('BEGIN');
        const tx: Banco = {
          ...consultas(cliente),
          transacao: (fn2) => fn2(tx), // transação dentro de transação: reaproveita a mesma
          fechar: async () => {},
        };
        const resultado = await fn(tx);
        await cliente.query('COMMIT');
        return resultado;
      } catch (erro) {
        await cliente.query('ROLLBACK');
        throw erro;
      } finally {
        cliente.release();
      }
    },
    fechar: () => pool.end(),
  };
}
