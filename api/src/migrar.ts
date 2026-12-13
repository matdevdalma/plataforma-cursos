import { readdir, readFile } from 'node:fs/promises';
import type { Banco } from './banco.js';

const PASTA = new URL('../migracoes/', import.meta.url);

/**
 * Aplica, em ordem de nome, os arquivos .sql de api/migracoes que ainda não rodaram.
 * A tabela _migracoes guarda quais já foram aplicados.
 */
export async function migrar(banco: Banco, log: (msg: string) => void = console.log): Promise<void> {
  await banco.exec(`
    CREATE TABLE IF NOT EXISTS _migracoes (
      nome TEXT PRIMARY KEY,
      aplicada_em TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);

  const { rows } = await banco.query<{ nome: string }>('SELECT nome FROM _migracoes');
  const aplicadas = new Set(rows.map((r) => r.nome));
  const arquivos = (await readdir(PASTA)).filter((f) => f.endsWith('.sql')).sort();

  for (const arquivo of arquivos) {
    if (aplicadas.has(arquivo)) continue;
    const sql = await readFile(new URL(arquivo, PASTA), 'utf8');
    // Enviados juntos, os comandos rodam como uma transação só: ou tudo entra, ou nada.
    await banco.exec(`${sql};\nINSERT INTO _migracoes (nome) VALUES ('${arquivo.replaceAll("'", "''")}');`);
    log(`migração aplicada: ${arquivo}`);
  }
}
