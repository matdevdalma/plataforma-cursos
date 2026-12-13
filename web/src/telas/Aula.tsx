import { useEffect, useState } from 'react';
import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Player } from '../componentes/Player';
import { relogio } from '../formato';
import type { Aula as TAula, Curso } from '../tipos';
import { useCarregar } from '../usar-carregar';

export function Aula({ id }: { id: number }) {
  const avisar = useAvisar();
  const [aula, setAula] = useState<TAula | null>(null);
  const [bloqueio, setBloqueio] = useState<{ erro: string; slug?: string } | null>(null);
  const [aba, setAba] = useState<'sobre' | 'materiais'>('sobre');
  const [fimVideo, setFimVideo] = useState(false);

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
    await api.marcarConcluida(aula.id, nova);
    setAula({ ...aula, progresso: { ...aula.progresso, concluida: nova } });
    recarregar();
    if (nova) {
      avisar('Aula concluída! 🍣');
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
            aoConcluir={() => {
              setAula((a) => (a ? { ...a, progresso: { ...a.progresso, concluida: true } } : a));
              recarregar();
              avisar('Aula concluída! 🍣');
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
          <button className={`botao ${aula.progresso.concluida ? 'botao-feito' : 'botao-cheio'}`} onClick={() => void alternarConcluida()}>
            {aula.progresso.concluida ? '✓ Concluída' : 'Marcar como concluída'}
          </button>
        </div>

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
