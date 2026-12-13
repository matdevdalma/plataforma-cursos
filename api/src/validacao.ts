import { z } from 'zod';
import { SENHA_MAX } from './seguranca/forca-senha.js';

// Formatos reaproveitados pelas rotas. Tudo que vem do cliente é validado antes de tocar no banco.

export const id = z.coerce.number().int().positive().max(2_147_483_647);

/** Guarda o e-mail sempre em minúsculas e sem espaços: "Ana@X.com " e "ana@x.com" são a mesma conta. */
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('E-mail inválido').max(254));

/** A força é conferida à parte (avaliarSenha); aqui só o formato. */
export const senha = z.string().min(1, 'Informe a senha').max(SENHA_MAX);

export const nome = z.string().trim().min(2, 'Nome muito curto').max(80);

/** CPF: guarda só os números e confere os dígitos verificadores. */
export const cpf = z
  .string()
  .transform((t) => t.replace(/\D/g, ''))
  .refine(cpfValido, 'CPF inválido');

export function cpfValido(c: string): boolean {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false; // 111.111.111-11 passa na conta, mas não existe
  const digito = (n: number) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === Number(c[9]) && digito(10) === Number(c[10]);
}

export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use só letras minúsculas, números e hífen (ex.: sushi-em-casa)')
  .max(60);

export const url = z.url({ protocol: /^https?$/, error: 'Link inválido (comece com https://)' }).max(500);

/** Lê o :id da URL (lança 400 se não for um número válido). */
export const lerId = (valor: unknown) => id.parse(valor);
