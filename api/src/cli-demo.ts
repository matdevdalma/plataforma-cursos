import { bancoPostgres } from './banco.js';
import { config } from './config.js';
import { cadastrarDemo, DEMO } from './demo.js';
import { migrar } from './migrar.js';

if (!config.bancoUrl) {
  console.error('Defina DATABASE_URL no api/.env (veja .env.example).');
  process.exit(1);
}
const banco = bancoPostgres(config.bancoUrl);
try {
  await migrar(banco);
  await cadastrarDemo(banco);
  console.log(`Demo pronta. Criador: ${DEMO.admin.email} / ${DEMO.admin.senha}`);
} finally {
  await banco.fechar();
}
