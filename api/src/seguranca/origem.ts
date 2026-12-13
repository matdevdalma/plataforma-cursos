import type { NextFunction, Request, Response } from 'express';
import { ErroHttp } from '../erros.js';

/**
 * Segunda camada contra CSRF (a primeira é o cookie SameSite=Lax).
 * CSRF = outro site faz o navegador do aluno enviar um pedido para cá usando o cookie dele.
 * Todo navegador moderno manda o cabeçalho Origin em POST/PUT/PATCH/DELETE. Se ele veio
 * e não é o nosso site, recusamos. Sem Origin (curl, testes, webhooks) passa: esses não
 * carregam o cookie de ninguém.
 */
export function conferirOrigem(permitidas: string[]) {
  const ok = new Set(permitidas);
  return (req: Request, _res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origem = req.get('origin');
    if (origem && !ok.has(origem)) throw new ErroHttp(403, 'Origem não permitida.');
    next();
  };
}
