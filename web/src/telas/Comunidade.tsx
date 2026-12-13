import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Comentarios } from '../componentes/Comentarios';
import { inclinar, soltar } from '../componentes/Fundo';
import { Avatar, Denunciar, NomeAutor } from '../componentes/Social';
import { haQuanto, maisPontos } from '../formato';
import { ir } from '../rota';
import { useSessao } from '../sessao';
import type { Categoria, Post } from '../tipos';
import { useCarregar } from '../usar-carregar';

const CATEGORIAS: { id: Categoria; nome: string; emoji: string }[] = [
  { id: 'duvidas', nome: 'Dúvidas', emoji: '❓' },
  { id: 'resultados', nome: 'Resultados', emoji: '📸' },
  { id: 'conversa', nome: 'Conversa', emoji: '💬' },
  { id: 'avisos', nome: 'Avisos', emoji: '📣' },
];
const nomeCategoria = (c: Categoria) => CATEGORIAS.find((x) => x.id === c)!;

export function Comunidade({ partes }: { partes: string[] }) {
  if (partes[0] === 'post' && partes[1]) return <PaginaPost id={Number(partes[1])} />;
  return <Feed />;
}

function Feed() {
  const { usuario } = useSessao();
  const [categoria, setCategoria] = useState<Categoria | ''>('');
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [mais, setMais] = useState<number | null>(null);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    setErro('');
    api.posts(categoria).then(
      (r) => {
        if (!vivo) return;
        setPosts(r.posts);
        setMais(r.mais);
      },
      (e: ErroApi) => vivo && setErro(e.message),
    );
    return () => {
      vivo = false;
    };
  }, [categoria, versao]);

  async function carregarMais() {
    if (!mais) return;
    const r = await api.posts(categoria, mais);
    setPosts((p) => [...(p ?? []), ...r.posts]);
    setMais(r.mais);
  }

  return (
    <main className="pagina pagina-estreita comunidade">
      <header className="cabeca-pagina revelar">
        <p className="sobretitulo">Comunidade</p>
        <h1>A turma na bancada</h1>
        <p className="dica">Tire dúvidas, mostre o que fez e ajude quem está começando. Cada participação vale pontos no ranking.</p>
      </header>

      {erro ? (
        <div className="bloqueio revelar visivel">
          <span className="bloqueio-icone" aria-hidden="true">🍣</span>
          <h2>{erro}</h2>
          <a className="botao botao-cheio" href="#/">
            Ver os cursos
          </a>
        </div>
      ) : (
        <>
          <NovoPost equipe={usuario?.papel !== 'aluno'} aoPublicar={() => setVersao((v) => v + 1)} />

          <nav className="filtros" aria-label="Categorias">
            <button aria-pressed={categoria === ''} onClick={() => setCategoria('')}>
              Tudo
            </button>
            {CATEGORIAS.map((c) => (
              <button key={c.id} aria-pressed={categoria === c.id} onClick={() => setCategoria(c.id)}>
                {c.emoji} {c.nome}
              </button>
            ))}
          </nav>

          {!posts && <div className="esqueleto" />}
          {posts?.length === 0 && <p className="dica">Nada por aqui ainda. Seja a primeira pessoa a postar!</p>}
          <ol className="feed">
            {posts?.map((p) => (
              <li key={p.id}>
                <CartaoPost post={p} aoMudar={() => setVersao((v) => v + 1)} />
              </li>
            ))}
          </ol>
          {mais && (
            <button className="botao carregar-mais" onClick={() => void carregarMais()}>
              Carregar mais
            </button>
          )}
        </>
      )}
    </main>
  );
}

function CartaoPost({ post, aoMudar, aberto }: { post: Post; aoMudar: () => void; aberto?: boolean }) {
  const { usuario } = useSessao();
  const avisar = useAvisar();
  const equipe = usuario?.papel !== 'aluno';
  const [curtida, setCurtida] = useState({ curti: post.curti, curtidas: post.curtidas });
  const [pulso, setPulso] = useState(0);
  const cat = nomeCategoria(post.categoria);
  const falhou = (e: unknown) => avisar((e as ErroApi).message, 'erro');

  async function curtir() {
    const nova = !curtida.curti;
    setCurtida((x) => ({ curti: nova, curtidas: x.curtidas + (nova ? 1 : -1) }));
    if (nova) setPulso((p) => p + 1);
    try {
      setCurtida(await api.curtirPost(post.id, nova));
    } catch (e) {
      setCurtida({ curti: post.curti, curtidas: post.curtidas });
      falhou(e);
    }
  }

  return (
    <article
      className={`post revelar${post.fixado ? ' post-fixado' : ''} post-${post.categoria}`}
      onPointerMove={post.foto_url ? undefined : inclinar}
      onPointerLeave={post.foto_url ? undefined : soltar}
    >
      <header>
        <Avatar autor={post.autor} />
        <div>
          <NomeAutor autor={post.autor} />
          <small>
            <span className="post-categoria">
              {cat.emoji} {cat.nome}
            </span>{' '}
            · <time dateTime={post.criado_em}>{haQuanto(post.criado_em)}</time>
            {post.fixado && <span className="selo selo-fixado">📌 Fixado</span>}
            {equipe && (post.denuncias ?? 0) > 0 && <span className="selo selo-alerta">{post.denuncias} denúncia(s)</span>}
          </small>
        </div>
      </header>
      <p className="post-texto">{post.texto}</p>
      {post.foto_url && (
        <a className="post-foto" href={post.foto_url} target="_blank" rel="noreferrer">
          <img src={post.foto_url} alt={`Foto de ${post.autor.nome}`} loading="lazy" decoding="async" />
        </a>
      )}
      <footer className="acoes">
        <button className={`acao curtir${curtida.curti ? ' ativo' : ''}`} aria-pressed={curtida.curti} onClick={() => void curtir()}>
          <span key={pulso} className="coracao" aria-hidden="true">♥</span> {curtida.curtidas > 0 ? curtida.curtidas : 'Curtir'}
        </button>
        {!aberto && (
          <a className="acao" href={`#/comunidade/post/${post.id}`}>
            💬 {post.respostas > 0 ? `${post.respostas} ${post.respostas === 1 ? 'resposta' : 'respostas'}` : 'Responder'}
          </a>
        )}
        {equipe && (
          <button className="acao" onClick={() => void api.fixarPost(post.id, !post.fixado).then(aoMudar, falhou)}>
            {post.fixado ? 'Desafixar' : '📌 Fixar'}
          </button>
        )}
        {!post.meu && (
          <Denunciar
            feito={post.denunciei}
            aoDenunciar={(m) =>
              api.denunciarPost(post.id, m).then(() => avisar('Obrigado! A moderação vai olhar.'), (e) => {
                falhou(e);
                throw e;
              })
            }
          />
        )}
        {(post.meu || equipe) && (
          <button
            className="acao perigo"
            onClick={() => {
              if (!window.confirm(post.meu ? 'Apagar seu post?' : 'Remover este post (moderação)?')) return;
              void api.apagarPost(post.id).then(() => (aberto ? ir('/comunidade') : aoMudar()), falhou);
            }}
          >
            Apagar
          </button>
        )}
      </footer>
    </article>
  );
}

function PaginaPost({ id }: { id: number }) {
  const { dados: post, erro, recarregar } = useCarregar(() => api.post(id), [id]);
  return (
    <main className="pagina pagina-estreita comunidade">
      <a href="#/comunidade" className="voltar">
        ← Comunidade
      </a>
      {erro && <p className="erro">{erro}</p>}
      {post && (
        <>
          <CartaoPost post={post} aoMudar={recarregar} aberto />
          <Comentarios alvo={{ post: post.id }} carregar={() => api.post(id).then((p) => p.comentarios)} titulo="Respostas" />
        </>
      )}
    </main>
  );
}

/**
 * Reduz a foto NO NAVEGADOR antes de enviar: no máximo 1600 px, JPEG.
 * Fica leve para quem está no 4G e, de quebra, o canvas descarta os metadados (GPS).
 * O servidor confere e limpa de novo (não confia no navegador).
 */
async function prepararFoto(arquivo: File, lado = 1600): Promise<Blob> {
  const imagem = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  const escala = Math.min(1, lado / Math.max(imagem.width, imagem.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(imagem.width * escala);
  canvas.height = Math.round(imagem.height * escala);
  canvas.getContext('2d')!.drawImage(imagem, 0, 0, canvas.width, canvas.height);
  imagem.close();
  return new Promise((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error('Não deu para ler a foto.'))), 'image/jpeg', 0.85));
}

function NovoPost({ equipe, aoPublicar }: { equipe: boolean; aoPublicar: () => void }) {
  const avisar = useAvisar();
  const { usuario } = useSessao();
  const [aberto, setAberto] = useState(false);
  const [categoria, setCategoria] = useState<Categoria>('duvidas');
  const [texto, setTexto] = useState('');
  const [foto, setFoto] = useState<{ caminho: string; previa: string } | null>(null);
  const [enviando, setEnviando] = useState<'' | 'foto' | 'post'>('');
  const arquivo = useRef<HTMLInputElement>(null);

  async function escolherFoto(f: File | undefined) {
    if (!f) return;
    setEnviando('foto');
    try {
      const blob = await prepararFoto(f);
      const r = await api.enviarFoto(blob);
      setFoto({ caminho: r.foto, previa: URL.createObjectURL(blob) });
      if (categoria === 'duvidas') setCategoria('resultados');
    } catch (e) {
      avisar((e as Error).message || 'Não deu para enviar a foto.', 'erro');
    } finally {
      setEnviando('');
      if (arquivo.current) arquivo.current.value = '';
    }
  }

  async function publicar(e: FormEvent) {
    e.preventDefault();
    setEnviando('post');
    try {
      const r = await api.publicar(categoria, texto.trim(), foto?.caminho ?? null);
      avisar(`Publicado!${maisPontos(r.pontos)}`);
      setTexto('');
      setFoto(null);
      setAberto(false);
      aoPublicar();
    } catch (err) {
      avisar((err as ErroApi).message, 'erro');
    } finally {
      setEnviando('');
    }
  }

  if (!aberto) {
    return (
      <button className="novo-post-fechado revelar" onClick={() => setAberto(true)}>
        <Avatar autor={usuario ? { id: usuario.id, nome: usuario.nome, equipe } : null} />
        <span>Compartilhe uma dúvida ou mostre o que você fez…</span>
        <span className="botao botao-cheio botao-pequeno">Postar</span>
      </button>
    );
  }
  return (
    <form className="novo-post" onSubmit={(e) => void publicar(e)}>
      <div className="filtros filtros-pequenos" role="radiogroup" aria-label="Categoria">
        {CATEGORIAS.filter((c) => c.id !== 'avisos' || equipe).map((c) => (
          <button type="button" key={c.id} role="radio" aria-checked={categoria === c.id} aria-pressed={categoria === c.id} onClick={() => setCategoria(c.id)}>
            {c.emoji} {c.nome}
          </button>
        ))}
      </div>
      <textarea
        aria-label="Texto do post"
        autoFocus
        rows={4}
        maxLength={3000}
        placeholder={categoria === 'resultados' ? 'Conte como foi! (a foto vale 20 pontos 📸)' : 'Escreva aqui…'}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      {foto && (
        <div className="previa-foto">
          <img src={foto.previa} alt="Prévia da foto" />
          <button type="button" className="acao perigo" onClick={() => setFoto(null)}>
            Tirar foto
          </button>
        </div>
      )}
      <div className="escrever-rodape">
        <input ref={arquivo} type="file" accept="image/*" hidden onChange={(e) => void escolherFoto(e.target.files?.[0])} />
        <button type="button" className="botao botao-pequeno" disabled={!!enviando} onClick={() => arquivo.current?.click()}>
          {enviando === 'foto' ? 'Enviando foto…' : foto ? '📷 Trocar foto' : '📷 Adicionar foto'}
        </button>
        <span className="espaco" />
        <button type="button" className="link" onClick={() => setAberto(false)}>
          Cancelar
        </button>
        <button className="botao botao-cheio botao-pequeno" disabled={!!enviando || !texto.trim()}>
          {enviando === 'post' ? 'Publicando…' : 'Publicar'}
        </button>
      </div>
    </form>
  );
}
