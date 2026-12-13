import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { haQuanto } from '../formato';
import { useCarregar } from '../usar-carregar';

/**
 * Fila de moderação (criador e moderadores). Cada item junta as denúncias do mesmo conteúdo.
 * Com 3 denúncias o conteúdo já está oculto para os alunos, esperando a decisão daqui.
 */
export function Moderacao() {
  const avisar = useAvisar();
  const { dados: fila, erro, recarregar } = useCarregar(() => api.denuncias(), []);

  async function decidir(tipo: 'comentario' | 'post', id: number, decisao: 'remover' | 'manter') {
    try {
      await api.decidir(tipo, id, decisao);
      avisar(decisao === 'remover' ? 'Removido. Os pontos que rendeu foram tirados.' : 'Mantido. Voltou a aparecer para todos.');
      recarregar();
    } catch (e) {
      avisar((e as ErroApi).message, 'erro');
    }
  }

  return (
    <main className="pagina pagina-estreita moderacao">
      <header className="cabeca-pagina revelar">
        <p className="sobretitulo">Moderação</p>
        <h1>Denúncias</h1>
        <p className="dica">
          Comentários e posts denunciados pela turma. Com 3 denúncias o conteúdo some sozinho até você decidir. Remover tira os pontos
          que ele rendeu.
        </p>
      </header>
      {erro && <p className="erro">{erro}</p>}
      {fila?.length === 0 && (
        <div className="bloqueio revelar visivel">
          <span className="bloqueio-icone" aria-hidden="true">🧘</span>
          <h2>Nada para moderar. A turma está se comportando!</h2>
        </div>
      )}
      <ol className="fila-moderacao">
        {fila?.map((d) => (
          <li key={`${d.tipo}-${d.id}`} className={`denuncia revelar${d.oculto ? ' oculta' : ''}`}>
            <header>
              <span className="etiqueta">{d.tipo === 'post' ? 'Post' : 'Comentário'}</span>
              <strong>{d.autor.nome}</strong>
              <small>
                {d.quantas} {d.quantas === 1 ? 'denúncia' : 'denúncias'} · primeira {haQuanto(d.primeira)}
              </small>
              {d.oculto && <span className="selo selo-alerta">Oculto</span>}
            </header>
            <blockquote>{d.texto}</blockquote>
            <p className="motivos-lista">
              {d.motivos.map((m, i) => (
                <span key={i} className="etiqueta">
                  {m}
                </span>
              ))}
            </p>
            <footer>
              <a className="botao botao-pequeno" href={d.link}>
                Ver no lugar
              </a>
              <span className="espaco" />
              <button className="botao botao-pequeno" onClick={() => void decidir(d.tipo, d.id, 'manter')}>
                Manter
              </button>
              <button className="botao botao-pequeno perigo" onClick={() => void decidir(d.tipo, d.id, 'remover')}>
                Remover
              </button>
            </footer>
          </li>
        ))}
      </ol>
    </main>
  );
}
