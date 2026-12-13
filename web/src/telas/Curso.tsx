import { useState } from 'react';
import { api } from '../api';
import { Anel } from '../componentes/Anel';
import { Capa } from '../componentes/Capa';
import { duracao, relogio, reais } from '../formato';
import { useSessao } from '../sessao';
import type { Curso as TCurso } from '../tipos';
import { useCarregar } from '../usar-carregar';

export function Curso({ slug }: { slug: string }) {
  const { dados: curso, erro } = useCarregar(() => api.curso(slug), [slug]);
  if (erro) return <main className="pagina"><p className="erro">{erro}</p></main>;
  if (!curso) return <main className="pagina"><div className="esqueleto" /></main>;
  return <CursoConteudo curso={curso} />;
}

function CursoConteudo({ curso }: { curso: TCurso }) {
  const { config } = useSessao();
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
          </p>
          {curso.tem_acesso ? (
            <div className="curso-acoes">
              {proxima && (
                <a className="botao botao-cheio" href={`#/aula/${proxima.id}`}>
                  ▶ {feitas === 0 ? 'Começar o curso' : feitas === aulas.length ? 'Rever do início' : 'Continuar'}
                </a>
              )}
              <Anel valor={aulas.length ? feitas / aulas.length : 0} />
            </div>
          ) : (
            <div className="curso-acoes">
              <strong className="preco preco-grande">{reais(curso.preco_centavos)}</strong>
              {/* Fase 4: checkout do Mercado Pago. Por enquanto, contato pelo Instagram. */}
              <a className="botao botao-cheio" href={`https://instagram.com/${config?.instagram ?? ''}`} target="_blank" rel="noreferrer">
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
                  {feitasM}/{m.aulas.length}
                </span>
                <span className="seta" aria-hidden="true" />
              </button>
              <ol className="modulo-aulas">
                {m.aulas.map((a) => {
                  const liberada = curso.tem_acesso || a.previa;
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
              </ol>
            </div>
          );
        })}
      </section>
    </main>
  );
}
