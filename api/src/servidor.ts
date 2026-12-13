import { criarApp } from './app.js';
import { bancoPostgres, type Banco } from './banco.js';
import { config } from './config.js';
import { cadastrarDemo, DEMO } from './demo.js';
import { correioBrevo, correioLog } from './email.js';
import { migrar } from './migrar.js';
import { checarVazadaHibp, nuncaVazada } from './seguranca/forca-senha.js';

let banco: Banco;
if (config.bancoUrl) {
  banco = bancoPostgres(config.bancoUrl);
  await migrar(banco);
  if (config.criarDemo) {
    await cadastrarDemo(banco);
    console.log('Vitrine: dados de demonstração recriados.');
  }
} else {
  if (config.producao) throw new Error('Em produção, DATABASE_URL é obrigatória.');
  console.warn('Sem DATABASE_URL: banco EM MEMÓRIA com o curso de demonstração (os dados somem ao reiniciar).');
  // import dinâmico: o PGlite é só de desenvolvimento e nem é instalado em produção.
  const { bancoMemoria } = await import('./banco-memoria.js');
  banco = await bancoMemoria();
  await migrar(banco, () => {});
  await cadastrarDemo(banco);
  console.log(`Demo → criador: ${DEMO.admin.email} / ${DEMO.admin.senha}`);
  console.log(`Demo → aluna:   ${DEMO.aluno.email} / ${DEMO.aluno.senha}`);
}

let correio = correioLog;
if (config.emailModo === 'brevo') {
  if (!config.brevoChave) throw new Error('EMAIL_MODO=brevo precisa de BREVO_CHAVE.');
  const { rows } = await banco.query<{ nome: string }>('SELECT nome FROM config');
  correio = correioBrevo(config.brevoChave, config.emailRemetente, rows[0]?.nome ?? 'Cursos');
} else if (config.producao) {
  console.warn('ATENÇÃO: EMAIL_MODO=log em produção. Os e-mails de "esqueci a senha" só aparecem no log.');
}

const app = criarApp(banco, {
  cookieSeguro: config.producao,
  confiarProxy: config.confiarProxy,
  urlPublica: config.urlPublica,
  correio,
  checarVazada: config.checarVazadas ? checarVazadaHibp : nuncaVazada,
  limiteLoginIp: config.limiteLoginIp,
});

const servidor = app.listen(config.porta, () => {
  console.log(`API em http://localhost:${config.porta}/api/saude`);
});

// Desligamento educado: termina as requisições em andamento e fecha o banco (deploy sem erro).
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => {
    servidor.close(() => void banco.fechar().finally(() => process.exit(0)));
  });
}
