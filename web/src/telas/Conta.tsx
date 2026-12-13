import { useState, type FormEvent } from 'react';
import { api, ErroApi } from '../api';
import { useAvisar } from '../componentes/Avisos';
import { Campo, MensagemErro } from '../componentes/Campo';
import { MedidorSenha } from '../componentes/MedidorSenha';
import { dataHora, nomeAparelho } from '../formato';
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
    </main>
  );
}
