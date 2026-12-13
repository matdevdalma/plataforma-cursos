import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { bancoPostgres } from './banco.js';
import { config } from './config.js';
import { gerarVideoDemo } from './video/demo.js';
import { armazenamentoDaConfig } from './video/escolher.js';
import { publicarVideo } from './video/publicar.js';

/**
 * Publicar o vídeo de uma aula (roda no SEU computador, que tem ffmpeg e CPU para converter):
 *   npm run video:publicar -w api -- --aula 12 "C:\videos\aula-arroz.mp4"
 * Usa DATABASE_URL e ARMAZENAMENTO/R2_* do api/.env (os mesmos da produção).
 * O id da aula aparece no editor do curso, no painel do criador.
 *
 * Vídeo de demonstração (desenvolvimento):
 *   npm run video:demo -w api
 */
const { values, positionals } = parseArgs({
  options: { aula: { type: 'string' }, demo: { type: 'boolean' } },
  allowPositionals: true,
});

if (values.demo) {
  await gerarVideoDemo();
  process.exit(0);
}

const aulaId = Number(values.aula);
const arquivo = positionals[0];
if (!aulaId || !arquivo) {
  console.error('Uso: npm run video:publicar -w api -- --aula 12 caminho/do/video.mp4');
  process.exit(1);
}
if (!existsSync(arquivo)) {
  console.error(`Arquivo não encontrado: ${arquivo}`);
  process.exit(1);
}
if (!config.bancoUrl) {
  console.error('Defina DATABASE_URL no api/.env (o mesmo banco da plataforma no ar).');
  process.exit(1);
}
const banco = bancoPostgres(config.bancoUrl);
try {
  await publicarVideo({ banco, armazenamento: armazenamentoDaConfig(), aulaId, arquivo });
} finally {
  await banco.fechar();
}
