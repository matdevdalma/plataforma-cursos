import { useState, type FormEvent, type ReactNode } from 'react';
import { api, ErroApi } from '../api';
import { Campo, MensagemErro } from '../componentes/Campo';
import { Enso } from '../componentes/Enso';
import { Marca } from '../componentes/Topo';
import { MedidorSenha, senhaParecForte } from '../componentes/MedidorSenha';
import { ir } from '../rota';
import { useSessao } from '../sessao';

type Erro = { mensagem: string; problemas: string[] } | null;
const comoErro = (e: unknown): Erro =>
  e instanceof ErroApi ? { mensagem: e.message, problemas: e.problemas } : { mensagem: 'Algo deu errado.', problemas: [] };

/** Moldura das telas de acesso: arte à esquerda, formulário à direita. */
function Moldura({ titulo, sub, children }: { titulo: string; sub?: string; children: ReactNode }) {
  const { config } = useSessao();
  return (
    <main className="acesso">
      <section className="acesso-arte" aria-hidden="true">
        <div className="acesso-enso">
          <Enso id="pincel-acesso" />
        </div>
        <p className="acesso-frase">{config?.slogan || 'Aprenda no seu ritmo.'}</p>
        {config?.criador && <p className="acesso-assinatura">— {config.criador}</p>}
      </section>
      <section className="acesso-form">
        <Marca />
        <h1>{titulo}</h1>
        {sub && <p className="acesso-sub">{sub}</p>}
        {children}
      </section>
    </main>
  );
}

export function Entrar() {
  const { atualizar, config } = useSessao();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<Erro>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      await api.entrar(email, senha);
      await atualizar();
      ir('/');
    } catch (err) {
      setErro(comoErro(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Moldura titulo="Entrar" sub="Bem-vindo de volta. Suas aulas estão onde você parou.">
      <form onSubmit={enviar} className="pilha">
        <Campo rotulo="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Campo rotulo="Senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
        <MensagemErro erro={erro} />
        <button className="botao botao-cheio" disabled={enviando}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      <p className="acesso-links">
        <a href="#/esqueci">Esqueci a senha</a>
        {config?.cadastro_aberto && <a href="#/cadastro">Criar conta</a>}
      </p>
    </Moldura>
  );
}

export function Cadastro() {
  const { atualizar } = useSessao();
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [erro, setErro] = useState<Erro>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (senha !== confirma) return setErro({ mensagem: 'As senhas não são iguais.', problemas: [] });
    if (!(await senhaParecForte(senha, [nome, email]))) {
      return setErro({ mensagem: 'Senha fraca', problemas: ['Siga as dicas do medidor até ele ficar verde.'] });
    }
    setEnviando(true);
    try {
      await api.cadastrar(nome, email, senha);
      await atualizar();
      ir('/');
    } catch (err) {
      setErro(comoErro(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Moldura titulo="Criar conta" sub="Leva menos de um minuto.">
      <form onSubmit={enviar} className="pilha">
        <Campo rotulo="Nome" autoComplete="name" required minLength={2} value={nome} onChange={(e) => setNome(e.target.value)} />
        <Campo rotulo="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Campo
          rotulo="Senha"
          type="password"
          autoComplete="new-password"
          required
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          extra={<MedidorSenha senha={senha} dadosPessoais={[nome, email]} />}
        />
        <Campo rotulo="Repita a senha" type="password" autoComplete="new-password" required value={confirma} onChange={(e) => setConfirma(e.target.value)} />
        <p className="dica">
          Ao criar a conta você aceita os <a href="#/termos">termos de uso</a> e a <a href="#/privacidade">política de privacidade</a>.
        </p>
        <MensagemErro erro={erro} />
        <button className="botao botao-cheio" disabled={enviando}>
          {enviando ? 'Criando…' : 'Criar conta'}
        </button>
      </form>
      <p className="acesso-links">
        <a href="#/entrar">Já tenho conta</a>
      </p>
    </Moldura>
  );
}

export function Esqueci() {
  const [email, setEmail] = useState('');
  const [feito, setFeito] = useState('');
  const [erro, setErro] = useState<Erro>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    try {
      setFeito((await api.esqueci(email)).mensagem);
    } catch (err) {
      setErro(comoErro(err));
    }
  }

  return (
    <Moldura titulo="Esqueci a senha" sub="Enviamos um link para você criar uma senha nova.">
      {feito ? (
        <p className="sucesso">{feito}</p>
      ) : (
        <form onSubmit={enviar} className="pilha">
          <Campo rotulo="E-mail da conta" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <MensagemErro erro={erro} />
          <button className="botao botao-cheio">Enviar link</button>
        </form>
      )}
      <p className="acesso-links">
        <a href="#/entrar">Voltar para entrar</a>
      </p>
    </Moldura>
  );
}

export function Redefinir({ token }: { token: string }) {
  const { atualizar } = useSessao();
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<Erro>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    try {
      await api.redefinir(token, senha);
      await atualizar();
      ir('/');
    } catch (err) {
      setErro(comoErro(err));
    }
  }

  return (
    <Moldura titulo="Senha nova" sub="Ao salvar, os outros aparelhos conectados saem da conta.">
      <form onSubmit={enviar} className="pilha">
        <Campo
          rotulo="Senha nova"
          type="password"
          autoComplete="new-password"
          required
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          extra={<MedidorSenha senha={senha} dadosPessoais={[]} />}
        />
        <MensagemErro erro={erro} />
        <button className="botao botao-cheio">Salvar e entrar</button>
      </form>
    </Moldura>
  );
}
