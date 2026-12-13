/**
 * Envio de e-mail (por enquanto, só para "esqueci a senha").
 * As rotas recebem um Correio e não sabem COMO ele envia. Os testes usam o correio
 * de memória e conferem o que "foi enviado", sem mandar e-mail de verdade.
 */
export interface Email {
  para: string;
  assunto: string;
  texto: string;
}

export interface Correio {
  enviar(email: Email): Promise<void>;
}

/** Desenvolvimento: mostra o e-mail no terminal. */
export const correioLog: Correio = {
  async enviar(e) {
    console.log(`\n✉️  Para: ${e.para}\n   Assunto: ${e.assunto}\n   ${e.texto.replaceAll('\n', '\n   ')}\n`);
  },
};

/** Testes: guarda os e-mails numa lista. */
export function correioMemoria(): Correio & { enviados: Email[] } {
  const enviados: Email[] = [];
  return {
    enviados,
    async enviar(e) {
      enviados.push(e);
    },
  };
}

/**
 * Produção: Brevo (antigo Sendinblue), plano grátis de 300 e-mails/dia.
 * É só uma chamada HTTP, sem biblioteca.
 */
export function correioBrevo(chave: string, remetente: string, nomeRemetente: string): Correio {
  return {
    async enviar(e) {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': chave, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: remetente, name: nomeRemetente },
          to: [{ email: e.para }],
          subject: e.assunto,
          textContent: e.texto,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) throw new Error(`Brevo respondeu ${r.status}: ${await r.text()}`);
    },
  };
}
