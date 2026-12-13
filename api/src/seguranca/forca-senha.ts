import { createHash } from 'node:crypto';
import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import * as comum from '@zxcvbn-ts/language-common';
import * as ptBr from '@zxcvbn-ts/language-pt-br';

/**
 * "Senha forte" aqui não é a regra velha de "tem que ter maiúscula, número e símbolo".
 * Essa regra gera "Senha@123", que é das primeiras que um atacante testa.
 *
 * Usamos duas checagens que olham para o que importa, que é QUANTO TEMPO levaria para adivinhar:
 *  1. zxcvbn: estima quantos palpites seriam necessários. Ele conhece senhas comuns, nomes,
 *     palavras em português, datas, sequências (abcd, 1234), teclado (qwerty) e troca de letra
 *     por número (s3nh4). Nota de 0 a 4; exigimos 3 ou mais.
 *  2. Senhas vazadas: consulta a base do Have I Been Pwned (mais de 900 milhões de senhas que
 *     já apareceram em vazamentos). Se a senha está lá, ela entra em qualquer lista de ataque.
 *
 * É o que recomenda o NIST (SP 800-63B): tamanho mínimo, lista de bloqueio, sem regras de composição.
 */

export const SENHA_MIN = 10;
export const SENHA_MAX = 128; // limite para ninguém mandar 1 MB de senha e travar o scrypt
export const NOTA_MINIMA = 3;

const zxcvbn = new ZxcvbnFactory({
  translations: ptBr.translations,
  graphs: comum.adjacencyGraphs,
  dictionary: { ...comum.dictionary, ...ptBr.dictionary },
});

export interface AvaliacaoSenha {
  ok: boolean;
  nota: number;
  problemas: string[];
}

/**
 * @param dadosPessoais nome e e-mail da pessoa: senha que contém o próprio nome é fraca.
 */
export function avaliarSenha(senha: string, dadosPessoais: string[] = []): AvaliacaoSenha {
  const problemas: string[] = [];
  if (senha.length < SENHA_MIN) problemas.push(`Use pelo menos ${SENHA_MIN} caracteres.`);
  if (senha.length > SENHA_MAX) problemas.push(`Use no máximo ${SENHA_MAX} caracteres.`);

  // Partes do nome/e-mail viram palavras do dicionário só para esta checagem.
  const palavras = dadosPessoais.flatMap((d) => d.toLowerCase().split(/[\s@._-]+/)).filter((p) => p.length >= 3);
  const r = zxcvbn.check(senha.slice(0, SENHA_MAX), palavras);
  if (r.score < NOTA_MINIMA) {
    problemas.push(r.feedback.warning ?? 'Senha fácil de adivinhar.');
    problemas.push(...r.feedback.suggestions);
  }
  return { ok: problemas.length === 0, nota: r.score, problemas: [...new Set(problemas)] };
}

/** Devolve quantas vezes a senha apareceu em vazamentos (0 = nunca). */
export type ChecarVazada = (senha: string) => Promise<number>;

/**
 * Consulta o Have I Been Pwned SEM mandar a senha: técnica de "k-anonimato".
 * Calculamos o SHA-1 da senha e enviamos só os 5 primeiros caracteres do hash.
 * A API devolve todos os hashes que começam com esses 5 (centenas), e nós procuramos
 * o resto do hash aqui dentro. O serviço nunca sabe qual era a senha.
 *
 * Se a API estiver fora do ar, NÃO bloqueia o cadastro (devolve 0): a checagem é um reforço,
 * não pode derrubar o login de ninguém.
 */
export const checarVazadaHibp: ChecarVazada = async (senha) => {
  const sha1 = createHash('sha1').update(senha).digest('hex').toUpperCase();
  const prefixo = sha1.slice(0, 5);
  const sufixo = sha1.slice(5);
  try {
    const resposta = await fetch(`https://api.pwnedpasswords.com/range/${prefixo}`, {
      headers: { 'Add-Padding': 'true' }, // respostas do mesmo tamanho: nem o tamanho entrega algo
      signal: AbortSignal.timeout(2500),
    });
    if (!resposta.ok) return 0;
    for (const linha of (await resposta.text()).split('\n')) {
      const [hash, vezes] = linha.trim().split(':');
      if (hash === sufixo) return Number(vezes) || 0;
    }
    return 0;
  } catch {
    console.warn('Não consegui consultar senhas vazadas (HIBP). Seguindo sem essa checagem.');
    return 0;
  }
};

export const nuncaVazada: ChecarVazada = async () => 0;
