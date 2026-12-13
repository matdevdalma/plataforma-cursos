import { useState, type FormEvent } from 'react';
import { api, ErroApi } from '../api';
import { Anel } from '../componentes/Anel';
import { useAvisar } from '../componentes/Avisos';
import { Capa } from '../componentes/Capa';
import { EscolherEstrelas, Estrelas } from '../componentes/Social';
import { duracao, haQuanto, maisPontos, relogio, reais } from '../formato';
import { useSessao } from '../sessao';
import type { Curso as TCurso } from '../tipos';
import { useCarregar } from '../usar-carregar';

export function Curso({ slug }: { slug: string }) {
  const { dados: curso, erro, recarregar } = useCarregar(() => api.curso(slug), [slug]);
  if (erro) return <main className="pagina"><p className="erro">{erro}</p></main>;
  if (!curso) return <main className="pagina"><div className="esqueleto" /></main>;
  return <CursoConteudo curso={curso} recarregar={recarregar} />;
}

function CursoConteudo({ curso, recarregar }: { curso: TCurso; recarregar: () => void }) {
  const aulas = curso.modulos.flatMap((m) => m.aulas);
  const feitas = aulas.filter((a) => a.concluida).length;
  const total = aulas.reduce((s, a) => s + a.duracao_seg, 0);
  const proxima = aulas.find((a) => !a.concluida) ?? aulas[0];
  // Abre o módulo onde o aluno está; os outros ficam fechados.
  const moduloAtual = curso.modulos.find((m) => m.aulas.some((a) => a.id === proxima?.id))?.id;
  const [abertos, setAbertos] = useState<Set<number>>(new Set(moduloAtual ? [moduloAtual] : []));
  const alternar = (id: number) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <main className="pagina">
      <section className="curso-topo revelar">
        <div className="curso-capa">
          <Capa slug={curso.slug} titulo={curso.titulo} url={curso.capa_url} />
        </div>
        <div className="curso-info">
          <a href="#/" className="voltar">← Meus cursos</a>
          <h1>{curso.titulo}</h1>
          <p className="curso-sub">{curso.subtitulo}</p>
          <p className="curso-meta">
            {curso.modulos.length} módulos · {aulas.length} aulas · {duracao(total)}
            {curso.avaliacoes.media !== null && (
              <a href="#avaliacoes" className="curso-nota" onClick={(e) => { e.preventDefault(); document.getElementById('avaliacoes')?.scrollIntoView({ behavior: 'smooth' }); }}>
                <Estrelas valor={curso.avaliacoes.media} tamanho={14} /> {curso.avaliacoes.media.toLocaleString('pt-BR')} ({curso.avaliacoes.total})
              </a>
            )}
          </p>
          {curso.tem_acesso ? (
            <div className="curso-acoes">
              {proxima && (
                <a className="botao botao-cheio" href={`#/aula/${proxima.id}`}>
                  ▶ {feitas === 0 ? 'Começar o curso' : feitas === aulas.length ? 'Rever do início' : 'Continuar'}
                </a>
              )}
              <Anel valor={aulas.length ? feitas / aulas.length : 0} />
              {feitas === aulas.length && aulas.length > 0 && (
                <a className="botao botao-certificado" href={`/api/cursos/${curso.slug}/certificado`} download>
                  📜 Baixar certificado
                </a>
              )}
            </div>
          ) : (
            <div className="curso-acoes">
              <strong className="preco preco-grande">{reais(curso.preco_centavos)}</strong>
              <a className="botao botao-cheio" href={`#/comprar/${curso.slug}`}>
                Quero este curso
              </a>
            </div>
          )}
        </div>
      </section>

      {curso.descricao && <p className="curso-descricao revelar">{curso.descricao}</p>}

      <section className="modulos">
        {curso.modulos.map((m, i) => {
          const aberto = abertos.has(m.id);
          const feitasM = m.aulas.filter((a) => a.concluida).length;
          return (
            <div key={m.id} className={`modulo revelar${aberto ? ' aberto' : ''}`} style={{ transitionDelay: `${i * 60}ms` }}>
              <button className="modulo-cabeca" aria-expanded={aberto} onClick={() => alternar(m.id)}>
                <span className="modulo-num">{String(i + 1).padStart(2, '0')}</span>
                <span className="modulo-titulo">{m.titulo}</span>
                <span className="modulo-conta">
                  {m.libera_em ? '🔒' : `${feitasM}/${m.aulas.length}`}
                </span>
                <span className="seta" aria-hidden="true" />
              </button>
              <ol className="modulo-aulas">
                {m.libera_em && (
                  <li className="modulo-aviso">
                    🔒 Este módulo libera em {new Date(m.libera_em).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' })}. Aproveite para
                    praticar o que já viu!
                  </li>
                )}
                {m.aulas.map((a) => {
                  const liberada = (curso.tem_acesso && !m.libera_em) || a.previa;
                  return (
                    <li key={a.id}>
                      <a
                        href={liberada ? `#/aula/${a.id}` : undefined}
                        className={`${a.concluida ? 'feita' : ''}${liberada ? '' : ' trancada'}`}
                        aria-disabled={!liberada}
                      >
                        <span className="marcador" aria-label={a.concluida ? 'Concluída' : 'Pendente'} />
                        <span className="aula-titulo">{a.titulo}</span>
                        {a.previa && !curso.tem_acesso && <span className="etiqueta">Grátis</span>}
                        <span className="aula-dur">{relogio(a.duracao_seg)}</span>
                      </a>
                    </li>
                  );
                })}
                {curso.tem_acesso && m.perguntas > 0 && !m.libera_em && (
                  <li className="modulo-quiz">
                    <a href={`#/quiz/${m.id}`} className={m.quiz_ok ? 'feita' : ''}>
                      <span className="marcador" aria-hidden="true" />
                      <span className="aula-titulo">🧠 Quiz do módulo ({m.perguntas} perguntas)</span>
                      <span className="etiqueta">{m.quiz_ok ? 'Aprovado' : '+30 pontos'}</span>
                    </a>
                  </li>
                )}
              </ol>
            </div>
          );
        })}
      </section>

      <AvaliacoesCurso curso={curso} recarregar={recarregar} />
    </main>
  );
}

/** Prova social: nota média, depoimentos e (para quem já fez 30%) o formulário de avaliação. */
function AvaliacoesCurso({ curso, recarregar }: { curso: TCurso; recarregar: () => void }) {
  const { usuario } = useSessao();
  const avisar = useAvisar();
  const a = curso.avaliacoes;
  const [estrelas, setEstrelas] = useState(a.minha?.estrelas ?? 0);
  const [depoimento, setDepoimento] = useState(a.minha?.depoimento ?? '');
  const [editando, setEditando] = useState(!a.minha);
  const equipe = usuario?.papel !== 'aluno';

  async function enviar(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api.avaliarCurso(curso.slug, estrelas, depoimento.trim());
      avisar(`Obrigado pela avaliação!${maisPontos(r.pontos)}`);
      setEditando(false);
      recarregar();
    } catch (err) {
      avisar((err as ErroApi).message, 'erro');
    }
  }

  if (a.total === 0 && !a.pode && !curso.tem_acesso) return null;
  return (
    <section id="avaliacoes" className="avaliacoes revelar">
      <div className="avaliacoes-resumo">
        <h2>O que a turma diz</h2>
        {a.media !== null ? (
          <p className="nota-grande">
            <strong>{a.media.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</strong>
            <Estrelas valor={a.media} tamanho={22} />
            <small>
              {a.total} {a.total === 1 ? 'avaliação' : 'avaliações'}
            </small>
          </p>
        ) : (
          <p className="dica">Ainda sem avaliações.</p>
        )}
      </div>

      {a.pode && (editando ? (
        <form className="avaliar-curso" onSubmit={(e) => void enviar(e)}>
          <p>{a.minha ? 'Editar sua avaliação' : 'Você já fez uma boa parte do curso. O que está achando?'}</p>
          <EscolherEstrelas valor={estrelas || null} aoEscolher={setEstrelas} />
          <textarea
            aria-label="Depoimento (opcional)"
            placeholder="Conte como o curso ajudou você (opcional, aparece na página do curso)"
            value={depoimento}
            maxLength={1000}
            rows={3}
            onChange={(e) => setDepoimento(e.target.value)}
          />
          <button className="botao botao-cheio" disabled={!estrelas}>
            Enviar avaliação
          </button>
        </form>
      ) : (
        <p className="dica">
          Você deu {a.minha?.estrelas} {a.minha?.estrelas === 1 ? 'estrela' : 'estrelas'}.{' '}
          <button className="link" onClick={() => setEditando(true)}>Editar</button>
        </p>
      ))}

      {!a.pode && !a.minha && curso.tem_acesso && !equipe && (
        <p className="dica">Conclua 30% das aulas para avaliar o curso.</p>
      )}

      {a.depoimentos.length > 0 && (
        <ul className="depoimentos">
          {a.depoimentos.map((d, i) => (
            <li key={d.usuario_id} className={`depoimento revelar${d.oculto ? ' oculto' : ''}`} style={{ transitionDelay: `${i * 60}ms` }}>
              <Estrelas valor={d.estrelas} tamanho={14} />
              <blockquote>“{d.depoimento}”</blockquote>
              <footer>
                <strong>{d.nome}</strong> · {haQuanto(d.em)}
                {equipe && (
                  <button
                    className="acao"
                    onClick={() => void api.ocultarDepoimento(curso.id, d.usuario_id, !d.oculto).then(recarregar)}
                  >
                    {d.oculto ? 'Mostrar' : 'Ocultar'}
                  </button>
                )}
              </footer>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
