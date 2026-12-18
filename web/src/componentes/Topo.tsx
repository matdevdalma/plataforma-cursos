import { useEffect, useState } from 'react';
import { primeiroNome } from '../formato';
import { useSessao } from '../sessao';
import { Confirmar } from './Confirmar';

export function Marca() {
  const { config } = useSessao();
  return (
    <a className="marca" href="#/">
      <span className="marca-selo" aria-hidden="true" />
      <span>{config?.nome ?? 'Cursos'}</span>
    </a>
  );
}

export function Topo({ rota }: { rota: string }) {
  const { usuario, sair } = useSessao();
  const [rolou, setRolou] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [confirmarSaida, setConfirmarSaida] = useState(false);

  useEffect(() => {
    const f = () => setRolou(window.scrollY > 12);
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, []);
  useEffect(() => setAberto(false), [rota]);

  if (!usuario) return null;
  const link = (href: string, texto: string, ativo: boolean) => (
    <a href={href} className={ativo ? 'ativo' : ''} aria-current={ativo ? 'page' : undefined}>
      {texto}
    </a>
  );

  return (
    <header className={`topo${rolou ? ' topo-rolou' : ''}`}>
      <Marca />
      <button className="topo-menu" aria-expanded={aberto} aria-label="Menu" onClick={() => setAberto((a) => !a)}>
        <span />
        <span />
      </button>
      <nav className={aberto ? 'aberto' : ''}>
        {link('#/', 'Meus cursos', rota === '' || rota === 'curso' || rota === 'aula')}
        {link('#/comunidade', 'Comunidade', rota === 'comunidade')}
        {link('#/ranking', 'Ranking', rota === 'ranking')}
        {usuario.papel !== 'aluno' && link('#/moderacao', 'Moderação', rota === 'moderacao')}
        {usuario.papel === 'admin' && link('#/admin', 'Painel do criador', rota === 'admin')}
        {link('#/perfil', primeiroNome(usuario.nome), rota === 'perfil' || rota === 'conta')}
        <button className="link" onClick={() => setConfirmarSaida(true)}>
          Sair
        </button>
      </nav>
      <Confirmar
        aberto={confirmarSaida}
        titulo="Tem certeza que deseja sair?"
        texto="Você vai precisar entrar de novo com e-mail e senha."
        confirmar="Sair"
        aoConfirmar={() => {
          setConfirmarSaida(false);
          void sair();
        }}
        aoFechar={() => setConfirmarSaida(false)}
      />
    </header>
  );
}
