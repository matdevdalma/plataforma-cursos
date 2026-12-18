import { useState } from 'react';
import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { maisPontos } from '../formato';
import type { ResultadoQuiz } from '../tipos';
import { useCarregar } from '../usar-carregar';

/** #/quiz/:moduloId: perguntas do fim do módulo. O gabarito só vem depois de responder. */
export function Quiz({ moduloId }: { moduloId: number }) {
  const avisar = useAvisar();
  const { dados: q, erro } = useCarregar(() => api.quiz(moduloId), [moduloId]);
  const [respostas, setRespostas] = useState<(number | null)[]>([]);
  const [resultado, setResultado] = useState<ResultadoQuiz | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (erro) return <main className="pagina pagina-estreita"><p className="erro">{erro}</p></main>;
  if (!q) return <main className="pagina"><div className="esqueleto" /></main>;

  const marcadas = q.perguntas.map((_, i) => respostas[i] ?? null);
  const completas = marcadas.every((r) => r !== null);

  async function enviar() {
    setEnviando(true);
    try {
      const r = await api.responderQuiz(moduloId, marcadas as number[]);
      setResultado(r);
      if (r.aprovado) avisar(`Mandou bem!${maisPontos(r.pontos)}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      avisar((e as ErroApi).message, 'erro');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="pagina pagina-estreita">
      <a href={`#/curso/${q.modulo.curso_slug}`} className="voltar">← Voltar ao curso</a>
      <h1 className="revelar">Quiz: {q.modulo.titulo}</h1>
      <p className="dica revelar">
        {q.perguntas.length} perguntas · acerte {Math.round(q.minimo * 100)}% para passar
        {q.melhor && ` · seu melhor: ${q.melhor.acertos}/${q.melhor.total}`}
      </p>

      {resultado && (
        <section className={`quiz-resultado ${resultado.aprovado ? 'ok' : 'falha'} revelar`} role="status">
          <strong>
            {resultado.acertos}/{resultado.total}
          </strong>
          <span>{resultado.aprovado ? 'Aprovado! Módulo dominado.' : 'Quase lá. Revise as explicações e tente de novo.'}</span>
        </section>
      )}

      <ol className="quiz-perguntas">
        {q.perguntas.map((p, i) => {
          const c = resultado?.correcao[i];
          return (
            <li key={p.id} className="quiz-pergunta painel revelar">
              <fieldset disabled={!!resultado}>
                <legend>
                  <span className="quiz-num">{i + 1}</span> {p.enunciado}
                </legend>
                {p.opcoes.map((o, j) => {
                  const classe = c ? (j === c.correta ? ' certa' : marcadas[i] === j ? ' errada' : '') : '';
                  return (
                    <label key={j} className={`quiz-opcao${marcadas[i] === j ? ' marcada' : ''}${classe}`}>
                      <input
                        type="radio"
                        name={`p${p.id}`}
                        checked={marcadas[i] === j}
                        onChange={() =>
                          setRespostas(() => {
                            const n = [...marcadas];
                            n[i] = j;
                            return n;
                          })
                        }
                      />
                      <span>{o}</span>
                    </label>
                  );
                })}
              </fieldset>
              {c && c.explicacao && <p className="quiz-explicacao">{c.acertou ? '✓' : '✕'} {c.explicacao}</p>}
            </li>
          );
        })}
      </ol>

      {resultado ? (
        <div className="linha">
          <a className="botao botao-cheio" href={`#/curso/${q.modulo.curso_slug}`}>
            Voltar ao curso
          </a>
          {!resultado.aprovado && (
            <button
              className="botao"
              onClick={() => {
                setResultado(null);
                setRespostas([]);
              }}
            >
              Tentar de novo
            </button>
          )}
        </div>
      ) : (
        <button className="botao botao-cheio botao-grande" disabled={!completas || enviando} onClick={() => void enviar()}>
          {completas ? 'Ver resultado' : `Responda as ${q.perguntas.length} perguntas`}
        </button>
      )}
    </main>
  );
}
