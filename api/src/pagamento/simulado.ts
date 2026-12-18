import { randomInt } from 'node:crypto';
import type { Pagamento, Provedor, StatusPagamento } from './provedor.js';

/**
 * Pagamento SIMULADO: para desenvolver, testar e demonstrar sem conta no Mercado Pago.
 * O "checkout" é uma página do próprio site (#/pagamento-simulado/:codigo) com os botões
 * "Pix aprovado", "Cartão aprovado" e "Cartão recusado". O resultado passa pelo MESMO
 * processamento do Mercado Pago (consulta → confere valor → libera ou revoga).
 *
 * NUNCA em produção: qualquer um "pagaria" o curso clicando num botão.
 */
export function pagamentoSimulado(urlPublica: string): Provedor & {
  pagar(referencia: string, valor_centavos: number, resultado: 'pix' | 'cartao' | 'recusado'): Pagamento;
  mudar(id: string, status: StatusPagamento): void;
} {
  const pagamentos = new Map<string, Pagamento>();
  return {
    nome: 'simulado',
    async criarCheckout(pedido) {
      return { url: `${urlPublica}/#/pagamento-simulado/${pedido.codigo}` };
    },
    async consultar(id) {
      return pagamentos.get(id) ?? null;
    },
    async reembolsar(id) {
      const p = pagamentos.get(id);
      if (!p) throw new Error('Pagamento simulado não existe.');
      p.status = 'reembolsado';
    },
    pagar(referencia, valor_centavos, resultado) {
      const p: Pagamento = {
        id: `sim${Date.now()}${randomInt(1000, 9999)}`,
        status: resultado === 'recusado' ? 'recusado' : 'aprovado',
        referencia,
        valor_centavos,
        metodo: resultado === 'pix' ? 'pix' : 'credit_card',
      };
      pagamentos.set(p.id, p);
      return p;
    },
    /** Testes: simula estorno/contestação feitos do lado do provedor. */
    mudar(id, status) {
      const p = pagamentos.get(id);
      if (p) p.status = status;
    },
  };
}
