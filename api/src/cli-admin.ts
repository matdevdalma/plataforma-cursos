import { parseArgs } from 'node:util';
import { bancoPostgres } from './banco.js';
import { config } from './config.js';
import { migrar } from './migrar.js';
import { gerarHash } from './seguranca/senha.js';
import { randomBytes } from 'node:crypto';

/**
 * Cria a conta do criador (admin) num banco de produção.
 *   npm run admin:novo -w api -- --nome "Chef Dalma" --email chef@exemplo.com
 * Gera uma senha aleatória forte e mostra UMA vez. No primeiro acesso, troque em "Minha conta".
 */
const { values } = parseArgs({ options: { nome: { type: 'string' }, email: { type: 'string' } } });
if (!values.nome || !values.email) {
  console.error('Uso: npm run admin:novo -w api -- --nome "Nome" --email email@exemplo.com');
  process.exit(1);
}
if (!config.bancoUrl) {
  console.error('Defina DATABASE_URL no api/.env.');
  process.exit(1);
}
const banco = bancoPostgres(config.bancoUrl);
try {
  await migrar(banco);
  const senha = randomBytes(18).toString('base64url'); // 24 caracteres aleatórios
  await banco.query(
    `INSERT INTO usuarios (nome, email, senha_hash, papel) VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO UPDATE SET papel = 'admin', senha_hash = EXCLUDED.senha_hash`,
    [values.nome, values.email.trim().toLowerCase(), await gerarHash(senha)],
  );
  console.log(`Admin pronto: ${values.email}\nSenha provisória (anote agora, não aparece de novo): ${senha}`);
} finally {
  await banco.fechar();
}
