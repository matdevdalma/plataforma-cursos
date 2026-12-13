import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Senhas viram HASH com scrypt (já vem no Node, sem instalar nada).
 * Hash é de mão única: dá para conferir uma senha, mas não dá para "descriptografar".
 * Se o banco vazar, o atacante não tem as senhas, e o scrypt é lento de propósito
 * para tornar caro testar milhões de palpites. O "sal" aleatório faz duas senhas
 * iguais gerarem hashes diferentes.
 *
 * Formato guardado: scrypt$<sal em base64>$<hash em base64>
 */
function calcular(senha: string, sal: Buffer, tamanho: number): Promise<Buffer> {
  return new Promise((ok, falha) =>
    scrypt(senha.normalize('NFKC'), sal, tamanho, (erro, chave) => (erro ? falha(erro) : ok(chave))),
  );
}

export async function gerarHash(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await calcular(senha, sal, 64);
  return `scrypt$${sal.toString('base64')}$${hash.toString('base64')}`;
}

export async function conferirSenha(senha: string, guardado: string): Promise<boolean> {
  const [algoritmo, sal, hash] = guardado.split('$');
  if (algoritmo !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64');
  const calculado = await calcular(senha, Buffer.from(sal, 'base64'), esperado.length);
  // timingSafeEqual leva o mesmo tempo acertando ou errando: não dá pistas pelo tempo de resposta.
  return timingSafeEqual(calculado, esperado);
}

/** Senha aleatória legível (sem 0/O, 1/l) para o primeiro acesso de um cliente novo. */
export function gerarSenhaAleatoria(tamanho = 12): string {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(tamanho), (b) => letras[b % letras.length]).join('');
}
