import { useCallback, useEffect, useState } from 'react';

/**
 * Busca dados quando a tela abre (e de novo quando as dependências mudam).
 * Devolve: dados, erro, carregando e recarregar().
 * O "vivo" evita gravar a resposta de uma busca antiga que chegou atrasada
 * (ex.: trocou de dia rápido duas vezes na agenda).
 */
export function useCarregar<T>(carregar: () => Promise<T>, dependencias: unknown[]) {
  const [dados, setDados] = useState<T | undefined>(undefined);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro('');
    carregar()
      .then((d) => vivo && setDados(d))
      .catch((e: Error) => vivo && setErro(e.message))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencias, versao]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  return { dados, erro, carregando, recarregar, setDados };
}
