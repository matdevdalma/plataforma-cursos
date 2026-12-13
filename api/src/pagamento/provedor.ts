/**
 * O que a plataforma precisa de um meio de pagamento. As rotas só conhecem esta interface:
 *  - "mercadopago": Checkout Pro de verdade (produção);
 *  - "simulado": checkout de mentira dentro do próprio site, para desenvolver e testar SEM
 *    credenciais. Passa pelo MESMO caminho do real (aviso → consulta → libera).
 */
export type StatusPagamento = 'aprovado' | 'pendente' | 'recusado' | 'cancelado' | 'reembolsado' | 'contestado';

export interface Pagamento {
  id: string;
  status: StatusPagamento;
  /** O código do nosso pedido (external_reference). */
  referencia: string;
  /** Valor pago, em centavos. Conferido contra o total do pedido. */
  valor_centavos: number;
  metodo: string;
}

export interface PedidoParaCheckout {
  codigo: string;
  titulo: string;
  total_centavos: number;
  nome: string;
  email: string;
}

export interface Provedor {
  nome: 'mercadopago' | 'simulado';
  /** Cria a cobrança e devolve o endereço para onde mandar o comprador. */
  criarCheckout(pedido: PedidoParaCheckout, urls: { retorno: string; aviso: string }): Promise<{ url: string }>;
  /** A fonte da verdade: nunca confiamos no corpo do aviso, sempre perguntamos ao provedor. */
  consultar(pagamentoId: string): Promise<Pagamento | null>;
  reembolsar(pagamentoId: string): Promise<void>;
}

/** Mapeia os status do Mercado Pago para os nossos. */
export function statusMercadoPago(s: string): StatusPagamento {
  switch (s) {
    case 'approved':
    case 'authorized':
      return 'aprovado';
    case 'pending':
    case 'in_process':
    case 'in_mediation':
      return 'pendente';
    case 'refunded':
      return 'reembolsado';
    case 'charged_back':
      return 'contestado';
    case 'cancelled':
      return 'cancelado';
    default:
      return 'recusado'; // rejected e qualquer coisa desconhecida: não libera
  }
}
