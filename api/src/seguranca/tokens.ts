import { createHash, randomBytes } from 'node:crypto';

/**
 * Token aleatório para cookie de sessão e link de "esqueci a senha".
 * 32 bytes = 256 bits: impossível de adivinhar. Vai em base64url (seguro em URL e cookie).
 */
export const novoToken = () => randomBytes(32).toString('base64url');

/**
 * No banco guardamos só o SHA-256 do token. Quem ler o banco (backup vazado, SQL injection)
 * não consegue usar as sessões. Aqui SHA-256 basta (não precisa de scrypt como a senha):
 * o token já é aleatório e longo, não dá para testar palpites.
 */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
