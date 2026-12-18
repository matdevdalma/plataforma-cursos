import { useState, type FormEvent } from 'react';
import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Campo, MensagemErro } from '../componentes/Campo';
import { MedidorSenha } from '../componentes/MedidorSenha';
import { dataHora, nomeAparelho, reais } from '../formato';
import { useSessao } from '../sessao';
import { useCarregar } from '../usar-carregar';

export function Conta() {
  const { usuario } = useSessao();
  const avisar = useAvisar();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [erro, setErro] = useState<{ mensagem: string; problemas: string[] } | null>(null);
  const sessoes = useCarregar(api.sessoes, []);

  async function trocar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    try {
      await api.trocarSenha(atual, nova);
      setAtual('');
      setNova('');
      avisar('Senha trocada. Os outros aparelhos foram desconectados.');
      sessoes.recarregar();
    } catch (err) {
      if (err instanceof ErroApi) setErro({ mensagem: err.message, problemas: err.problemas });
    }
  }

  return (
    <main className="pagina pagina-estreita">
      <h1 className="revelar">Minha conta</h1>
      <section className="painel revelar">
        <h2>Dados</h2>
        <p>
          <strong>{usuario!.nome}</strong>
          <br />
          {usuario!.email}
        </p>
      </section>

      <section className="painel revelar">
        <h2>Trocar senha</h2>
        <form onSubmit={trocar} className="pilha">
          <Campo rotulo="Senha atual" type="password" autoComplete="current-password" required value={atual} onChange={(e) => setAtual(e.target.value)} />
          <Campo
            rotulo="Senha nova"
            type="password"
            autoComplete="new-password"
            required
            value={nova}
            onChange={(e) => setNova(e.target.value)}
            extra={<MedidorSenha senha={nova} dadosPessoais={[usuario!.nome, usuario!.email]} />}
          />
          <MensagemErro erro={erro} />
          <button className="botao botao-cheio">Salvar senha nova</button>
        </form>
      </section>

      <section className="painel revelar">
        <h2>Aparelhos conectados</h2>
        <p className="dica">Por segurança, cada conta fica conectada em no máximo 3 aparelhos. Ao entrar num quarto, o mais antigo sai.</p>
        <ul className="aparelhos">
          {sessoes.dados?.map((s) => (
            <li key={s.id}>
              <div>
                <strong>{nomeAparelho(s.aparelho)}</strong> {s.atual && <span className="etiqueta">este aparelho</span>}
                <small>
                  Último uso {dataHora(s.usada_em)} · IP {s.ip || '?'}
                </small>
              </div>
              {!s.atual && (
                <button
                  className="botao botao-pequeno"
                  onClick={async () => {
                    await api.encerrarSessao(s.id);
                    sessoes.recarregar();
                  }}
                >
                  Desconectar
                </button>
              )}
            </li>
          ))}
        </ul>
        {(sessoes.dados?.length ?? 0) > 1 && (
          <button
            className="botao"
            onClick={async () => {
              await api.sairDosOutros();
              sessoes.recarregar();
              avisar('Os outros aparelhos foram desconectados.');
            }}
          >
            Sair de todos os outros aparelhos
          </button>
        )}
      </section>

      <MinhasCompras />
      <MeusDados />
    </main>
  );
}

const NOMES_STATUS: Record<string, string> = {
  aprovado: 'Pago',
  recusado: 'Recusado',
  cancelado: 'Cancelado',
  reembolsado: 'Reembolsado',
  contestado: 'Contestado',
};
const NOMES_METODO: Record<string, string> = { pix: 'Pix', cartao: 'Cartão', credit_card: 'Cartão', debit_card: 'Débito', gratis: 'Cupom' };

function MinhasCompras() {
  const avisar = useAvisar();
  const { atualizar } = useSessao();
  const { dados: pedidos, recarregar } = useCarregar(api.meusPedidos, []);

  async function reembolsar(codigo: string, titulo: string) {
    const motivo = prompt(`Pedir o reembolso de "${titulo}"? O acesso ao curso termina na hora.\n\nSe quiser, conte o motivo (opcional):`);
    if (motivo === null) return;
    try {
      await api.pedirReembolso(codigo, motivo);
      avisar('Reembolso feito. O valor volta pelo mesmo meio de pagamento.');
      recarregar();
      await atualizar();
    } catch (e) {
      avisar((e as ErroApi).message, 'erro');
    }
  }

  if (!pedidos?.length) return null;
  return (
    <section className="painel revelar" id="compras">
      <h2>Minhas compras</h2>
      <ul className="compras">
        {pedidos.map((p) => (
          <li key={p.codigo}>
            <div>
              <strong>{p.titulo}</strong>
              <small>
                {dataHora(p.criado_em)} · {reais(p.total_centavos)}
                {p.metodo && ` · ${NOMES_METODO[p.metodo] ?? p.metodo}`}
                {p.pode_reembolsar && p.garantia_ate && ` · garantia até ${new Date(p.garantia_ate).toLocaleDateString('pt-BR')}`}
              </small>
            </div>
            <span className={`etiqueta ${p.status === 'aprovado' ? 'etiqueta-ok' : ''}`}>{NOMES_STATUS[p.status] ?? p.status}</span>
            {p.pode_reembolsar && (
              <button className="botao botao-pequeno" onClick={() => void reembolsar(p.codigo, p.titulo)}>
                Pedir reembolso
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** LGPD: baixar tudo o que a plataforma guarda e excluir a conta. */
function MeusDados() {
  const { usuario, atualizar } = useSessao();
  const avisar = useAvisar();
  const [excluindo, setExcluindo] = useState(false);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<{ mensagem: string; problemas: string[] } | null>(null);

  async function excluir(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    try {
      await api.excluirConta(senha);
      avisar('Conta excluída. Até mais!');
      await atualizar();
      window.location.hash = '/entrar';
    } catch (err) {
      if (err instanceof ErroApi) setErro({ mensagem: err.message, problemas: err.problemas });
    }
  }

  return (
    <section className="painel revelar">
      <h2>Privacidade e dados</h2>
      <p className="dica">
        Veja o que guardamos na <a href="#/privacidade">política de privacidade</a>.
      </p>
      <div className="linha">
        <a className="botao" href="/api/conta/dados" download>
          Baixar meus dados
        </a>
        {usuario!.papel !== 'admin' && !excluindo && (
          <button className="botao perigo" onClick={() => setExcluindo(true)}>
            Excluir minha conta
          </button>
        )}
      </div>
      {excluindo && (
        <form className="pilha zona-perigo" onSubmit={(e) => void excluir(e)}>
          <p>
            <strong>Não dá para desfazer.</strong> Você perde o acesso aos cursos (inclusive os comprados), seus pontos, anotações e
            certificados. Seus comentários viram “[removido]”. Se ainda estiver na garantia, peça o reembolso antes.
          </p>
          <Campo rotulo="Digite sua senha para confirmar" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
          <MensagemErro erro={erro} />
          <div className="linha">
            <button className="botao perigo">Excluir definitivamente</button>
            <button type="button" className="botao" onClick={() => setExcluindo(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
