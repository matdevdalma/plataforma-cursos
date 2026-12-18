import { useEffect, useState } from 'react';
import { useSessao } from '../sessao';
import { Marca } from './Topo';

/** Topo das páginas abertas (venda, obrigado, certificado, termos) para quem não entrou. */
export function TopoPublico() {
  const { usuario } = useSessao();
  const [rolou, setRolou] = useState(false);
  useEffect(() => {
    const f = () => setRolou(window.scrollY > 12);
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, []);
  if (usuario) return null; // quem entrou já tem o Topo normal
  return (
    <header className={`topo topo-publico${rolou ? ' topo-rolou' : ''}`}>
      <Marca />
      <nav className="topo-publico-links">
        <a href="#/entrar" className="botao botao-pequeno">
          Entrar
        </a>
      </nav>
    </header>
  );
}

/** Rodapé com os documentos da LGPD (sempre visíveis, logado ou não). */
export function Rodape() {
  const { config } = useSessao();
  return (
    <footer className="rodape">
      <span>
        © {new Date().getFullYear()} {config?.nome}
      </span>
      <nav aria-label="Documentos">
        <a href="#/termos">Termos de uso</a>
        <a href="#/privacidade">Privacidade</a>
        {config?.instagram && (
          <a href={`https://instagram.com/${config.instagram}`} target="_blank" rel="noreferrer">
            @{config.instagram}
          </a>
        )}
      </nav>
    </footer>
  );
}
