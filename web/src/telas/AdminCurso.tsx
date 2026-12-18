import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Campo } from '../componentes/Campo';
import { relogio } from '../formato';
import { ir } from '../rota';
import type { AulaAdmin, CursoArvore, ModuloAdmin, PerguntaAdmin } from '../tipos';

type Arrasto = { tipo: 'aula'; id: number } | { tipo: 'modulo'; id: number } | null;

/** "12:30" → 750 s; "750" → 750 s */
const lerDuracao = (t: string) => {
  const [m, s] = t.split(':');
  return s === undefined ? Number(m) || 0 : (Number(m) || 0) * 60 + (Number(s) || 0);
};

/**
 * Editor do curso. A ordem muda arrastando (no computador) ou pelas setas (no celular e no teclado).
 * Cada mudança de ordem manda a árvore inteira para a API, que confere e grava numa transação.
 */
export function AdminCurso({ id }: { id: number }) {
  const avisar = useAvisar();
  const [curso, setCurso] = useState<CursoArvore | null>(null);
  const [arrasto, setArrasto] = useState<Arrasto>(null);
  const [editando, setEditando] = useState<number | null>(null);
  const [novoModulo, setNovoModulo] = useState('');
  const [quizAberto, setQuizAberto] = useState<number | null>(null);

  const carregar = () => api.admin.curso(id).then(setCurso).catch((e: Error) => avisar(e.message, 'erro'));
  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!curso) return <main className="pagina"><div className="esqueleto" /></main>;

  async function tentar(fn: () => Promise<unknown>, msg?: string) {
    try {
      await fn();
      if (msg) avisar(msg);
      await carregar();
    } catch (e) {
      avisar((e as Error).message, 'erro');
      await carregar();
    }
  }

  /** Aplica a nova ordem na tela na hora (sem esperar a API) e depois grava. */
  function reordenar(nova: CursoArvore['modulos']) {
    setCurso({ ...curso!, modulos: nova });
    void tentar(() => api.admin.ordem(curso!.id, nova.map((m) => ({ id: m.id, aulas: m.aulas.map((a) => a.id) }))));
  }

  function moverAula(aulaId: number, moduloDestino: number, antesDe: number | null) {
    const mods = curso!.modulos.map((m) => ({ ...m, aulas: [...m.aulas] }));
    let aula: AulaAdmin | undefined;
    for (const m of mods) {
      const i = m.aulas.findIndex((a) => a.id === aulaId);
      if (i >= 0) aula = m.aulas.splice(i, 1)[0];
    }
    const destino = mods.find((m) => m.id === moduloDestino);
    if (!aula || !destino) return;
    const pos = antesDe === null ? destino.aulas.length : destino.aulas.findIndex((a) => a.id === antesDe);
    destino.aulas.splice(pos < 0 ? destino.aulas.length : pos, 0, aula);
    reordenar(mods);
  }

  function moverModulo(moduloId: number, antesDe: number | null) {
    const mods = [...curso!.modulos];
    const i = mods.findIndex((m) => m.id === moduloId);
    const [m] = mods.splice(i, 1);
    const pos = antesDe === null ? mods.length : mods.findIndex((x) => x.id === antesDe);
    mods.splice(pos < 0 ? mods.length : pos, 0, m!);
    reordenar(mods);
  }

  /** Setas: sobe/desce a aula; na ponta, passa para o módulo vizinho. */
  function setaAula(mi: number, ai: number, d: -1 | 1) {
    const mods = curso!.modulos.map((m) => ({ ...m, aulas: [...m.aulas] }));
    const m = mods[mi]!;
    const [aula] = m.aulas.splice(ai, 1);
    const alvo = ai + d;
    if (alvo >= 0 && alvo <= m.aulas.length) m.aulas.splice(alvo, 0, aula!);
    else if (mods[mi + d]) (d < 0 ? mods[mi + d]!.aulas.push(aula!) : mods[mi + d]!.aulas.unshift(aula!));
    else return;
    reordenar(mods);
  }

  const soltarEm = (moduloId: number, antesDeAula: number | null) => (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (arrasto?.tipo === 'aula') moverAula(arrasto.id, moduloId, antesDeAula);
    if (arrasto?.tipo === 'modulo' && antesDeAula === null) moverModulo(arrasto.id, moduloId);
    setArrasto(null);
  };

  return (
    <main className="pagina">
      <a href="#/admin/cursos" className="voltar">← Cursos</a>
      <DadosCurso curso={curso} aoSalvar={(c) => tentar(() => api.admin.salvarCurso(curso.id, c), 'Curso salvo.')} />

      <h2 className="titulo-secao">Módulos e aulas</h2>
      <p className="dica">Arraste para mudar a ordem (ou use as setas). Clique numa aula para editar.</p>

      <div className="editor-modulos">
        {curso.modulos.map((m, mi) => (
          <section
            key={m.id}
            className={`editor-modulo${arrasto?.tipo === 'modulo' && arrasto.id === m.id ? ' arrastando' : ''}`}
            draggable
            onDragStart={(e) => {
              if ((e.target as HTMLElement).closest('.editor-aula')) return;
              setArrasto({ tipo: 'modulo', id: m.id });
            }}
            onDragEnd={() => setArrasto(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={soltarEm(m.id, null)}
          >
            <header>
              <span className="alca" aria-hidden="true">⋮⋮</span>
              <input
                className="titulo-editavel"
                defaultValue={m.titulo}
                aria-label="Título do módulo"
                onBlur={(e) => e.target.value !== m.titulo && void tentar(() => api.admin.salvarModulo(m.id, { titulo: e.target.value }), 'Módulo renomeado.')}
              />
              <button className="icone" aria-label="Subir módulo" disabled={mi === 0} onClick={() => moverModulo(m.id, curso.modulos[mi - 1]!.id)}>↑</button>
              <button className="icone" aria-label="Descer módulo" disabled={mi === curso.modulos.length - 1} onClick={() => moverModulo(m.id, curso.modulos[mi + 2]?.id ?? null)}>↓</button>
              <label className="modulo-drip" title="Liberação programada: o módulo abre N dias depois da compra (0 = já liberado)">
                <span>abre após</span>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  defaultValue={m.liberar_apos_dias}
                  aria-label={`Dias para liberar o módulo ${m.titulo}`}
                  onBlur={(e) => {
                    const dias = Math.max(0, Math.min(3650, Number(e.target.value) || 0));
                    if (dias !== m.liberar_apos_dias)
                      void tentar(() => api.admin.salvarModulo(m.id, { liberar_apos_dias: dias }), dias ? `Módulo abre ${dias} dias após a compra.` : 'Módulo liberado desde a compra.');
                  }}
                />
                <span>dias</span>
              </label>
              <button className={`botao botao-pequeno${m.perguntas ? ' botao-feito' : ''}`} aria-expanded={quizAberto === m.id} onClick={() => setQuizAberto(quizAberto === m.id ? null : m.id)}>
                🧠 Quiz{m.perguntas ? ` (${m.perguntas})` : ''}
              </button>
              <button
                className="icone perigo"
                aria-label="Apagar módulo"
                onClick={() => confirm(`Apagar o módulo "${m.titulo}" e as ${m.aulas.length} aulas dele?`) && void tentar(() => api.admin.apagarModulo(m.id), 'Módulo apagado.')}
              >
                ✕
              </button>
            </header>
            {quizAberto === m.id && <EditorQuiz modulo={m} aoSalvar={() => { setQuizAberto(null); void carregar(); }} />}
            <ol>
              {m.aulas.map((a, ai) => (
                <li
                  key={a.id}
                  className={`editor-aula${arrasto?.tipo === 'aula' && arrasto.id === a.id ? ' arrastando' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setArrasto({ tipo: 'aula', id: a.id });
                  }}
                  onDragEnd={() => setArrasto(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={soltarEm(m.id, a.id)}
                >
                  <div className="editor-aula-linha">
                    <span className="alca" aria-hidden="true">⋮⋮</span>
                    <button className="link editor-aula-titulo" onClick={() => setEditando(editando === a.id ? null : a.id)} aria-expanded={editando === a.id}>
                      {a.titulo}
                    </button>
                    {a.previa && <span className="etiqueta">Grátis</span>}
                    <span className={`etiqueta ${a.video ? 'etiqueta-ok' : 'etiqueta-apagada'}`} title={a.video ? `Qualidades: ${a.video.qualidades.join('p, ')}p` : 'Sem vídeo'}>
                      {a.video ? '▶ vídeo' : 'sem vídeo'}
                    </span>
                    <small>{relogio(a.duracao_seg)}</small>
                    <button className="icone" aria-label="Subir aula" onClick={() => setaAula(mi, ai, -1)}>↑</button>
                    <button className="icone" aria-label="Descer aula" onClick={() => setaAula(mi, ai, 1)}>↓</button>
                  </div>
                  {editando === a.id && <EditarAula aula={a} tentar={tentar} fechar={() => setEditando(null)} />}
                </li>
              ))}
            </ol>
            <NovaAula aoCriar={(titulo) => tentar(() => api.admin.criarAula(m.id, { titulo }), 'Aula criada.')} />
          </section>
        ))}
      </div>

      <form
        className="linha-form"
        onSubmit={(e) => {
          e.preventDefault();
          void tentar(() => api.admin.criarModulo(curso.id, novoModulo), 'Módulo criado.').then(() => setNovoModulo(''));
        }}
      >
        <Campo rotulo="Novo módulo" required minLength={2} value={novoModulo} onChange={(e) => setNovoModulo(e.target.value)} />
        <button className="botao">Adicionar módulo</button>
      </form>

      <section className="zona-perigo">
        <button
          className="botao perigo"
          onClick={() => confirm('Apagar o curso inteiro? Não dá para desfazer.') && void api.admin.apagarCurso(curso.id).then(() => ir('/admin/cursos'), (e: Error) => avisar(e.message, 'erro'))}
        >
          Apagar curso
        </button>
      </section>
    </main>
  );
}

function DadosCurso({ curso, aoSalvar }: { curso: CursoArvore; aoSalvar: (c: Partial<CursoArvore>) => Promise<void> }) {
  const [c, setC] = useState(curso);
  const [preco, setPreco] = useState((curso.preco_centavos / 100).toFixed(2).replace('.', ','));
  useEffect(() => setC(curso), [curso]);
  const mudar = <K extends keyof CursoArvore>(k: K, v: CursoArvore[K]) => setC((x) => ({ ...x, [k]: v }));

  function salvar(e: FormEvent) {
    e.preventDefault();
    void aoSalvar({
      titulo: c.titulo,
      slug: c.slug,
      subtitulo: c.subtitulo,
      descricao: c.descricao,
      capa_url: c.capa_url || null,
      publicado: c.publicado,
      preco_centavos: Math.round(Number(preco.replace(/\./g, '').replace(',', '.')) * 100) || 0,
      acesso_dias: c.acesso_dias || null,
    });
  }

  return (
    <form className="painel grade-form" onSubmit={salvar}>
      <Campo rotulo="Título" required value={c.titulo} onChange={(e) => mudar('titulo', e.target.value)} />
      <Campo rotulo="Endereço (slug)" required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={c.slug} onChange={(e) => mudar('slug', e.target.value)} />
      <Campo rotulo="Subtítulo" value={c.subtitulo} onChange={(e) => mudar('subtitulo', e.target.value)} />
      <Campo rotulo="Preço (R$)" inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />
      <Campo
        rotulo="Acesso por quantos dias (vazio = vitalício)"
        type="number"
        min={1}
        value={c.acesso_dias ?? ''}
        onChange={(e) => mudar('acesso_dias', e.target.value ? Number(e.target.value) : null)}
      />
      <Campo rotulo="Link da capa (opcional)" type="url" value={c.capa_url ?? ''} onChange={(e) => mudar('capa_url', e.target.value)} />
      <div className="campo campo-largo">
        <label htmlFor="desc-curso">Descrição</label>
        <textarea id="desc-curso" rows={4} value={c.descricao} onChange={(e) => mudar('descricao', e.target.value)} />
      </div>
      <label className="interruptor">
        <input type="checkbox" checked={c.publicado} onChange={(e) => mudar('publicado', e.target.checked)} />
        <span>Publicado (aparece para os alunos)</span>
      </label>
      {curso.publicado && (
        <p className="dica campo-largo">
          Página de vendas: <a href={`#/comprar/${curso.slug}`}>{`${location.origin}/#/comprar/${curso.slug}`}</a> (para um cupom já aplicado, acrescente
          /CUPOM no fim).
        </p>
      )}
      <button className="botao botao-cheio">Salvar curso</button>
    </form>
  );
}

function EditarAula({ aula, tentar, fechar }: { aula: AulaAdmin; tentar: (fn: () => Promise<unknown>, msg?: string) => Promise<void>; fechar: () => void }) {
  const [a, setA] = useState(aula);
  const [dur, setDur] = useState(relogio(aula.duracao_seg));
  const [mat, setMat] = useState({ titulo: '', url: '' });

  return (
    <div className="editor-aula-form">
      <form
        className="grade-form"
        onSubmit={(e) => {
          e.preventDefault();
          void tentar(
            () => api.admin.salvarAula(a.id, { titulo: a.titulo, descricao: a.descricao, previa: a.previa, duracao_seg: lerDuracao(dur) }),
            'Aula salva.',
          ).then(fechar);
        }}
      >
        <Campo rotulo="Título" required value={a.titulo} onChange={(e) => setA({ ...a, titulo: e.target.value })} />
        <Campo rotulo="Duração (min:seg)" value={dur} onChange={(e) => setDur(e.target.value)} placeholder="12:30" />
        <div className="campo campo-largo">
          <label htmlFor={`desc-${a.id}`}>Descrição</label>
          <textarea id={`desc-${a.id}`} rows={3} value={a.descricao} onChange={(e) => setA({ ...a, descricao: e.target.value })} />
        </div>
        <label className="interruptor">
          <input type="checkbox" checked={a.previa} onChange={(e) => setA({ ...a, previa: e.target.checked })} />
          <span>Aula grátis (prévia para quem não comprou)</span>
        </label>
        <div className="linha">
          <button className="botao botao-cheio">Salvar aula</button>
          <button
            type="button"
            className="botao perigo"
            onClick={() => confirm(`Apagar a aula "${aula.titulo}"?`) && void tentar(() => api.admin.apagarAula(aula.id), 'Aula apagada.')}
          >
            Apagar
          </button>
        </div>
      </form>

      <h4>Vídeo</h4>
      {aula.video ? (
        <p className="dica">
          Publicado em {new Date(aula.video.publicado_em).toLocaleString('pt-BR')} ({aula.video.qualidades.map((q) => `${q}p`).join(', ')}).
          Para trocar, publique de novo: o vídeo antigo deixa de funcionar.
        </p>
      ) : (
        <p className="dica">Esta aula ainda não tem vídeo.</p>
      )}
      <p className="dica">
        No seu computador (com ffmpeg instalado), na pasta do projeto:
        <code className="comando">npm run video:publicar -w api -- --aula {aula.id} "caminho/do/video.mp4"</code>
        O vídeo é convertido em 360p/720p/1080p, criptografado e enviado. A duração da aula é atualizada sozinha.
      </p>

      <h4>Materiais de apoio</h4>
      <ul className="materiais">
        {aula.materiais.map((m) => (
          <li key={m.id}>
            <a href={m.url} target="_blank" rel="noreferrer noopener">📄 {m.titulo}</a>
            <button className="link" onClick={() => void tentar(() => api.admin.apagarMaterial(m.id), 'Material removido.')}>remover</button>
          </li>
        ))}
      </ul>
      <form
        className="linha-form"
        onSubmit={(e) => {
          e.preventDefault();
          void tentar(() => api.admin.criarMaterial(aula.id, mat.titulo, mat.url), 'Material adicionado.').then(() => setMat({ titulo: '', url: '' }));
        }}
      >
        <Campo rotulo="Nome do material" required value={mat.titulo} onChange={(e) => setMat({ ...mat, titulo: e.target.value })} />
        <Campo rotulo="Link (https://…)" type="url" required value={mat.url} onChange={(e) => setMat({ ...mat, url: e.target.value })} />
        <button className="botao">Adicionar</button>
      </form>
    </div>
  );
}

function NovaAula({ aoCriar }: { aoCriar: (titulo: string) => Promise<void> }) {
  const [titulo, setTitulo] = useState('');
  return (
    <form
      className="nova-aula"
      onSubmit={(e) => {
        e.preventDefault();
        void aoCriar(titulo).then(() => setTitulo(''));
      }}
    >
      <input placeholder="+ Nova aula neste módulo" aria-label="Título da nova aula" minLength={2} required value={titulo} onChange={(e) => setTitulo(e.target.value)} />
    </form>
  );
}

const perguntaVazia = (): PerguntaAdmin => ({ enunciado: '', opcoes: ['', ''], correta: 0, explicacao: '' });

/** Quiz do fim do módulo: 2 a 5 opções por pergunta; a certa é marcada no círculo. Salvar troca a lista inteira. */
function EditorQuiz({ modulo, aoSalvar }: { modulo: ModuloAdmin; aoSalvar: () => void }) {
  const avisar = useAvisar();
  const [perguntas, setPerguntas] = useState<PerguntaAdmin[] | null>(null);
  useEffect(() => {
    api.admin.quiz(modulo.id).then((l) => setPerguntas(l.length ? l : [perguntaVazia()]), (e: Error) => avisar(e.message, 'erro'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulo.id]);
  if (!perguntas) return <div className="esqueleto" />;

  const mudar = (i: number, p: Partial<PerguntaAdmin>) => setPerguntas(perguntas.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const limpas = perguntas!
      .filter((p) => p.enunciado.trim())
      .map((p) => ({ ...p, opcoes: p.opcoes.map((o) => o.trim()) }));
    try {
      const r = await api.admin.salvarQuiz(modulo.id, limpas);
      avisar(r.perguntas ? `Quiz salvo com ${r.perguntas} perguntas.` : 'Quiz removido.');
      aoSalvar();
    } catch (err) {
      avisar((err as Error).message, 'erro');
    }
  }

  return (
    <form className="editor-quiz" onSubmit={(e) => void salvar(e)}>
      <p className="dica">O aluno passa acertando 70% e ganha 30 pontos (uma vez). Pergunta sem enunciado é descartada.</p>
      {perguntas.map((p, i) => (
        <fieldset key={i} className="editor-pergunta">
          <legend>Pergunta {i + 1}</legend>
          <Campo rotulo="Enunciado" value={p.enunciado} maxLength={500} onChange={(e) => mudar(i, { enunciado: e.target.value })} />
          {p.opcoes.map((o, j) => (
            <div key={j} className="editor-opcao">
              <input
                type="radio"
                name={`certa-${modulo.id}-${i}`}
                checked={p.correta === j}
                onChange={() => mudar(i, { correta: j })}
                aria-label={`Opção ${j + 1} é a certa`}
              />
              <input
                value={o}
                required={!!p.enunciado.trim()}
                maxLength={200}
                placeholder={`Opção ${j + 1}`}
                aria-label={`Opção ${j + 1}`}
                onChange={(e) => mudar(i, { opcoes: p.opcoes.map((x, k) => (k === j ? e.target.value : x)) })}
              />
              {p.opcoes.length > 2 && (
                <button
                  type="button"
                  className="icone"
                  aria-label={`Tirar opção ${j + 1}`}
                  onClick={() =>
                    mudar(i, {
                      opcoes: p.opcoes.filter((_, k) => k !== j),
                      correta: p.correta === j ? 0 : p.correta > j ? p.correta - 1 : p.correta,
                    })
                  }
                >
                  ✕
                </button>
              )}
            </div>
          ))}
          {p.opcoes.length < 5 && (
            <button type="button" className="link" onClick={() => mudar(i, { opcoes: [...p.opcoes, ''] })}>
              + opção
            </button>
          )}
          <Campo rotulo="Explicação (aparece depois de responder)" value={p.explicacao} maxLength={1000} onChange={(e) => mudar(i, { explicacao: e.target.value })} />
          <button type="button" className="link perigo" onClick={() => setPerguntas(perguntas.filter((_, j) => j !== i))}>
            Apagar pergunta
          </button>
        </fieldset>
      ))}
      <div className="linha">
        <button type="button" className="botao" onClick={() => setPerguntas([...perguntas, perguntaVazia()])}>
          + Pergunta
        </button>
        <button className="botao botao-cheio">Salvar quiz</button>
      </div>
    </form>
  );
}
