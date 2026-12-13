import { useEffect, useState } from 'react';

/**
 * Rotas com # (ex.: /#/aula/12). O servidor só precisa entregar o index.html,
 * e o link continua funcionando ao recarregar a página.
 */
const ler = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);

export function useRota() {
  const [partes, setPartes] = useState(ler);
  useEffect(() => {
    const mudou = () => {
      setPartes(ler());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', mudou);
    return () => window.removeEventListener('hashchange', mudou);
  }, []);
  return partes;
}

export const ir = (caminho: string) => {
  window.location.hash = caminho;
};
