import { PGlite, type Transaction } from '@electric-sql/pglite';
import type { Banco } from './banco.js';

/** PostgreSQL rodando dentro do Node (PGlite): sem Docker, ideal para testes e demonstração. */
export async function bancoMemoria(): Promise<Banco> {
  const db = new PGlite();
  await db.waitReady;

  const embrulhar = (alvo: PGlite | Transaction): Banco => ({
    async query<T>(sql: string, valores?: unknown[]) {
      const resultado = await alvo.query(sql, valores);
      return { rows: resultado.rows as T[] };
    },
    async exec(sql) {
      await alvo.exec(sql);
    },
    transacao: (fn) =>
      alvo === db ? db.transaction((tx) => fn(embrulhar(tx))) : fn(embrulhar(alvo)),
    fechar: () => db.close(),
  });

  return embrulhar(db);
}
