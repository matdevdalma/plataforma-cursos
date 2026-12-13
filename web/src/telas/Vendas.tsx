import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ErroApi } from '../api';
import { Campo, MensagemErro } from '../componentes/Campo';
import { Capa } from '../componentes/Capa';
import { inclinar, soltar } from '../componentes/Fundo';
import { Estrelas } from '../componentes/Social';
import { duracao, haQuanto, reais, relogio } from '../formato';
import { ir } from '../rota';
import { useSessao } from '../sessao';
import type { PaginaVenda, PedidoPublico, Preco } from '../tipos';
import { useCarregar } from '../usar-carregar';

type Erro = { mensagem: string; problemas: string[] } | null;
const comoErro = (e: unknown): Erro =>
  e instanceof ErroApi ? { mensagem: e.message, problemas: e.problemas } : { mensagem: 'Algo deu errado.', problemas: [] };

const acesso = (dias: number | null) =>
  dias === null ? 'Acesso vitalício' : dias % 365 === 0 ? `Acesso por ${dias / 365 === 1 ? '1 ano' : `${dias / 365} anos`}` : `Acesso por ${dias} dias`;

/**
 * Página de vendas: #/comprar/:slug (ou #/comprar/:slug/:CUPOM, link pronto para a bio do Instagram).
 * Aberta para todos. O botão leva ao checkout (Mercado Pago ou, sem credenciais, o simulado).
 */
export function PaginaVendas({ slug, cupomInicial }: { slug: string; cupomInicial?: string }) {
  const { dados: c, erro } = useCarregar(() => api.venda(slug), [slug]);
  if (erro) return <main className="pagina"><p className="erro">{erro}</p></main>;
  if (!c) return <main className="pagina"><div className="esqueleto" /></main>;
  return <Venda c={c} cupomInicial={cupomInicial} />;
}

function Venda({ c, cupomInicial }: { c: PaginaVenda; cupomInicial?: string }) {
  const hero = useRef<HTMLElement>(null);
  const [barra, setBarra] = useState(false);

  // A barra de compra (celular) aparece quando o topo sai da tela.
  useEffect(() => {
    if (!hero.current) return;
    const o = new IntersectionObserver(([e]) => setBarra(!e!.isIntersecting), { threshold: 0 });
    o.observe(hero.current);
    return () => o.disconnect();
  }, []);

  const irParaCompra = () => document.getElementById('comprar')?.scrollIntoView({ behavior: 'smooth' });
  const nota = c.avaliacoes.media;

  return (
    <main className="venda">
      <section className="venda-hero" ref={hero}>
        <div className="venda-hero-texto">
          <p className="venda-sobre revelar">
            {c.nome} · com {c.criador}
          </p>
          <h1 className="revelar">{c.titulo}</h1>
          <p className="venda-sub revelar">{c.subtitulo}</p>
          <ul className="venda-numeros revelar" aria-label="Resumo do curso">
            <li>
              <strong>{c.total_aulas}</strong> aulas
            </li>
            <li>
              <strong>{duracao(c.duracao_total)}</strong> de vídeo
            </li>
            {c.alunos >= 5 && (
              <li>
                <strong>{c.alunos}</strong> alunos
              </li>
            )}
            {nota !== null && (
              <li>
                <strong>{nota.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</strong>
                <Estrelas valor={nota} tamanho={13} />
              </li>
            )}
          </ul>
          <div className="venda-acoes revelar">
            {c.tem_acesso ? (
              <a className="botao botao-cheio" href={`#/curso/${c.slug}`}>
                Você já tem este curso: assistir
              </a>
            ) : (
              <button className="botao botao-cheio botao-grande" onClick={irParaCompra}>
                Quero começar · {reais(c.preco_centavos)}
              </button>
            )}
            <span className="venda-garantia-mini">🛡 {c.garantia_dias} dias de garantia</span>
          </div>
        </div>
        <div className="venda-capa revelar" onPointerMove={inclinar} onPointerLeave={soltar}>
          <Capa slug={c.slug} titulo={c.titulo} url={c.capa_url} />
          <span className="venda-capa-brilho" aria-hidden="true" />
        </div>
      </section>

      {c.descricao && <p className="venda-descricao revelar">{c.descricao}</p>}

      <section className="venda-secao">
        <h2 className="revelar">O que você vai aprender</h2>
        <ol className="venda-modulos">
          {c.modulos.map((m, i) => (
            <li key={m.titulo + i} className="venda-modulo revelar" style={{ transitionDelay: `${(i % 4) * 70}ms` }}>
              <span className="venda-modulo-num">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <h3>{m.titulo}</h3>
                <ul>
                  {m.aulas.map((a) => (
                    <li key={a.titulo}>
                      <span>{a.titulo}</span>
                      {a.previa && <span className="etiqueta">Aula grátis</span>}
                      <small>{relogio(a.duracao_seg)}</small>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {c.avaliacoes.depoimentos.length > 0 && (
        <section className="venda-secao">
          <h2 className="revelar">Quem já fez</h2>
          <ul className="depoimentos venda-depoimentos">
            {c.avaliacoes.depoimentos.slice(0, 6).map((d, i) => (
              <li key={d.usuario_id} className="depoimento revelar" style={{ transitionDelay: `${i * 70}ms` }}>
                <Estrelas valor={d.estrelas} tamanho={14} />
                <blockquote>“{d.depoimento}”</blockquote>
                <footer>
                  <strong>{d.nome}</strong> · {haQuanto(d.em)}
                </footer>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="venda-secao venda-incluso revelar">
        <h2>Está incluso</h2>
        <ul>
          <li>🎬 {c.total_aulas} aulas em vídeo, no computador e no celular</li>
          <li>♾ {acesso(c.acesso_dias)}</li>
          <li>💬 Comunidade e dúvidas respondidas por {c.criador}</li>
          <li>🧠 Quiz no fim dos módulos e ranking da turma</li>
          <li>📜 Certificado com código de verificação</li>
        </ul>
      </section>

      {!c.tem_acesso && <Comprar c={c} cupomInicial={cupomInicial} />}

      <section className="venda-secao venda-garantia revelar">
        <div className="selo-garantia" aria-hidden="true">
          <strong>{c.garantia_dias}</strong>
          <span>dias</span>
        </div>
        <div>
          <h2>Garantia incondicional</h2>
          <p>
            Fez o curso e não gostou? Peça o reembolso em até {c.garantia_dias} dias, pela sua conta, sem precisar explicar. O dinheiro volta
            pelo mesmo meio de pagamento.
          </p>
        </div>
      </section>

      <section className="venda-secao venda-faq">
        <h2 className="revelar">Perguntas frequentes</h2>
        {[
          ['Como recebo o acesso?', 'Na hora em que o pagamento é aprovado. Pix aprova em segundos. Se for sua primeira compra, chega um e-mail com o link para criar a senha.'],
          ['Por quanto tempo posso assistir?', `${acesso(c.acesso_dias)}, no seu ritmo. Pode rever as aulas quantas vezes quiser.`],
          ['Posso assistir no celular?', 'Sim. O player funciona no celular, no tablet e no computador.'],
          ['Quais as formas de pagamento?', 'Pix e cartão de crédito em até 12x, pelo Mercado Pago.'],
          ['E se eu não gostar?', `Você tem ${c.garantia_dias} dias de garantia. Peça o reembolso em "Minha conta" → "Minhas compras".`],
        ].map(([p, r]) => (
          <details key={p} className="revelar">
            <summary>{p}</summary>
            <p>{r}</p>
          </details>
        ))}
      </section>

      {!c.tem_acesso && (
        <div className={`venda-barra${barra ? ' visivel' : ''}`} aria-hidden={!barra}>
          <span>
            <small>{c.titulo}</small>
            <strong>{reais(c.preco_centavos)}</strong>
          </span>
          <button className="botao botao-cheio" tabIndex={barra ? 0 : -1} onClick={irParaCompra}>
            Comprar
          </button>
        </div>
      )}
    </main>
  );
}

function Comprar({ c, cupomInicial }: { c: PaginaVenda; cupomInicial?: string }) {
  const [nome, setNome] = useState(c.logado?.nome ?? '');
  const [email, setEmail] = useState(c.logado?.email ?? '');
  const [cupom, setCupom] = useState(cupomInicial ?? '');
  const [preco, setPreco] = useState<Preco | null>(null);
  const [erroCupom, setErroCupom] = useState('');
  const [aceite, setAceite] = useState(false);
  const [erro, setErro] = useState<Erro>(null);
  const [enviando, setEnviando] = useState(false);

  async function aplicar(codigo = cupom) {
    setErroCupom('');
    if (!codigo.trim()) return setPreco(null);
    try {
      setPreco(await api.validarCupom(c.slug, codigo.trim()));
    } catch (e) {
      setPreco(null);
      setErroCupom((e as Error).message);
    }
  }
  // Link com cupom (#/comprar/curso/CUPOM): já aplica.
  useEffect(() => {
    if (cupomInicial) void aplicar(cupomInicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cupomInicial]);

  async function pagar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await api.checkout({
        curso: c.slug,
        ...(c.logado ? {} : { nome: nome.trim(), email: email.trim() }),
        cupom: preco?.cupom ?? undefined,
        aceite: true,
      });
      window.location.href = r.url;
    } catch (err) {
      setErro(comoErro(err));
      setEnviando(false);
    }
  }

  const total = preco?.total ?? c.preco_centavos;
  return (
    <section id="comprar" className="venda-secao venda-comprar revelar">
      <form className="cartao-compra" onSubmit={(e) => void pagar(e)}>
        <h2>Garanta sua vaga</h2>
        <div className="compra-preco">
          {preco && preco.desconto > 0 && <s>{reais(preco.preco)}</s>}
          <strong>{reais(total)}</strong>
          {total > 0 && <small>ou em até 12x no cartão</small>}
        </div>

        {c.logado ? (
          <p className="dica">
            Comprando como <strong>{c.logado.nome}</strong> ({c.logado.email}).
          </p>
        ) : (
          <>
            <Campo rotulo="Seu nome" autoComplete="name" required minLength={2} value={nome} onChange={(e) => setNome(e.target.value)} />
            <Campo
              rotulo="Seu e-mail (o acesso chega nele)"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </>
        )}

        <div className="campo">
          <label htmlFor="cupom">Cupom de desconto</label>
          <div className="linha">
            <input
              id="cupom"
              value={cupom}
              maxLength={30}
              autoCapitalize="characters"
              onChange={(e) => {
                setCupom(e.target.value.toUpperCase());
                setPreco(null);
                setErroCupom('');
              }}
            />
            <button type="button" className="botao" onClick={() => void aplicar()} disabled={!cupom.trim()}>
              Aplicar
            </button>
          </div>
          {erroCupom && <small className="texto-erro">{erroCupom}</small>}
          {preco?.cupom && <small className="texto-ok">Cupom {preco.cupom} aplicado: −{reais(preco.desconto)}</small>}
        </div>

        <label className="aceite">
          <input type="checkbox" required checked={aceite} onChange={(e) => setAceite(e.target.checked)} />
          <span>
            Li e aceito os <a href="#/termos" target="_blank">termos de uso</a> e a <a href="#/privacidade" target="_blank">política de privacidade</a>.
          </span>
        </label>
        <MensagemErro erro={erro} />
        <button className="botao botao-cheio botao-grande" disabled={enviando || !aceite}>
          {enviando ? 'Abrindo o pagamento…' : total === 0 ? 'Liberar meu acesso' : `Pagar ${reais(total)}`}
        </button>
        <p className="compra-seguro">🔒 Pagamento processado pelo Mercado Pago. Não guardamos dados do seu cartão.</p>
      </form>
    </section>
  );
}

/** #/obrigado/:codigo: volta do pagamento. Fica perguntando até o pedido sair de "pendente". */
export function Obrigado({ codigo }: { codigo: string }) {
  const { usuario } = useSessao();
  const [pedido, setPedido] = useState<PedidoPublico | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    let tentativas = 0;
    let espera: number | undefined;
    const buscar = async () => {
      try {
        const p = await api.pedido(codigo);
        if (!vivo) return;
        setPedido(p);
        // Pix/cartão podem levar alguns segundos para o aviso do Mercado Pago chegar.
        if (p.status === 'pendente' && tentativas++ < 100) espera = window.setTimeout(buscar, tentativas < 10 ? 2000 : 6000);
      } catch (e) {
        if (vivo) setErro((e as Error).message);
      }
    };
    void buscar();
    return () => {
      vivo = false;
      window.clearTimeout(espera);
    };
  }, [codigo]);

  if (erro) return <main className="pagina"><p className="erro">{erro}</p></main>;
  if (!pedido) return <main className="pagina"><div className="esqueleto" /></main>;

  const estados = {
    pendente: { icone: '⏳', titulo: 'Aguardando o pagamento', classe: 'espera' },
    aprovado: { icone: '🎉', titulo: 'Pagamento aprovado!', classe: 'ok' },
    recusado: { icone: '✕', titulo: 'Pagamento não aprovado', classe: 'falha' },
    cancelado: { icone: '✕', titulo: 'Pagamento cancelado', classe: 'falha' },
    reembolsado: { icone: '↩', titulo: 'Pedido reembolsado', classe: 'neutro' },
    contestado: { icone: '↩', titulo: 'Pagamento contestado', classe: 'neutro' },
  } as const;
  const e = estados[pedido.status];

  return (
    <main className="pagina pagina-estreita">
      <section className={`obrigado obrigado-${e.classe} revelar`}>
        <span className="obrigado-icone" aria-hidden="true">
          {e.icone}
        </span>
        <h1>{e.titulo}</h1>
        <p className="obrigado-curso">
          {pedido.titulo} · {reais(pedido.total_centavos)}
        </p>

        {pedido.status === 'pendente' && (
          <p role="status">
            Assim que o pagamento for confirmado esta página atualiza sozinha. No Pix leva segundos; boleto e análise do cartão podem
            demorar mais. Pode fechar: o acesso chega por e-mail em <strong>{pedido.email}</strong>.
          </p>
        )}

        {pedido.status === 'aprovado' &&
          (usuario ? (
            <>
              <p>Seu acesso já está liberado. Bom curso!</p>
              <a className="botao botao-cheio botao-grande" href={`#/curso/${pedido.slug}`}>
                Ir para o curso
              </a>
            </>
          ) : pedido.conta_nova ? (
            <>
              <p>
                Criamos sua conta. Enviamos para <strong>{pedido.email}</strong> um link para você criar a senha (vale por 7 dias). Se não
                aparecer, olhe a caixa de spam.
              </p>
              <a className="botao" href="#/esqueci">
                Não chegou? Pedir outro link
              </a>
            </>
          ) : (
            <>
              <p>
                O curso já está na sua conta <strong>{pedido.email}</strong>. Entre para assistir.
              </p>
              <a className="botao botao-cheio botao-grande" href="#/entrar">
                Entrar
              </a>
            </>
          ))}

        {(pedido.status === 'recusado' || pedido.status === 'cancelado') && (
          <>
            <p>Nada foi cobrado. Confira os dados do cartão ou tente pelo Pix.</p>
            <a className="botao botao-cheio" href={`#/comprar/${pedido.slug}`}>
              Tentar de novo
            </a>
          </>
        )}
        {(pedido.status === 'reembolsado' || pedido.status === 'contestado') && <p>O acesso deste pedido foi encerrado.</p>}
      </section>
    </main>
  );
}

/**
 * #/pagamento-simulado/:codigo: o "checkout" de teste, usado enquanto o Mercado Pago não tem
 * credenciais. Passa pelo mesmo processamento do pagamento real.
 */
export function PagamentoSimulado({ codigo }: { codigo: string }) {
  const { dados: p, erro } = useCarregar(() => api.pagamentoSimulado(codigo), [codigo]);
  const [enviando, setEnviando] = useState('');
  const [falha, setFalha] = useState('');

  async function pagar(resultado: 'pix' | 'cartao' | 'recusado') {
    setEnviando(resultado);
    try {
      await api.pagarSimulado(codigo, resultado);
      ir(`/obrigado/${codigo}`);
    } catch (e) {
      setFalha((e as Error).message);
      setEnviando('');
    }
  }

  if (erro) return <main className="pagina pagina-estreita"><p className="erro">{erro}</p></main>;
  if (!p) return <main className="pagina"><div className="esqueleto" /></main>;
  return (
    <main className="pagina pagina-estreita">
      <p className="faixa-teste" role="note">
        <strong>Modo de teste.</strong> Nenhum dinheiro é cobrado. Com o Mercado Pago configurado, aqui abre o checkout dele.
      </p>
      <section className="painel checkout-simulado revelar">
        <h1>Pagamento</h1>
        <p>
          {p.titulo}
          <br />
          <small>{p.email}</small>
        </p>
        <strong className="preco preco-grande">{reais(p.total_centavos)}</strong>
        {p.status === 'pendente' ? (
          <div className="checkout-opcoes">
            <button className="botao botao-cheio" disabled={!!enviando} onClick={() => void pagar('pix')}>
              ◆ Pagar com Pix (aprovado)
            </button>
            <button className="botao" disabled={!!enviando} onClick={() => void pagar('cartao')}>
              ▭ Cartão de crédito (aprovado)
            </button>
            <button className="botao perigo" disabled={!!enviando} onClick={() => void pagar('recusado')}>
              Cartão recusado
            </button>
          </div>
        ) : (
          <p>
            Este pedido já foi processado. <a href={`#/obrigado/${codigo}`}>Ver o pedido</a>
          </p>
        )}
        {falha && <p className="erro">{falha}</p>}
      </section>
    </main>
  );
}
