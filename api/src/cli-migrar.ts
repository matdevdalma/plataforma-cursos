import { bancoPostgres } from './banco.js';
import { config } from './config.js';
import { migrar } from './migrar.js';

if (!config.bancoUrl) {
  console.error('Defina DATABASE_URL no api/.env (veja .env.example).');
  process.exit(1);
}

const banco = bancoPostgres(config.bancoUrl);
try {
  await migrar(banco);
  console.log('banco atualizado');
} finally {
  await banco.fechar();
}
