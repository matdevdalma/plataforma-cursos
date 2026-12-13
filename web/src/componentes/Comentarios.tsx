import { useState, type FormEvent } from 'react';
import { api, ErroApi, type Alvo } from '../api';
import { haQuanto, maisPontos } from '../formato';
import { useSessao } from '../sessao';
import type { Comentario, ComentarioRaiz } from '../tipos';
import { useCarregar } from '../usar-carregar';
import { useAvisar } from './Avisos';
import { Avatar, Denunciar, NomeAutor } from './Social';

const LIMITE = 2000;

/**
 * Comentários em fio (aula ou post da comunidade). Quem pode:
 *  - todos: comentar, responder, curtir, denunciar o dos outros, apagar o próprio;
 *  - equipe: marcar resposta como útil (resolve a dúvida e dá pontos a quem respondeu) e apagar qualquer um.
 */
export function Comentarios({ alvo, carregar, aoMudar, titulo = 'Comentários' }: {
  alvo: Alvo;
  carregar: () => Promise<ComentarioRaiz[]>;
  aoMudar?: () => void;
  titulo?: string;
}) {
  const { dados: lista, erro, recarregar } = useCarregar(carregar, ['aula' in alvo ? `a${alvo.aula}` : `p${alvo.post}`]);
  const atualizar = () => {
    recarregar();
    aoMudar?.();
  };
  const total = lista?.reduce((s, c) => s + (c.removido ? 0 : 1) + c.respostas.length, 0) ?? 0;

  return (
    <section className="comentarios" aria-label={titulo}>
      <Escrever alvo={alvo} aoPublicar={atualizar} rotulo="Deixe seu comentário ou dúvida" />
      {erro && <p className="erro">{erro}</p>}
      {lista && lista.length === 0 && <p className="dica">Ninguém comentou ainda. Que tal começar a conversa?</p>}
      {lista && total > 0 && <p className="comentarios-total">{total} {total === 1 ? 'comentário' : 'comentários'}</p>}
      <ol className="lista-comentarios">
        {lista?.map((c) => (
          <li key={c.id} className={`fio${c.resolvido ? ' resolvido' : ''}`}>
            <ItemComentario c={c} alvo={alvo} aoMudar={atualizar} />
            {c.resolvido && <span className="selo selo-resolvido">✓ Resolvido</span>}
            {c.respostas.length > 0 && (
              <ol className="respostas">
                {c.respostas.map((r) => (
                  <li key={r.id}>
                    <ItemComentario c={r} alvo={alvo} paiId={c.id} aoMudar={atualizar} resposta />
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function ItemComentario({ c, alvo, paiId, aoMudar, resposta }: { c: Comentario; alvo: Alvo; paiId?: number; aoMudar: () => void; resposta?: boolean }) {
  const { usuario } = useSessao();
  const avisar = useAvisar();
  const equipe = usuario?.papel !== 'aluno';
  const [respondendo, setRespondendo] = useState(false);
  const [curtida, setCurtida] = useState({ curti: c.curti, curtidas: c.curtidas });

  if (c.removido) {
    return (
      <article className="comentario comentario-removido">
        <Avatar autor={null} />
        <p>Comentário removido.</p>
      </article>
    );
  }
  const falhou = (e: unknown) => avisar((e as ErroApi).message, 'erro');

  async function curtir() {
    const nova = !curtida.curti;
    setCurtida((x) => ({ curti: nova, curtidas: x.curtidas + (nova ? 1 : -1) })); // responde na hora
    try {
      setCurtida(await api.curtirComentario(c.id, nova));
    } catch (e) {
      setCurtida({ curti: c.curti, curtidas: c.curtidas });
      falhou(e);
    }
  }
  async function apagar() {
    if (!window.confirm(c.meu ? 'Apagar seu comentário?' : 'Remover este comentário (moderação)?')) return;
    await api.apagarComentario(c.id).then(aoMudar, falhou);
  }

  return (
    <article className={`comentario${c.util ? ' comentario-util' : ''}${c.autor?.equipe ? ' comentario-equipe' : ''}`}>
      <Avatar autor={c.autor} tamanho={resposta ? 30 : 36} />
      <div className="comentario-corpo">
        <header>
          {c.autor && <NomeAutor autor={c.autor} />}
          <time dateTime={c.criado_em}>{haQuanto(c.criado_em)}</time>
          {c.util && <span className="selo selo-util">Resposta útil</span>}
          {equipe && (c.denuncias ?? 0) > 0 && <span className="selo selo-alerta">{c.denuncias} denúncia(s)</span>}
        </header>
        <p className="comentario-texto">{c.texto}</p>
        <footer className="acoes">
          <button className={`acao curtir${curtida.curti ? ' ativo' : ''}`} aria-pressed={curtida.curti} onClick={() => void curtir()}>
            <span aria-hidden="true">♥</span> {curtida.curtidas > 0 ? curtida.curtidas : 'Curtir'}
          </button>
          <button className="acao" onClick={() => setRespondendo((r) => !r)}>
            Responder
          </button>
          {equipe && resposta && (
            <button className="acao" onClick={() => void api.marcarUtil(c.id, !c.util).then(aoMudar, falhou)}>
              {c.util ? 'Desmarcar útil' : '✓ Marcar como útil'}
            </button>
          )}
          {!c.meu && (
            <Denunciar
              feito={c.denunciei}
              aoDenunciar={(m) =>
                api.denunciarComentario(c.id, m).then(() => avisar('Obrigado! A moderação vai olhar.'), (e) => {
                  falhou(e);
                  throw e;
                })
              }
            />
          )}
          {(c.meu || equipe) && (
            <button className="acao perigo" onClick={() => void apagar()}>
              Apagar
            </button>
          )}
        </footer>
        {respondendo && (
          <Escrever
            alvo={alvo}
            paiId={paiId ?? c.id}
            rotulo={`Responder ${c.autor?.nome ?? ''}`}
            foco
            aoPublicar={() => {
              setRespondendo(false);
              aoMudar();
            }}
          />
        )}
      </div>
    </article>
  );
}

export function Escrever({ alvo, paiId, rotulo, aoPublicar, foco }: { alvo: Alvo; paiId?: number; rotulo: string; aoPublicar: () => void; foco?: boolean }) {
  const avisar = useAvisar();
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    setEnviando(true);
    try {
      const r = await api.comentar(alvo, texto.trim(), paiId);
      setTexto('');
      avisar(`Publicado!${maisPontos(r.pontos)}`);
      aoPublicar();
    } catch (err) {
      avisar((err as ErroApi).message, 'erro');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className={`escrever${paiId ? ' escrever-resposta' : ''}`} onSubmit={(e) => void enviar(e)}>
      <label className="sr" htmlFor={`escrever-${paiId ?? 'raiz'}`}>
        {rotulo}
      </label>
      <textarea
        id={`escrever-${paiId ?? 'raiz'}`}
        placeholder={rotulo}
        value={texto}
        maxLength={LIMITE}
        rows={paiId ? 2 : 3}
        autoFocus={foco}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          // Ctrl+Enter publica (Enter sozinho quebra a linha).
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void enviar(e);
        }}
      />
      <div className="escrever-rodape">
        <small className={texto.length > LIMITE * 0.9 ? 'quase' : ''}>
          {texto.length}/{LIMITE}
        </small>
        <button className="botao botao-cheio botao-pequeno" disabled={enviando || !texto.trim()}>
          {enviando ? 'Publicando…' : paiId ? 'Responder' : 'Publicar'}
        </button>
      </div>
    </form>
  );
}
