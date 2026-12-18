import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Campo } from '../componentes/Campo';
import { dataHora, haQuanto, reais } from '../formato';
import type { Cupom } from '../tipos';
import { useCarregar } from '../usar-carregar';

const pct = (n: number) => `${Math.round(n * 100)}%`;
const NOMES_METODO: Record<string, string> = { pix: 'Pix', cartao: 'Cartão', credit_card: 'Cartão', debit_card: 'Débito', ticket: 'Boleto', '?': 'Outro' };
const NOMES_STATUS: Record<string, string> = {
  pendente: 'Pendente', aprovado: 'Pago', recusado: 'Recusado', cancelado: 'Cancelado', reembolsado: 'Reembolsado', contestado: 'Contestado',
};

/** Número grande com rótulo (o "hero number" do painel). */
function Numero({ rotulo, valor, sub }: { rotulo: string; valor: string; sub?: string }) {
  return (
    <div className="numero revelar">
      <small>{rotulo}</small>
      <strong>{valor}</strong>
      {sub && <span>{sub}</span>}
    </div>
  );
}

/** #/admin/painel: visão geral do criador. */
export function PainelGeral() {
  const [curso, setCurso] = useState<number | undefined>(undefined);
  const { dados: p, erro } = useCarregar(() => api.admin.painel(curso), [curso]);
  if (erro) return <p className="erro">{erro}</p>;
  if (!p) return <div className="esqueleto" />;

  return (
    <>
      <div className="numeros">
        <Numero rotulo="Receita (30 dias)" valor={reais(p.receita_30d)} sub={`${p.vendas_30d} vendas`} />
        <Numero rotulo="Alunos com acesso" valor={String(p.ativos)} sub={`${p.ativos_7d} assistiram nos últimos 7 dias`} />
        <Numero rotulo="Esperando moderação" valor={String(p.moderacao)} sub={p.moderacao ? 'abrir a moderação' : 'tudo em dia'} />
        <Numero rotulo="Dúvidas sem resposta" valor={String(p.duvidas.length)} sub="últimos 30 dias" />
      </div>

      {(p.alertas.length > 0 || p.contestados.length > 0) && (
        <section className="painel alerta-painel revelar">
          <h2>⚠ Atenção</h2>
          <ul className="lista-simples">
            {p.alertas.map((a) => (
              <li key={a.id}>
                <strong>{a.nome}</strong> ({a.email}): {a.ips} {a.ips === 1 ? "IP" : "IPs"} e {a.trocas} trocas de aparelho em 30 dias. Pode ser conta compartilhada.{' '}
                <a href={`#/admin/alunos`}>ver alunos</a>
              </li>
            ))}
            {p.contestados.map((c) => (
              <li key={c.codigo}>
                Chargeback de <strong>{c.nome}</strong> ({reais(c.total_centavos)}): o acesso foi revogado automaticamente.
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="painel revelar">
        <div className="painel-cabeca">
          <h2>Retenção por aula</h2>
          {p.cursos.length > 1 && (
            <select aria-label="Curso" value={p.curso_id ?? ''} onChange={(e) => setCurso(Number(e.target.value))}>
              {p.cursos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.titulo}
                </option>
              ))}
            </select>
          )}
        </div>
        <p className="dica">De quem tem acesso, quantos concluíram cada aula. Onde a barra despenca é a aula que pede atenção.</p>
        {p.retencao.length === 0 ? (
          <p className="dica">Sem aulas ainda.</p>
        ) : (
          <ol className="retencao">
            {p.retencao.map((r, i) => {
              const v = r.alunos ? r.concluiram / r.alunos : 0;
              const antes = i > 0 && p.retencao[i - 1]!.alunos ? p.retencao[i - 1]!.concluiram / p.retencao[i - 1]!.alunos : null;
              const queda = antes !== null && antes - v >= 0.2;
              return (
                <li key={r.aula_id}>
                  <span className="retencao-titulo" title={r.modulo}>
                    {i + 1}. {r.titulo}
                  </span>
                  <span className="retencao-barra">
                    <span style={{ width: `${Math.max(v * 100, 0.5)}%` }} />
                  </span>
                  <span className="retencao-valor">
                    {pct(v)} <small>({r.concluiram})</small>
                    {queda && <span className="etiqueta etiqueta-alerta">▼ queda</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="painel revelar">
        <h2>Dúvidas sem resposta da equipe</h2>
        {p.duvidas.length === 0 ? (
          <p className="dica">Nenhuma. Turma bem atendida!</p>
        ) : (
          <ul className="lista-simples">
            {p.duvidas.map((d) => (
              <li key={d.id}>
                <a href={`#/aula/${d.aula_id}`}>
                  <strong>{d.nome}</strong> em “{d.aula}” · {haQuanto(d.criado_em)}
                </a>
                <p>{d.texto}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** #/admin/vendas: receita, gráfico por dia, métodos e a lista de pedidos (com reembolso). */
export function Vendas() {
  const avisar = useAvisar();
  const [dias, setDias] = useState(30);
  const { dados: v, erro, recarregar } = useCarregar(() => api.admin.vendas(dias), [dias]);
  if (erro) return <p className="erro">{erro}</p>;
  if (!v) return <div className="esqueleto" />;

  // Um dia por barra, inclusive os dias sem venda (o buraco também é informação).
  const porDia = new Map(v.por_dia.map((d) => [d.dia, d]));
  const hoje = new Date(Date.now() - 3 * 3600_000);
  const serie = Array.from({ length: Math.min(dias, 90) }, (_, i) => {
    const d = new Date(hoje.getTime() - (Math.min(dias, 90) - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { dia: d, vendas: porDia.get(d)?.vendas ?? 0, receita: porDia.get(d)?.receita ?? 0 };
  });
  const maximo = Math.max(1, ...serie.map((s) => s.receita));
  const totalMetodos = v.por_metodo.reduce((s, m) => s + m.vendas, 0);
  // "credit_card" (Mercado Pago) e "cartao" viram a mesma linha.
  const metodos = [...v.por_metodo.reduce((m, x) => {
    const nome = NOMES_METODO[x.metodo] ?? x.metodo;
    return m.set(nome, (m.get(nome) ?? 0) + x.vendas);
  }, new Map<string, number>())].sort((a, b) => b[1] - a[1]);

  async function reembolsar(codigo: string, nome: string) {
    const motivo = prompt(`Reembolsar o pedido de ${nome}? O acesso ao curso é revogado.\n\nMotivo (opcional):`);
    if (motivo === null) return;
    try {
      await api.admin.reembolsar(codigo, motivo);
      avisar('Reembolsado e acesso revogado.');
      recarregar();
    } catch (e) {
      avisar((e as Error).message, 'erro');
    }
  }

  return (
    <>
      <div className="abas abas-pequenas" role="group" aria-label="Período">
        {[7, 30, 90, 365].map((d) => (
          <button key={d} aria-pressed={dias === d} className={dias === d ? 'ativo' : ''} onClick={() => setDias(d)}>
            {d === 365 ? '1 ano' : `${d} dias`}
          </button>
        ))}
      </div>

      <div className="numeros">
        <Numero rotulo="Receita" valor={reais(v.receita)} sub={`${v.aprovados} vendas`} />
        <Numero rotulo="Ticket médio" valor={reais(v.ticket_medio)} sub={v.descontos ? `${reais(v.descontos)} em cupons` : 'sem cupons'} />
        <Numero rotulo="Reembolsos" valor={pct(v.taxa_reembolso)} sub={`${v.reembolsados} · ${reais(v.valor_reembolsado)}`} />
        <Numero rotulo="Pendentes" valor={String(v.pendentes)} sub="esperando pagamento" />
      </div>

      <section className="painel revelar">
        <h2>Receita por dia</h2>
        <div className="grafico-barras" role="img" aria-label={`Receita por dia nos últimos ${serie.length} dias. Maior dia: ${reais(maximo)}.`}>
          <span className="grafico-eixo" aria-hidden="true">
            <span>{reais(maximo)}</span>
            <span>R$ 0</span>
          </span>
          <div className="grafico-area">
            {serie.map((s) => (
              <span key={s.dia} className="grafico-coluna" tabIndex={-1}>
                <span className="grafico-barra" style={{ height: `${(s.receita / maximo) * 100}%` }} />
                <span className="grafico-dica" role="tooltip">
                  <strong>{new Date(`${s.dia}T12:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</strong>
                  {reais(s.receita)} · {s.vendas} {s.vendas === 1 ? 'venda' : 'vendas'}
                </span>
              </span>
            ))}
          </div>
        </div>
        {totalMetodos > 0 && (
          <p className="metodos">
            {metodos.map(([nome, vendas]) => (
              <span key={nome}>
                <strong>{nome}</strong> {pct(vendas / totalMetodos)}
              </span>
            ))}
          </p>
        )}
      </section>

      <section className="painel revelar">
        <h2>Pedidos</h2>
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Comprador</th>
                <th>Curso</th>
                <th>Valor</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {v.pedidos.map((p) => (
                <tr key={p.codigo}>
                  <td>{dataHora(p.criado_em)}</td>
                  <td>
                    <strong>{p.nome}</strong>
                    <small>{p.email}</small>
                  </td>
                  <td>{p.curso}</td>
                  <td>
                    {reais(p.total_centavos)}
                    <small>
                      {p.metodo ? NOMES_METODO[p.metodo] ?? p.metodo : p.provedor}
                      {p.cupom && ` · ${p.cupom}`}
                    </small>
                  </td>
                  <td>
                    <span className={`etiqueta ${p.status === 'aprovado' ? 'etiqueta-ok' : p.status === 'contestado' ? 'etiqueta-alerta' : ''}`}>
                      {NOMES_STATUS[p.status]}
                    </span>
                    {p.motivo_reembolso && <small>{p.motivo_reembolso}</small>}
                  </td>
                  <td>
                    {p.status === 'aprovado' && (
                      <button className="botao botao-pequeno" onClick={() => void reembolsar(p.codigo, p.nome)}>
                        Reembolsar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** #/admin/cupons */
export function Cupons() {
  const avisar = useAvisar();
  const { dados: cupons, recarregar } = useCarregar(api.admin.cupons, []);
  const { dados: cursos } = useCarregar(api.admin.cursos, []);
  const [novo, setNovo] = useState({ codigo: '', tipo: 'percentual' as Cupom['tipo'], valor: '10', curso_id: '', valido_ate: '', max_usos: '' });

  async function criar(e: FormEvent) {
    e.preventDefault();
    try {
      await api.admin.criarCupom({
        codigo: novo.codigo,
        tipo: novo.tipo,
        valor: novo.tipo === 'percentual' ? Number(novo.valor) : Math.round(Number(novo.valor.replace(',', '.')) * 100),
        curso_id: novo.curso_id ? Number(novo.curso_id) : null,
        valido_ate: novo.valido_ate ? new Date(`${novo.valido_ate}T23:59:59`).toISOString() : null,
        max_usos: novo.max_usos ? Number(novo.max_usos) : null,
      });
      avisar(`Cupom ${novo.codigo.toUpperCase()} criado.`);
      setNovo({ ...novo, codigo: '' });
      recarregar();
    } catch (err) {
      avisar((err as Error).message, 'erro');
    }
  }

  return (
    <>
      <form className="painel grade-form revelar" onSubmit={(e) => void criar(e)}>
        <Campo rotulo="Código" required placeholder="BLACKFRIDAY" value={novo.codigo} onChange={(e) => setNovo({ ...novo, codigo: e.target.value.toUpperCase() })} />
        <div className="campo">
          <label htmlFor="tipo-cupom">Desconto</label>
          <div className="linha">
            <select id="tipo-cupom" value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value as Cupom['tipo'] })}>
              <option value="percentual">%</option>
              <option value="valor">R$</option>
            </select>
            <input aria-label="Valor do desconto" inputMode="decimal" required value={novo.valor} onChange={(e) => setNovo({ ...novo, valor: e.target.value })} />
          </div>
        </div>
        <div className="campo">
          <label htmlFor="curso-cupom">Curso</label>
          <select id="curso-cupom" value={novo.curso_id} onChange={(e) => setNovo({ ...novo, curso_id: e.target.value })}>
            <option value="">Todos</option>
            {cursos?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.titulo}
              </option>
            ))}
          </select>
        </div>
        <Campo rotulo="Válido até (opcional)" type="date" value={novo.valido_ate} onChange={(e) => setNovo({ ...novo, valido_ate: e.target.value })} />
        <Campo rotulo="Limite de usos (opcional)" type="number" min={1} value={novo.max_usos} onChange={(e) => setNovo({ ...novo, max_usos: e.target.value })} />
        <button className="botao botao-cheio">Criar cupom</button>
      </form>

      <div className="tabela-rolagem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Cupom</th>
              <th>Desconto</th>
              <th>Curso</th>
              <th>Usos</th>
              <th>Validade</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cupons?.map((c) => (
              <tr key={c.id} className={c.ativo ? '' : 'linha-bloqueada'}>
                <td>
                  <strong>{c.codigo}</strong>
                </td>
                <td>{c.tipo === 'percentual' ? `${c.valor}%` : reais(c.valor)}</td>
                <td>{c.curso ?? 'Todos'}</td>
                <td>
                  {c.usos}
                  {c.max_usos ? ` / ${c.max_usos}` : ''}
                </td>
                <td>{c.valido_ate ? new Date(c.valido_ate).toLocaleDateString('pt-BR') : 'sem prazo'}</td>
                <td>
                  <button
                    className="botao botao-pequeno"
                    onClick={() => void api.admin.ativarCupom(c.id, !c.ativo).then(recarregar, (e: Error) => avisar(e.message, 'erro'))}
                  >
                    {c.ativo ? 'Desativar' : 'Reativar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
