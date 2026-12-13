import { useState, type FormEvent } from 'react';
import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Campo } from '../componentes/Campo';
import { Capa } from '../componentes/Capa';
import { dataHora, reais } from '../formato';
import { ir } from '../rota';
import { useSessao } from '../sessao';
import type { Aluno, Config } from '../tipos';
import { useCarregar } from '../usar-carregar';
import { AdminCurso } from './AdminCurso';
import { Cupons, PainelGeral, Vendas } from './AdminVendas';

/** Painel do criador: #/admin (visão geral), /vendas, /cupons, /cursos, /alunos, /aparencia, /curso/:id */
export function Admin({ partes }: { partes: string[] }) {
  const aba = partes[0] ?? 'painel';
  if (aba === 'curso' && partes[1]) return <AdminCurso id={Number(partes[1])} />;
  const tab = (href: string, nome: string, ativa: boolean) => (
    <a href={href} role="tab" aria-selected={ativa} className={ativa ? 'ativo' : ''}>
      {nome}
    </a>
  );
  return (
    <main className="pagina">
      <h1 className="revelar">Painel do criador</h1>
      <nav className="abas abas-links" role="tablist">
        {tab('#/admin', 'Visão geral', aba === 'painel')}
        {tab('#/admin/vendas', 'Vendas', aba === 'vendas')}
        {tab('#/admin/cupons', 'Cupons', aba === 'cupons')}
        {tab('#/admin/cursos', 'Cursos', aba === 'cursos')}
        {tab('#/admin/alunos', 'Alunos', aba === 'alunos')}
        {tab('#/admin/aparencia', 'Aparência', aba === 'aparencia')}
      </nav>
      {aba === 'painel' && <PainelGeral />}
      {aba === 'vendas' && <Vendas />}
      {aba === 'cupons' && <Cupons />}
      {aba === 'cursos' && <ListaCursos />}
      {aba === 'alunos' && <Alunos />}
      {aba === 'aparencia' && <Aparencia />}
    </main>
  );
}

const slugDe = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

function ListaCursos() {
  const avisar = useAvisar();
  const { dados: cursos } = useCarregar(api.admin.cursos, []);
  const [titulo, setTitulo] = useState('');

  async function criar(e: FormEvent) {
    e.preventDefault();
    try {
      const c = await api.admin.criarCurso({ titulo, slug: slugDe(titulo) });
      ir(`/admin/curso/${c.id}`);
    } catch (err) {
      avisar((err as Error).message, 'erro');
    }
  }

  return (
    <>
      <form className="linha-form revelar" onSubmit={criar}>
        <Campo rotulo="Novo curso" placeholder="Ex.: Molhos japoneses" required minLength={3} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        <button className="botao botao-cheio">Criar</button>
      </form>
      <div className="lista-admin">
        {cursos?.map((c) => (
          <a key={c.id} className="item-admin revelar" href={`#/admin/curso/${c.id}`}>
            <Capa slug={c.slug} titulo={c.titulo} url={c.capa_url} pequena />
            <div>
              <strong>{c.titulo}</strong>
              <small>
                {c.total_modulos} módulos · {c.total_aulas} aulas · {c.alunos} alunos · {reais(c.preco_centavos)}
              </small>
            </div>
            <span className={`etiqueta ${c.publicado ? 'etiqueta-ok' : ''}`}>{c.publicado ? 'Publicado' : 'Rascunho'}</span>
          </a>
        ))}
      </div>
    </>
  );
}

function Alunos() {
  const avisar = useAvisar();
  const [busca, setBusca] = useState('');
  const { dados: alunos, recarregar } = useCarregar(() => api.admin.alunos(busca), [busca]);
  const { dados: cursos } = useCarregar(api.admin.cursos, []);
  const [email, setEmail] = useState('');
  const [cursoId, setCursoId] = useState('');
  const [validade, setValidade] = useState('');

  async function liberar(e: FormEvent) {
    e.preventDefault();
    try {
      await api.admin.matricular(email, Number(cursoId), validade ? new Date(`${validade}T23:59:59`).toISOString() : null);
      avisar('Acesso liberado.');
      setEmail('');
      recarregar();
    } catch (err) {
      avisar((err as ErroApi).message, 'erro');
    }
  }

  async function acao(fn: () => Promise<void>, msg: string) {
    try {
      await fn();
      avisar(msg);
      recarregar();
    } catch (err) {
      avisar((err as Error).message, 'erro');
    }
  }

  return (
    <>
      <form className="painel linha-form revelar" onSubmit={liberar}>
        <Campo rotulo="Liberar acesso para (e-mail)" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="campo">
          <label htmlFor="curso-lib">Curso</label>
          <select id="curso-lib" required value={cursoId} onChange={(e) => setCursoId(e.target.value)}>
            <option value="">Escolha…</option>
            {cursos?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.titulo}
              </option>
            ))}
          </select>
        </div>
        <Campo rotulo="Válido até (vazio = vitalício)" type="date" value={validade} onChange={(e) => setValidade(e.target.value)} />
        <button className="botao botao-cheio">Liberar</button>
      </form>

      <Campo rotulo="Buscar aluno" type="search" placeholder="Nome ou e-mail" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div className="tabela-rolagem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Aluno</th>
              <th>Cursos</th>
              <th>Último acesso</th>
              <th>Papel</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {alunos?.map((a: Aluno) => (
              <tr key={a.id} className={a.bloqueado_em ? 'linha-bloqueada' : ''}>
                <td>
                  <strong>{a.nome}</strong>
                  <small>{a.email}</small>
                  {/* Muitos IPs diferentes em 30 dias = provável conta compartilhada. */}
                  {a.ips_30d > 5 && <span className="etiqueta etiqueta-alerta">⚠ {a.ips_30d} IPs em 30 dias</span>}
                  {/* Cada vez que um aparelho derruba o outro no meio do vídeo. Muitas = conta dividida. */}
                  {a.trocas_aparelho_30d > 10 && <span className="etiqueta etiqueta-alerta">⚠ {a.trocas_aparelho_30d} trocas de aparelho</span>}
                </td>
                <td>
                  {a.matriculas.map((m) => (
                    <div key={m.id} className="matricula">
                      <span className={m.revogada_em ? 'riscado' : ''}>{m.curso}</span>
                      {!m.revogada_em && (
                        <button className="link" onClick={() => void acao(() => api.admin.revogar(m.id), 'Acesso revogado.')}>
                          revogar
                        </button>
                      )}
                    </div>
                  ))}
                </td>
                <td>{a.ultimo_acesso ? dataHora(a.ultimo_acesso) : 'nunca'}</td>
                <td>
                  <select
                    aria-label={`Papel de ${a.nome}`}
                    value={a.papel}
                    onChange={(e) => void acao(() => api.admin.usuario(a.id, { papel: e.target.value }), 'Papel alterado.')}
                  >
                    <option value="aluno">Aluno</option>
                    <option value="moderador">Moderador</option>
                    <option value="admin">Admin</option>
                  </select>
                </td>
                <td>
                  <button
                    className="botao botao-pequeno"
                    onClick={() =>
                      void acao(
                        () => api.admin.usuario(a.id, { bloqueado: !a.bloqueado_em }),
                        a.bloqueado_em ? 'Conta reativada.' : 'Conta suspensa e desconectada.',
                      )
                    }
                  >
                    {a.bloqueado_em ? 'Reativar' : 'Suspender'}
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

function Aparencia() {
  const { config, setConfig } = useSessao();
  const avisar = useAvisar();
  const [c, setC] = useState<Config>(config!);
  const mudar = <K extends keyof Config>(k: K, v: Config[K]) => setC((x) => ({ ...x, [k]: v }));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    try {
      setConfig(await api.admin.salvarConfig(c));
      avisar('Aparência salva.');
    } catch (err) {
      avisar((err as Error).message, 'erro');
    }
  }

  return (
    <form className="painel pilha revelar" onSubmit={salvar} style={{ ['--destaque' as string]: c.cor_primaria }}>
      <Campo rotulo="Nome da escola" required value={c.nome} onChange={(e) => mudar('nome', e.target.value)} />
      <Campo rotulo="Frase (aparece na tela de entrar)" value={c.slogan} onChange={(e) => mudar('slogan', e.target.value)} />
      <Campo rotulo="Seu nome" value={c.criador} onChange={(e) => mudar('criador', e.target.value)} />
      <Campo rotulo="Instagram (sem @)" value={c.instagram} onChange={(e) => mudar('instagram', e.target.value.replace('@', ''))} />
      <div className="campo">
        <label htmlFor="cor">Cor de destaque</label>
        <div className="linha">
          <input id="cor" type="color" value={c.cor_primaria} onChange={(e) => mudar('cor_primaria', e.target.value)} />
          <span className="botao botao-cheio">Prévia do botão</span>
        </div>
      </div>
      <Campo
        rotulo="Garantia (dias para pedir reembolso; a lei exige no mínimo 7)"
        type="number"
        min={7}
        max={60}
        value={c.garantia_dias}
        onChange={(e) => mudar('garantia_dias', Number(e.target.value))}
      />
      <label className="interruptor">
        <input type="checkbox" checked={c.cadastro_aberto} onChange={(e) => mudar('cadastro_aberto', e.target.checked)} />
        <span>Qualquer pessoa pode criar conta (vê as aulas grátis). Desligado: só quem comprou.</span>
      </label>
      <button className="botao botao-cheio">Salvar</button>
    </form>
  );
}
