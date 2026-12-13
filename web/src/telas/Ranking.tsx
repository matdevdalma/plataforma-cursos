import { useState } from 'react';
import { api } from '../api';
import { inclinar, soltar } from '../componentes/Fundo';
import { Avatar } from '../componentes/Social';
import type { LinhaRanking, Periodo } from '../tipos';
import { useCarregar } from '../usar-carregar';

const PERIODOS: { id: Periodo; nome: string }[] = [
  { id: 'semana', nome: 'Esta semana' },
  { id: 'mes', nome: 'Este mês' },
  { id: 'geral', nome: 'Geral' },
];

export function Ranking() {
  const [periodo, setPeriodo] = useState<Periodo>('semana');
  const { dados, erro } = useCarregar(() => api.ranking(periodo), [periodo]);
  const lista = dados?.lista ?? [];
  // Pódio na ordem visual 2º · 1º · 3º.
  const podio = [lista[1], lista[0], lista[2]].filter((l): l is LinhaRanking => !!l);
  const resto = lista.slice(3);
  const euFora = dados?.eu && dados.eu.posicao > lista.length;

  return (
    <main className="pagina pagina-estreita ranking">
      <header className="cabeca-pagina revelar">
        <p className="sobretitulo">Ranking</p>
        <h1>Quem mais pôs a mão na massa</h1>
        <p className="dica">
          Pontos por aula concluída, módulo fechado, dias seguidos estudando, comentários, respostas úteis e fotos dos resultados.{' '}
          <a href="#/perfil">Ver meu nível e conquistas →</a>
        </p>
      </header>

      <nav className="filtros" aria-label="Período">
        {PERIODOS.map((p) => (
          <button key={p.id} aria-pressed={periodo === p.id} onClick={() => setPeriodo(p.id)}>
            {p.nome}
          </button>
        ))}
      </nav>

      {erro && <p className="erro">{erro}</p>}
      {dados && lista.length === 0 && <p className="dica">Ninguém pontuou neste período ainda. A vaga de primeiro lugar está aberta!</p>}

      {podio.length > 0 && (
        <ol className="podio" key={periodo}>
          {podio.map((l) => (
            <li key={l.id} className={`degrau degrau-${l.posicao}${l.eu ? ' eu' : ''}`} onPointerMove={inclinar} onPointerLeave={soltar}>
              <a href={`#/perfil/${l.id}`}>
                <span className="medalha" aria-label={`${l.posicao}º lugar`}>{['🥇', '🥈', '🥉'][l.posicao - 1]}</span>
                <Avatar autor={{ id: l.id, nome: l.nome, equipe: false }} tamanho={l.posicao === 1 ? 72 : 56} />
                <strong>{l.nome}</strong>
                <small>{l.nivel}</small>
                <span className="pontos">{l.pontos.toLocaleString('pt-BR')} pts</span>
              </a>
            </li>
          ))}
        </ol>
      )}

      {resto.length > 0 && (
        <ol className="tabela-ranking" start={4}>
          {resto.map((l, i) => (
            <Linha key={l.id} l={l} atraso={i} />
          ))}
        </ol>
      )}
      {euFora && dados.eu && (
        <ol className="tabela-ranking eu-fora">
          <Linha l={dados.eu} atraso={0} />
        </ol>
      )}
      {dados && !dados.eu && lista.length > 0 && (
        <p className="dica centro">Você ainda não pontuou neste período. Conclua uma aula ou comente para entrar no ranking.</p>
      )}
    </main>
  );
}

function Linha({ l, atraso }: { l: LinhaRanking; atraso: number }) {
  return (
    <li className={`linha-ranking revelar${l.eu ? ' eu' : ''}`} style={{ transitionDelay: `${Math.min(atraso, 12) * 40}ms` }}>
      <span className="posicao">{l.posicao}º</span>
      <Avatar autor={{ id: l.id, nome: l.nome, equipe: false }} tamanho={34} />
      <a href={`#/perfil/${l.id}`} className="nome">
        {l.nome} {l.eu && <span className="selo">Você</span>}
        <small>{l.nivel}</small>
      </a>
      <span className="pontos">{l.pontos.toLocaleString('pt-BR')} pts</span>
    </li>
  );
}
