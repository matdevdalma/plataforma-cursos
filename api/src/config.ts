// Lê o arquivo .env (se existir) para process.env.
try {
  process.loadEnvFile();
} catch {
  // sem .env: segue com as variáveis do sistema (é assim no Render, por exemplo)
}

export const config = {
  porta: Number(process.env.PORT ?? process.env.PORTA ?? 3333), // o Render manda PORT
  producao: process.env.NODE_ENV === 'production',
  bancoUrl: process.env.DATABASE_URL ?? '',
  /**
   * Endereço público do site, sem barra no fim (ex.: https://cursos.chefdalma.com.br).
   * Usado nos links dos e-mails e para conferir a origem das requisições (proteção contra CSRF).
   */
  urlPublica: (process.env.URL_PUBLICA ?? 'http://localhost:5173').replace(/\/$/, ''),
  /** 1 = a API está atrás de um proxy (Render, Nginx): o IP real do cliente vem do cabeçalho. */
  confiarProxy: process.env.CONFIAR_PROXY === '1',
  /** 1 = cria/atualiza o curso de demonstração ao iniciar (vitrine). */
  criarDemo: process.env.CRIAR_DEMO === '1',
  /** "log" (escreve o e-mail no terminal) ou "brevo" (envia de verdade; precisa de BREVO_CHAVE). */
  emailModo: process.env.EMAIL_MODO ?? 'log',
  brevoChave: process.env.BREVO_CHAVE ?? '',
  emailRemetente: process.env.EMAIL_REMETENTE ?? 'nao-responda@exemplo.com',
  /**
   * Tentativas de login/cadastro/esqueci por IP a cada 15 min. Em produção, 30.
   * Em desenvolvimento é alto para os testes no navegador não se trancarem.
   */
  limiteLoginIp: Number(process.env.LIMITE_LOGIN_IP ?? (process.env.NODE_ENV === 'production' ? 30 : 1000)),
  /**
   * Onde ficam os vídeos: "local" (pasta api/videos, para desenvolvimento) ou "r2"
   * (Cloudflare R2, produção). No R2, o bucket é PRIVADO e precisa de CORS liberando
   * GET para a URL_PUBLICA (veja o README).
   */
  armazenamento: process.env.ARMAZENAMENTO ?? 'local',
  pastaVideos: process.env.PASTA_VIDEOS ?? '',
  /** Assina os links da pasta local. Em produção com "local": obrigatório. */
  midiaSegredo: process.env.MIDIA_SEGREDO ?? '',
  r2: {
    conta: process.env.R2_CONTA ?? '',
    bucket: process.env.R2_BUCKET ?? '',
    chaveId: process.env.R2_CHAVE_ID ?? '',
    segredo: process.env.R2_CHAVE_SEGREDO ?? '',
  },
  /**
   * Pagamento: "simulado" (checkout de teste dentro do site, sem credenciais) ou "mercadopago".
   * Em produção o padrão é "mercadopago" e o simulado é recusado (qualquer um "pagaria" clicando),
   * a não ser com PAGAMENTO_SIMULADO_EM_PRODUCAO=1: só para o CI e para uma vitrine de demonstração
   * (site de portfólio, sem venda de verdade).
   */
  pagamentoModo: process.env.PAGAMENTO_MODO ?? (process.env.NODE_ENV === 'production' ? 'mercadopago' : 'simulado'),
  simuladoEmProducao: process.env.PAGAMENTO_SIMULADO_EM_PRODUCAO === '1',
  /** Mercado Pago → Suas integrações → Credenciais de produção (ou de teste) → Access Token. SECRETO. */
  mpAccessToken: process.env.MP_ACCESS_TOKEN ?? '',
  /** Mercado Pago → Webhooks → "Assinatura secreta". Confere que o aviso veio mesmo do MP. */
  mpSegredoAviso: process.env.MP_WEBHOOK_SEGREDO ?? '',
  /** 0 desliga a consulta de senhas vazadas (ex.: servidor sem internet). */
  checarVazadas: process.env.CHECAR_SENHAS_VAZADAS !== '0',
};
