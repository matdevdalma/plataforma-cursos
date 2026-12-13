import { Estrelas } from '../componentes/Social';
import { api } from '../api';
import { Anel } from '../componentes/Anel';
import { Capa } from '../componentes/Capa';
import { inclinar, soltar } from '../componentes/Fundo';
import { duracao, primeiroNome, reais } from '../formato';
import { useSessao } from '../sessao';
import type { CursoResumo } from '../tipos';
import { useCarregar } from '../usar-carregar';

export function Inicio() {
  const { usuario, config } = useSessao();
  const { dados: cursos, erro } = useCarregar(api.cursos, []);
  const meus = cursos?.filter((c) => c.tem_acesso) ?? [];
  const outros = cursos?.filter((c) => !c.tem_acesso) ?? [];
  // Destaque: o curso em andamento (começado e não terminado); senão, o primeiro.
  const destaque = meus.find((c) => c.concluidas > 0 && c.concluidas < c.total_aulas) ?? meus[0];

  return (
    <main className="pagina">
      <section className="saudacao revelar">
        <p className="sobretitulo">{config?.nome}</p>
        <h1>
          Olá, <em>{primeiroNome(usuario!.nome)}</em>.
        </h1>
        {destaque ? <p>Bora para a bancada? Sua próxima aula está pronta.</p> : <p>Escolha um curso para começar.</p>}
      </section>

      {erro && <p className="erro">{erro}</p>}

      {destaque && destaque.continuar_aula_id && (
        <a className="continuar revelar" href={`#/aula/${destaque.continuar_aula_id}`} onPointerMove={inclinar} onPointerLeave={soltar}>
          <Capa slug={destaque.slug} titulo={destaque.titulo} url={destaque.capa_url} />
          <div className="continuar-texto">
            <span className="etiqueta">{destaque.concluidas > 0 ? 'Continuar de onde parou' : 'Começar agora'}</span>
            <h2>{destaque.titulo}</h2>
            <p>
              {destaque.concluidas} de {destaque.total_aulas} aulas concluídas
            </p>
            <span className="botao botao-cheio">▶ {destaque.concluidas > 0 ? 'Continuar' : 'Assistir'}</span>
          </div>
          <Anel valor={destaque.total_aulas ? destaque.concluidas / destaque.total_aulas : 0} tamanho={84} />
        </a>
      )}

      {meus.length > 0 && (
        <section>
          <h2 className="titulo-secao revelar">Meus cursos</h2>
          <div className="grade-cursos">
            {meus.map((c, i) => (
              <CartaoCurso key={c.id} c={c} i={i} />
            ))}
          </div>
        </section>
      )}

      {outros.length > 0 && (
        <section>
          <h2 className="titulo-secao revelar">Outros cursos de {config?.criador || 'nossa escola'}</h2>
          <div className="grade-cursos">
            {outros.map((c, i) => (
              <CartaoCurso key={c.id} c={c} i={i} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function CartaoCurso({ c, i }: { c: CursoResumo; i: number }) {
  const progresso = c.total_aulas ? c.concluidas / c.total_aulas : 0;
  return (
    <a
      className={`cartao-curso revelar${c.tem_acesso ? '' : ' bloqueado'}`}
      style={{ transitionDelay: `${i * 70}ms` }}
      href={`#/curso/${c.slug}`}
      onPointerMove={inclinar}
      onPointerLeave={soltar}
    >
      <Capa slug={c.slug} titulo={c.titulo} url={c.capa_url} />
      <div className="cartao-corpo">
        <h3>{c.titulo}</h3>
        <p>{c.subtitulo}</p>
        {c.nota !== null && c.avaliacoes > 0 && (
          <p className="cartao-nota">
            <Estrelas valor={c.nota} tamanho={13} /> {c.nota.toLocaleString('pt-BR')} <small>({c.avaliacoes})</small>
          </p>
        )}
        <div className="cartao-rodape">
          {c.tem_acesso ? (
            <>
              <div className="barra" aria-label={`${Math.round(progresso * 100)}% concluído`}>
                <span style={{ width: `${progresso * 100}%` }} />
              </div>
              <small>
                {c.concluidas}/{c.total_aulas} aulas
              </small>
            </>
          ) : (
            <>
              <small>
                {c.total_aulas > 0 ? `${c.total_aulas} aulas · ${duracao(c.duracao_total)}` : 'Em breve'}
              </small>
              {c.preco_centavos > 0 && <strong className="preco">{reais(c.preco_centavos)}</strong>}
            </>
          )}
        </div>
      </div>
      {!c.tem_acesso && <span className="cadeado" aria-label="Bloqueado">🔒</span>}
    </a>
  );
}
