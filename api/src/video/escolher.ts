import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { armazenamentoLocal, armazenamentoR2, pastaVideosPadrao, type Armazenamento } from './armazenamento.js';

/** Monta o armazenamento a partir das variáveis de ambiente (servidor e comandos). */
export function armazenamentoDaConfig(): Armazenamento {
  if (config.armazenamento === 'r2') {
    const { conta, bucket, chaveId, segredo } = config.r2;
    if (!conta || !bucket || !chaveId || !segredo) {
      throw new Error('ARMAZENAMENTO=r2 precisa de R2_CONTA, R2_BUCKET, R2_CHAVE_ID e R2_CHAVE_SEGREDO.');
    }
    return armazenamentoR2({ conta, bucket, credenciais: { chaveId, segredo, regiao: 'auto' } });
  }
  let segredo = config.midiaSegredo;
  if (!segredo) {
    if (config.producao) throw new Error('Com ARMAZENAMENTO=local em produção, MIDIA_SEGREDO é obrigatório.');
    segredo = randomBytes(32).toString('hex'); // dev: links valem até reiniciar
  }
  return armazenamentoLocal(config.pastaVideos || pastaVideosPadrao(), segredo);
}
