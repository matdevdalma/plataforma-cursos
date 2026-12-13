import type { CookieOptions, NextFunction, Request, Response } from 'express';
import type { Banco } from '../banco.js';
import { ErroHttp } from '../erros.js';
import { DURACAO_SESSAO_MS, lerSessao, type UsuarioLogado } from './sessao.js';

/**
 * A sessão viaja num cookie:
 *  - httpOnly: o JavaScript da página não consegue ler. Se um dia entrar um script malicioso (XSS),
 *    ele não rouba o login. Por isso NÃO usamos localStorage para o token.
 *  - Secure: só vai por HTTPS.
 *  - SameSite=Lax: o navegador não manda o cookie em POST vindo de outro site (proteção contra CSRF).
 *  - Prefixo __Host-: o navegador exige Secure, Path=/ e nenhum Domain. Um subdomínio invadido
 *    não consegue plantar um cookie falso.
 * Em desenvolvimento (http://localhost) não dá para usar Secure, então o nome muda.
 */
export function opcoesCookie(seguro: boolean) {
  const nome = seguro ? '__Host-sessao' : 'sessao';
  const opcoes: CookieOptions = {
    httpOnly: true,
    secure: seguro,
    sameSite: 'lax',
    path: '/',
    maxAge: DURACAO_SESSAO_MS,
  };
  return { nome, opcoes };
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      usuario?: UsuarioLogado;
    }
  }
}

/** Lê o cookie (se houver) e coloca o usuário em res.locals.usuario. Não bloqueia ninguém. */
export function identificar(banco: Banco, nomeCookie: string, agora: () => Date) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token: unknown = req.cookies?.[nomeCookie];
    if (typeof token === 'string' && token.length > 20 && token.length < 100) {
      const usuario = await lerSessao(banco, token, agora());
      if (usuario) res.locals.usuario = usuario;
    }
    next();
  };
}

/** Usuário logado ou 401. Use dentro das rotas. */
export function usuarioDe(res: Response): UsuarioLogado {
  const u = res.locals.usuario;
  if (!u) throw new ErroHttp(401, 'Entre na sua conta para continuar.');
  return u;
}

export const exigirLogin = (_req: Request, res: Response, next: NextFunction) => {
  usuarioDe(res);
  next();
};

export function exigirPapel(...papeis: UsuarioLogado['papel'][]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const u = usuarioDe(res);
    if (!papeis.includes(u.papel)) throw new ErroHttp(403, 'Sem permissão.');
    next();
  };
}
