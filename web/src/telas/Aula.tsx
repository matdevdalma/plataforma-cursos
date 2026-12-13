import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Comentarios } from '../componentes/Comentarios';
import { Player, type ControlePlayer } from '../componentes/Player';
import { EscolherEstrelas, Estrelas } from '../componentes/Social';
import { maisPontos, relogio } from '../formato';
import type { Aula as TAula, Curso } from '../tipos';
import { useCarregar } from '../usar-carregar';

type Aba = 'sobre' | 'materiais' | 'comentarios' | 'anotacoes';

export function Aula({ id }: { id: number }) {
  const avisar = useAvisar();
  const [aula, setAula] = useState<TAula | null>(null);
  const [bloqueio, setBloqueio] = useState<{ erro: string; slug?: string } | null>(null);
  const [aba, setAba] = useState<Aba>('sobre');
  const [fimVideo, setFimVideo] = useState(false);
  const controle = useRef<ControlePlayer | null>(null);

  useEffect(() => {
    let vivo = true;
    setAula(null);
    setBloqueio(null);
    setFimVideo(false);
    api
      .aula(id)
      .then((a) => vivo && setAula(a))
      .catch((e: ErroApi) => {
        if (!vivo) return;
        const curso = e.dados.curso as { slug: string } | undefined;
        setBloqueio({ erro: e.message, slug: curso?.slug });
      });
    return () => {
      vivo = false;
    };
  }, [id]);

  // A lista lateral usa a página do curso (que já traz o progresso de cada aula).
  const slug = aula?.curso.slug;
  const { dados: curso, recarregar } = useCarregar<Curso | undefined>(
    () => (slug ? api.curso(slug) : Promise.resolve(undefined)),
    [slug],
  );

  if (bloqueio) {
    return (
      <main className="pagina">
        <div className="bloqueio revelar visivel">
          <span className="bloqueio-icone" aria-hidden="true">🔒</span>
          <h1>{bloqueio.erro}</h1>
          {bloqueio.slug && (
            <a className="botao botao-cheio" href={`#/curso/${bloqueio.slug}`}>
              Ver o curso
            </a>
          )}
        </div>
      </main>
    );
  }
  if (!aula) return <main className="pagina"><div className="esqueleto esqueleto-video" /></main>;

  async function alternarConcluida() {
    if (!aula) return;
    const nova = !aula.progresso.concluida;
    let r;
    try {
      r = await api.marcarConcluida(aula.id, nova);
    } catch (e) {
      return avisar((e as ErroApi).message, 'erro');
    }
    setAula({ ...aula, progresso: { ...aula.progresso, concluida: nova }, avaliacao: { ...aula.avaliacao, pode: nova || aula.avaliacao.pode } });
    recarregar();
    if (nova) {
      avisar(`Aula concluída! 🍣${maisPontos(r.pontos)}`);
      if (aula.proxima_id) setTimeout(() => (window.location.hash = `/aula/${aula.proxima_id}`), 700);
    }
  }

  return (
    <main className="pagina pagina-aula">
      <div className="aula-principal">
        <a href={`#/curso/${aula.curso.slug}`} className="voltar">
          ← {aula.curso.titulo}
        </a>

        {aula.video ? (
          <Player
            key={aula.id}
            aulaId={aula.id}
            controle={controle}
            aoConcluir={(pontos) => {
              setAula((a) => (a ? { ...a, progresso: { ...a.progresso, concluida: true }, avaliacao: { ...a.avaliacao, pode: true } } : a));
              recarregar();
              avisar(`Aula concluída! 🍣${maisPontos(pontos)}`);
            }}
            aoTerminar={() => setFimVideo(true)}
          />
        ) : (
          <div className="player-provisorio">
            <div className="player-brilho" />
            <span className="player-icone" aria-hidden="true">▶</span>
            <p>O vídeo desta aula ainda não foi publicado.</p>
            <small>{relogio(aula.duracao_seg)}</small>
          </div>
        )}
        {fimVideo && aula.proxima_id && (
          <a className="proxima-faixa" href={`#/aula/${aula.proxima_id}`}>
            Próxima aula →
          </a>
        )}

        <div className="aula-cabeca">
          <div>
            <p className="sobretitulo">{aula.modulo_titulo}</p>
            <h1>{aula.titulo}</h1>
          </div>
          {aula.video ? (
            // Com vídeo, a aula conclui sozinha quando o servidor confirma 85% assistidos.
            <span className={`botao ${aula.progresso.concluida ? 'botao-feito' : 'botao-estado'}`} title="A aula conclui sozinha quando você assiste a 85% do vídeo.">
              {aula.progresso.concluida ? '✓ Concluída' : 'Assista para concluir'}
            </span>
          ) : (
            <button className={`botao ${aula.progresso.concluida ? 'botao-feito' : 'botao-cheio'}`} onClick={() => void alternarConcluida()}>
              {aula.progresso.concluida ? '✓ Concluída' : 'Marcar como concluída'}
            </button>
          )}
        </div>
        <AvaliarAula aula={aula} aoAvaliar={(avaliacao) => setAula({ ...aula, avaliacao })} />

        <nav className="aula-navegacao">
          {aula.anterior_id ? <a className="botao" href={`#/aula/${aula.anterior_id}`}>← Anterior</a> : <span />}
          {aula.proxima_id && <a className="botao" href={`#/aula/${aula.proxima_id}`}>Próxima →</a>}
        </nav>

        <div className="abas" role="tablist">
          <button role="tab" aria-selected={aba === 'sobre'} onClick={() => setAba('sobre')}>
            Sobre a aula
          </button>
          <button role="tab" aria-selected={aba === 'materiais'} onClick={() => setAba('materiais')}>
            Materiais {aula.materiais.length > 0 && <span className="contador">{aula.materiais.length}</span>}
          </button>
          <button role="tab" aria-selected={aba === 'comentarios'} onClick={() => setAba('comentarios')}>
            Comentários {aula.total_comentarios > 0 && <span className="contador">{aula.total_comentarios}</span>}
          </button>
          <button role="tab" aria-selected={aba === 'anotacoes'} onClick={() => setAba('anotacoes')}>
            Minhas anotações
          </button>
        </div>
        <div className="aba-conteudo" role="tabpanel">
          {aba === 'sobre' && <p className="texto-aula">{aula.descricao || 'Sem descrição.'}</p>}
          {aba === 'materiais' &&
            (aula.materiais.length ? (
              <ul className="materiais">
                {aula.materiais.map((m) => (
                  <li key={m.id}>
                    <a href={m.url} target="_blank" rel="noreferrer noopener">
                      📄 {m.titulo}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dica">Esta aula não tem material de apoio.</p>
            ))}
          {aba === 'comentarios' && (
            <Comentarios
              alvo={{ aula: aula.id }}
              carregar={() => api.comentarios(aula.id)}
              aoMudar={() =>
                void api.comentarios(aula.id).then((l) =>
                  setAula((a) => (a ? { ...a, total_comentarios: l.reduce((s, c) => s + (c.removido ? 0 : 1) + c.respostas.length, 0) } : a)),
                )
              }
            />
          )}
          {aba === 'anotacoes' && <Anotacoes aulaId={aula.id} comVideo={!!aula.video} controle={controle} />}
        </div>
      </div>

      <aside className="aula-lateral">
        <h2>Conteúdo do curso</h2>
        {curso?.modulos.map((m) => (
          <div key={m.id} className="lateral-modulo">
            <p>{m.titulo}</p>
            <ol>
              {m.aulas.map((a) => {
                const liberada = curso.tem_acesso || a.previa;
                return (
                  <li key={a.id}>
                    <a
                      href={liberada ? `#/aula/${a.id}` : undefined}
                      className={`${a.id === aula.id ? 'atual' : ''}${a.concluida ? ' feita' : ''}${liberada ? '' : ' trancada'}`}
                      aria-current={a.id === aula.id ? 'true' : undefined}
                    >
                      <span className="marcador" />
                      <span>{a.titulo}</span>
                      <small>{relogio(a.duracao_seg)}</small>
                    </a>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </aside>
    </main>
  );
}

function AvaliarAula({ aula, aoAvaliar }: { aula: TAula; aoAvaliar: (a: TAula['avaliacao']) => void }) {
  const avisar = useAvisar();
  const a = aula.avaliacao;
  return (
    <div className="avaliar-aula">
      {a.total > 0 && a.media !== null && (
        <span className="nota-media">
          <Estrelas valor={a.media} /> {a.media.toLocaleString('pt-BR')} <small>({a.total})</small>
        </span>
      )}
      {a.pode ? (
        <span className="nota-minha">
          {a.minha ? 'Sua nota:' : 'O que achou desta aula?'}
          <EscolherEstrelas
            valor={a.minha}
            aoEscolher={(n) =>
              void api.avaliarAula(aula.id, n).then(
                ({ pontos, ...nova }) => {
                  aoAvaliar(nova);
                  avisar(`Obrigado pela nota!${maisPontos(pontos)}`);
                },
                (e: ErroApi) => avisar(e.message, 'erro'),
              )
            }
          />
        </span>
      ) : (
        <small className="dica">Assista a pelo menos 30% para avaliar.</small>
      )}
    </div>
  );
}

/** Anotações com marca de tempo: "anotar aqui" pega o segundo atual; clicar no tempo volta para ele. */
function Anotacoes({ aulaId, comVideo, controle }: { aulaId: number; comVideo: boolean; controle: RefObject<ControlePlayer | null> }) {
  const avisar = useAvisar();
  const { dados: lista, recarregar } = useCarregar(() => api.anotacoes(aulaId), [aulaId]);
  const [texto, setTexto] = useState('');

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    try {
      await api.anotar(aulaId, controle.current?.tempo() ?? 0, texto.trim());
      setTexto('');
      recarregar();
    } catch (err) {
      avisar((err as ErroApi).message, 'erro');
    }
  }

  return (
    <div className="anotacoes">
      <p className="dica">Só você vê suas anotações.{comVideo && ' Elas guardam o momento do vídeo: clique no tempo para voltar até ele.'}</p>
      <form className="escrever" onSubmit={(e) => void salvar(e)}>
        <textarea
          aria-label="Nova anotação"
          placeholder={comVideo ? 'Anotar neste momento do vídeo…' : 'Escreva sua anotação…'}
          value={texto}
          maxLength={1000}
          rows={2}
          onChange={(e) => setTexto(e.target.value)}
        />
        <div className="escrever-rodape">
          <small>{comVideo ? 'O tempo atual do vídeo é salvo junto.' : ''}</small>
          <button className="botao botao-cheio botao-pequeno" disabled={!texto.trim()}>
            Salvar anotação
          </button>
        </div>
      </form>
      <ol className="lista-anotacoes">
        {lista?.map((n) => (
          <li key={n.id}>
            {comVideo ? (
              <button className="tempo" onClick={() => controle.current?.ir(n.segundo)} title="Ir para este momento">
                ▶ {relogio(n.segundo)}
              </button>
            ) : (
              <span className="tempo">📝</span>
            )}
            <p>{n.texto}</p>
            <button className="acao perigo" aria-label="Apagar anotação" onClick={() => void api.apagarAnotacao(n.id).then(recarregar)}>
              ✕
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
