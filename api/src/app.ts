import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import type { Banco } from './banco.js';
import { correioLog, type Correio } from './email.js';
import { tratarErro } from './erros.js';
import { rotasAdmin } from './rotas/admin.js';
import { rotasAuth } from './rotas/auth.js';
import { rotasCursos } from './rotas/cursos.js';
import { exigirLogin, identificar, opcoesCookie } from './seguranca/autenticar.js';
import { nuncaVazada, type ChecarVazada } from './seguranca/forca-senha.js';
import { conferirOrigem } from './seguranca/origem.js';
import { rotasPlayer } from './rotas/player.js';
import { rotasComentarios } from './rotas/comentarios.js';
import { rotasComunidade } from './rotas/comunidade.js';
import { rotasEstudo } from './rotas/estudo.js';
import { rotasRanking } from './rotas/ranking.js';
import { rotasAdminVendas } from './rotas/admin-vendas.js';
import { rotasCertificados } from './rotas/certificados.js';
import { rotasPrivacidade } from './rotas/privacidade.js';
import { rotasQuiz } from './rotas/quiz.js';
import { rotasVendas } from './rotas/vendas.js';
import type { Provedor } from './pagamento/provedor.js';
import { pagamentoSimulado } from './pagamento/simulado.js';
import { armazenamentoLocal, type Armazenamento } from './video/armazenamento.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export interface OpcoesApp {
  /** Relógio injetável: nos testes o "agora" é fixo. */
  agora?: () => Date;
  /** true em produção (HTTPS): cookie Secure com prefixo __Host-. */
  cookieSeguro?: boolean;
  confiarProxy?: boolean;
  urlPublica?: string;
  correio?: Correio;
  checarVazada?: ChecarVazada;
  limiteLoginIp?: number;
  /** Pasta do site já compilado (web/dist). Em produção a API serve o site: uma origem só. */
  pastaSite?: string;
  /** Onde estão os vídeos. Padrão: pasta temporária (testes). */
  armazenamento?: Armazenamento;
  /** Meio de pagamento. Padrão: simulado (sem credenciais). */
  pagamento?: Provedor;
  /** Assinatura secreta dos avisos (webhooks) do Mercado Pago. */
  segredoAvisoMp?: string;
}

/**
 * Monta a API. Recebe o banco e as dependências de fora: o servidor passa o PostgreSQL e o
 * e-mail de verdade; os testes passam banco em memória, relógio fixo e correio falso.
 *
 * Mapa:
 *   GET  /api/saude
 *   /api/auth/...    cadastro, login, sair, eu, esqueci/redefinir senha, aparelhos
 *   /api/...         config, vitrine de cursos, curso, aula, progresso
 *   /api/admin/...   painel do criador (só admin)
 *   comentários, comunidade, moderação, anotações, avaliações, ranking e perfil (fase 3)
 *   vendas, checkout, aviso do Mercado Pago, certificado, quiz, LGPD (fase 4)
 */
export function criarApp(banco: Banco, op: OpcoesApp = {}) {
  const app = express();
  const agora = op.agora ?? (() => new Date());
  const urlPublica = op.urlPublica ?? 'http://localhost:5173';
  const correio = op.correio ?? correioLog;
  const pagamento = op.pagamento ?? pagamentoSimulado(urlPublica);
  const armazenamento = op.armazenamento ?? armazenamentoLocal(join(tmpdir(), 'videos-teste'), randomBytes(32).toString('hex'));

  // Atrás de um proxy (Render) o IP do cliente vem no X-Forwarded-For. Sem isso o limite
  // de tentativas contaria todo mundo como um IP só.
  if (op.confiarProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Só scripts do próprio site. Mesmo se alguém conseguir injetar HTML, o script não roda.
          'script-src': ["'self'"],
          'img-src': ["'self'", 'data:', 'https:'],
          'frame-ancestors': ["'none'"], // ninguém coloca a plataforma num iframe (clickjacking)
          // O player (hls.js) monta o vídeo em memória (blob:) e baixa os pedaços do R2.
          'media-src': ["'self'", 'blob:'],
          'worker-src': ["'self'", 'blob:'],
          'connect-src': ["'self'", ...(armazenamento.origemExterna ? [armazenamento.origemExterna] : [])],
        },
      },
    }),
  );
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());

  const { nome: nomeCookie } = opcoesCookie(op.cookieSeguro ?? false);
  const api = express.Router();
  api.use(conferirOrigem([urlPublica]));
  api.use(identificar(banco, nomeCookie, agora));
  // Respostas da API nunca ficam em cache (dados pessoais, progresso).
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  api.get('/saude', async (_req, res) => {
    await banco.query('SELECT 1');
    res.json({ ok: true });
  });
  api.use(
    '/auth',
    rotasAuth(banco, {
      agora,
      cookieSeguro: op.cookieSeguro ?? false,
      correio,
      checarVazada: op.checarVazada ?? nuncaVazada,
      urlPublica,
      limiteLoginIp: op.limiteLoginIp ?? 30,
    }),
  );
  api.use('/admin', exigirLogin, rotasAdmin(banco, { agora }));
  api.use('/admin', exigirLogin, rotasAdminVendas(banco, { agora, provedor: pagamento, correio, urlPublica }));
  api.use(rotasVendas(banco, { agora, correio, urlPublica, provedor: pagamento, segredoAviso: op.segredoAvisoMp ?? '' }));
  api.use(rotasCertificados(banco, { agora, urlPublica }));
  api.use(rotasQuiz(banco, { agora }));
  api.use(rotasPrivacidade(banco, { agora, cookieSeguro: op.cookieSeguro ?? false }));
  api.use(rotasPlayer(banco, { agora, armazenamento }));
  api.use(rotasComentarios(banco, { agora }));
  api.use(rotasComunidade(banco, { agora, armazenamento }));
  api.use(rotasEstudo(banco, { agora }));
  api.use(rotasRanking(banco, { agora }));
  // Armazenamento local: os pedaços do vídeo saem daqui, com link assinado que expira.
  if ('conferir' in armazenamento) {
    const local = armazenamento as ReturnType<typeof armazenamentoLocal>;
    api.get('/midia/*caminho', (req, res) => {
      const caminho = (req.params as { caminho: string[] }).caminho.join('/');
      const arquivo = local.conferir(caminho, String(req.query.exp ?? ''), String(req.query.sig ?? ''), agora());
      if (!arquivo) return void res.status(403).json({ erro: 'Link inválido ou vencido.' });
      // Os pedaços são criptografados e o link expira: pode ficar no cache do navegador.
      res.set('Cache-Control', 'private, max-age=3600');
      res.type(caminho.endsWith('.jpg') ? 'image/jpeg' : 'video/mp2t').sendFile(arquivo);
    });
  }
  api.use(rotasCursos(banco, { agora }));
  api.use((_req, res) => {
    res.status(404).json({ erro: 'Rota não encontrada' });
  });
  app.use('/api', api);

  // Site (React já compilado). As rotas do site usam # (ex.: /#/aula/3), então basta o index.html.
  const pasta = op.pastaSite ?? fileURLToPath(new URL('../../web/dist/', import.meta.url));
  if (existsSync(pasta)) {
    app.use(express.static(pasta, { index: 'index.html', maxAge: '1h' }));
  }

  app.use(tratarErro);
  return app;
}
