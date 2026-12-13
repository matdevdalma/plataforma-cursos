import { useEffect, useState } from 'react';

/**
 * Medidor de força ao digitar. Usa a MESMA biblioteca do servidor (zxcvbn), então o que
 * aparece verde aqui passa lá. O servidor ainda confere de novo (e checa vazamentos):
 * o navegador ajuda, mas quem decide é sempre a API.
 *
 * A biblioteca e os dicionários (~800 KB) só são baixados quando a pessoa abre uma tela
 * com senha nova (import dinâmico), não pesam no resto do site.
 */
type Avaliar = (senha: string, dados: string[]) => { score: number; feedback: { warning: string | null; suggestions: string[] } };
let carregando: Promise<Avaliar> | null = null;

function carregarZxcvbn() {
  carregando ??= Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-pt-br'),
  ]).then(([core, comum, pt]) => {
    const z = new core.ZxcvbnFactory({
      translations: pt.translations,
      graphs: comum.adjacencyGraphs,
      dictionary: { ...comum.dictionary, ...pt.dictionary },
    });
    return (senha: string, dados: string[]) => z.check(senha, dados);
  });
  return carregando;
}

const NOMES = ['Muito fraca', 'Fraca', 'Razoável', 'Forte', 'Muito forte'];
export const SENHA_MIN = 10;

export function MedidorSenha({ senha, dadosPessoais }: { senha: string; dadosPessoais: string[] }) {
  const [avaliar, setAvaliar] = useState<Avaliar | null>(null);
  useEffect(() => {
    void carregarZxcvbn().then((f) => setAvaliar(() => f));
  }, []);

  if (!senha) return <p className="dica">Mínimo de {SENHA_MIN} caracteres. Dica: junte 3 ou 4 palavras aleatórias, como <em>gengibre-rosa-na-mesa</em>.</p>;
  if (!avaliar) return <p className="dica">Avaliando…</p>;

  const palavras = dadosPessoais.flatMap((d) => d.toLowerCase().split(/[\s@._-]+/)).filter((p) => p.length >= 3);
  const r = avaliar(senha, palavras);
  const curta = senha.length < SENHA_MIN;
  const nota = curta ? Math.min(r.score, 1) : r.score;
  const mensagens = [curta ? `Faltam ${SENHA_MIN - senha.length} caracteres.` : null, r.feedback.warning, ...r.feedback.suggestions].filter(Boolean);

  return (
    <div className="medidor" data-nota={nota} aria-live="polite">
      <div className="medidor-barra">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i < nota ? 'cheia' : ''} />
        ))}
      </div>
      <p className="medidor-nome">{NOMES[nota]}</p>
      {nota < 3 && mensagens.length > 0 && (
        <ul className="medidor-dicas">
          {mensagens.slice(0, 3).map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** true quando o medidor considera a senha boa o bastante para tentar enviar. */
export async function senhaParecForte(senha: string, dados: string[]) {
  if (senha.length < SENHA_MIN) return false;
  const avaliar = await carregarZxcvbn();
  return avaliar(senha, dados.flatMap((d) => d.toLowerCase().split(/[\s@._-]+/)).filter((p) => p.length >= 3)).score >= 3;
}
