import { api } from '../api';
import { inclinar, soltar } from '../componentes/Fundo';
import { Avatar } from '../componentes/Social';
import { haQuanto } from '../formato';
import { useCarregar } from '../usar-carregar';

const NOMES_PONTOS: Record<string, string> = {
  aula: 'Aula concluída',
  modulo: 'Módulo concluído',
  curso: 'Curso concluído',
  sequencia: 'Dias seguidos estudando',
  comentario: 'Comentário ou post',
  resultado: 'Foto de resultado',
  resposta_util: 'Resposta marcada como útil',
  avaliacao: 'Avaliação',
  quiz: 'Quiz do módulo',
};

/** Perfil: nível (com quanto falta para o próximo), posição no ranking geral e conquistas. */
export function Perfil({ id }: { id?: number }) {
  const { dados: p, erro } = useCarregar(() => api.perfil(id), [id]);
  if (erro) return <main className="pagina"><p className="erro">{erro}</p></main>;
  if (!p) return <main className="pagina"><div className="esqueleto" /></main>;

  const { nivel } = p;
  const faixa = nivel.proximo ? (nivel.pontos - nivel.minimo) / (nivel.proximo.minimo - nivel.minimo) : 1;
  const obtidas = p.conquistas.filter((c) => c.obtida).length;
  const proprio = p.historico !== undefined;

  return (
    <main className="pagina pagina-estreita perfil">
      <section className="perfil-topo revelar">
        <div className="perfil-anel" style={{ ['--faixa' as string]: faixa }}>
          <Avatar autor={{ id: p.id, nome: p.nome, equipe: p.equipe }} tamanho={96} />
        </div>
        <div>
          <p className="sobretitulo">{p.equipe ? 'Equipe' : `Nível ${nivel.numero}`}</p>
          <h1>{p.nome}</h1>
          {!p.equipe && (
            <>
              <p className="perfil-nivel">
                <strong>{nivel.nome}</strong> · {nivel.pontos.toLocaleString('pt-BR')} pontos
                {p.posicao_geral && <> · {p.posicao_geral}º no ranking geral</>}
              </p>
              <div className="barra barra-nivel" aria-label={`${Math.round(faixa * 100)}% até o próximo nível`}>
                <span style={{ width: `${faixa * 100}%` }} />
              </div>
              <small className="dica">
                {nivel.proximo
                  ? `Faltam ${(nivel.proximo.minimo - nivel.pontos).toLocaleString('pt-BR')} pontos para ${nivel.proximo.nome}.`
                  : 'Nível máximo. Respeito! 🙇'}
              </small>
            </>
          )}
          <p className="dica">Na turma desde {new Date(p.desde).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}.</p>
          {proprio && (
            <a className="botao botao-pequeno" href="#/conta">
              Conta e segurança
            </a>
          )}
        </div>
      </section>

      {!p.equipe && (
        <section className="conquistas">
          <h2>
            Conquistas <small>{obtidas} de {p.conquistas.length}</small>
          </h2>
          <ul>
            {p.conquistas.map((c, i) => (
              <li
                key={c.id}
                className={`conquista revelar${c.obtida ? ' obtida' : ''}`}
                style={{ transitionDelay: `${i * 50}ms` }}
                onPointerMove={c.obtida ? inclinar : undefined}
                onPointerLeave={c.obtida ? soltar : undefined}
              >
                <span className="conquista-emoji" aria-hidden="true">{c.emoji}</span>
                <strong>{c.nome}</strong>
                <small>{c.descricao}</small>
                {!c.obtida && <span className="sr">(ainda não obtida)</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {proprio && p.historico && p.historico.length > 0 && (
        <section className="historico">
          <h2>Últimos pontos</h2>
          <ol>
            {p.historico.map((h, i) => (
              <li key={i}>
                <span>{NOMES_PONTOS[h.tipo] ?? h.tipo}</span>
                <time dateTime={h.em}>{haQuanto(h.em)}</time>
                <strong>+{h.pontos}</strong>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
