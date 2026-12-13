import type { ErrorRequestHandler } from 'express';
import { z, ZodError } from 'zod';

// Mensagens de validação em português.
z.config(z.locales.ptBR());

/** Erro "esperado", com status HTTP. Lance de qualquer rota: o tratador abaixo responde. */
export class ErroHttp extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const naoEncontrado = (o = 'Registro') => new ErroHttp(404, `${o} não encontrado`);

/**
 * Último middleware do app: transforma qualquer erro numa resposta JSON.
 * O Express 5 já manda para cá os erros de funções async (não precisa de try/catch nas rotas).
 */
export const tratarErro: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      erro: 'Dados inválidos',
      detalhes: err.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message })),
    });
    return;
  }
  if (err instanceof ErroHttp) {
    // Alguns erros levam uma lista (ex.: o que falta numa senha fraca).
    const extra = {
      ...('problemas' in err ? { problemas: err.problemas } : {}),
      ...('motivo' in err ? { motivo: err.motivo } : {}),
    };
    res.status(err.status).json({ erro: err.message, ...extra });
    return;
  }

  const e = err as { code?: string; type?: string };
  // Códigos de erro do PostgreSQL que viram respostas amigáveis.
  if (e.code === '23505') {
    res.status(409).json({ erro: 'Já existe um cadastro com esse valor.' });
    return;
  }
  if (e.code === '23503') {
    res.status(409).json({ erro: 'Registro ligado a outro que não existe (ou que ainda está em uso).' });
    return;
  }
  if (e.type === 'entity.parse.failed') {
    res.status(400).json({ erro: 'JSON inválido' });
    return;
  }
  if (e.type === 'entity.too.large') {
    res.status(413).json({ erro: 'Requisição grande demais' });
    return;
  }

  // Erro inesperado: registra tudo no log, mas não mostra detalhes ao cliente
  // (detalhes internos ajudam quem quer atacar). Num produto real: Sentry ou similar aqui.
  console.error(err);
  res.status(500).json({ erro: 'Erro interno' });
};
