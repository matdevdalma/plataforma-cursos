import { criarApp } from './app.js';
import { bancoPostgres, type Banco } from './banco.js';
import { config } from './config.js';
import { cadastrarDemo, DEMO } from './demo.js';
import { correioBrevo, correioLog } from './email.js';
import { migrar } from './migrar.js';
import { checarVazadaHibp, nuncaVazada } from './seguranca/forca-senha.js';
import { anexarVideoDemo } from './video/demo.js';
import { armazenamentoDaConfig } from './video/escolher.js';
import { mercadoPago } from './pagamento/mercadopago.js';
import type { Provedor } from './pagamento/provedor.js';
import { pagamentoSimulado } from './pagamento/simulado.js';

const armazenamento = armazenamentoDaConfig();
let banco: Banco;
if (config.bancoUrl) {
  banco = bancoPostgres(config.bancoUrl);
  await migrar(banco);
  if (config.criarDemo) {
    await cadastrarDemo(banco);
    if (config.armazenamento === 'local') await anexarVideoDemo(banco);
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
  if (await anexarVideoDemo(banco)) console.log('Vídeo de demonstração ligado às 3 primeiras aulas.');
  else console.log('Sem vídeo de demonstração. Para gerar: npm run video:demo -w api');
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

// Pagamento: Mercado Pago de verdade, ou o simulado (desenvolvimento, sem credenciais).
let pagamento: Provedor;
if (config.pagamentoModo === 'mercadopago') {
  if (!config.mpAccessToken || !config.mpSegredoAviso) {
    throw new Error('PAGAMENTO_MODO=mercadopago precisa de MP_ACCESS_TOKEN e MP_WEBHOOK_SEGREDO (veja o README).');
  }
  const { rows } = await banco.query<{ nome: string }>('SELECT nome FROM config');
  pagamento = mercadoPago({ token: config.mpAccessToken, descricaoFatura: rows[0]?.nome });
} else if (config.pagamentoModo === 'simulado') {
  if (config.producao && !config.simuladoEmProducao) {
    throw new Error('Pagamento simulado em produção liberaria cursos de graça. Configure PAGAMENTO_MODO=mercadopago.');
  }
  pagamento = pagamentoSimulado(config.urlPublica);
  console.log('Pagamento SIMULADO: o checkout é de teste (nenhum dinheiro de verdade).');
} else {
  throw new Error(`PAGAMENTO_MODO desconhecido: ${config.pagamentoModo}`);
}

const app = criarApp(banco, {
  pagamento,
  segredoAvisoMp: config.mpSegredoAviso,
  cookieSeguro: config.producao,
  confiarProxy: config.confiarProxy,
  urlPublica: config.urlPublica,
  correio,
  checarVazada: config.checarVazadas ? checarVazadaHibp : nuncaVazada,
  armazenamento,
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
