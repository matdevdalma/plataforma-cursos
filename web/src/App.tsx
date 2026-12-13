import { ProvedorAvisos } from './componentes/Avisos';
import { Fundo, useRevelar } from './componentes/Fundo';
import { Topo } from './componentes/Topo';
import { useRota } from './rota';
import { ProvedorSessao, useSessao } from './sessao';
import { Cadastro, Entrar, Esqueci, Redefinir } from './telas/Acesso';
import { Admin } from './telas/Admin';
import { Aula } from './telas/Aula';
import { Conta } from './telas/Conta';
import { Curso } from './telas/Curso';
import { Comunidade } from './telas/Comunidade';
import { Inicio } from './telas/Inicio';
import { Moderacao } from './telas/Moderacao';
import { Perfil } from './telas/Perfil';
import { Ranking } from './telas/Ranking';

function Telas() {
  const { usuario } = useSessao();
  const [tela = '', ...resto] = useRota();

  // Telas abertas (sem login)
  if (tela === 'redefinir' && resto[0]) return <Redefinir token={resto[0]} />;
  if (!usuario) {
    if (tela === 'cadastro') return <Cadastro />;
    if (tela === 'esqueci') return <Esqueci />;
    return <Entrar />;
  }

  let conteudo;
  if (tela === 'curso' && resto[0]) conteudo = <Curso slug={resto[0]} />;
  else if (tela === 'aula' && resto[0]) conteudo = <Aula id={Number(resto[0])} />;
  else if (tela === 'conta') conteudo = <Conta />;
  else if (tela === 'comunidade') conteudo = <Comunidade partes={resto} />;
  else if (tela === 'ranking') conteudo = <Ranking />;
  else if (tela === 'perfil') conteudo = <Perfil id={resto[0] ? Number(resto[0]) : undefined} />;
  else if (tela === 'moderacao' && usuario.papel !== 'aluno') conteudo = <Moderacao />;
  else if (tela === 'admin' && usuario.papel === 'admin') conteudo = <Admin partes={resto} />;
  else conteudo = <Inicio />;

  return (
    <>
      <Topo rota={tela} />
      {/* key: ao trocar de tela, o React monta tudo de novo (animações de entrada recomeçam) */}
      <div key={`${tela}/${resto.join('/')}`} className="troca-tela">
        {conteudo}
      </div>
    </>
  );
}

export function App() {
  useRevelar();
  return (
    <ProvedorAvisos>
      <Fundo />
      <ProvedorSessao>
        <Telas />
      </ProvedorSessao>
    </ProvedorAvisos>
  );
}
