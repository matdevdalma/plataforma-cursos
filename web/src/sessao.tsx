import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, quandoPerderSessao } from './api';
import type { Config, Usuario } from './tipos';

interface ValorSessao {
  usuario: Usuario | null;
  config: Config | null;
  /** Pergunta à API quem está logado (depois de entrar, cadastrar, redefinir). */
  atualizar: () => Promise<void>;
  sair: () => Promise<void>;
  setConfig: (c: Config) => void;
}

const Contexto = createContext<ValorSessao | null>(null);

/**
 * Quem está logado. Não há token no navegador: o cookie httpOnly vai sozinho em cada pedido,
 * e /api/auth/eu diz de quem ele é. Ao abrir o site perguntamos uma vez.
 */
export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [pronto, setPronto] = useState(false);

  const atualizar = useCallback(async () => {
    setUsuario(await api.eu().catch(() => null));
  }, []);

  useEffect(() => {
    quandoPerderSessao(() => setUsuario(null));
    Promise.all([atualizar(), api.config().then(setConfig).catch(() => {})]).finally(() => setPronto(true));
  }, [atualizar]);

  // A cor do criador vira a cor de destaque do site inteiro.
  useEffect(() => {
    if (!config) return;
    document.documentElement.style.setProperty('--destaque', config.cor_primaria);
    document.title = config.nome;
  }, [config]);

  const sair = useCallback(async () => {
    await api.sair().catch(() => {});
    setUsuario(null);
    window.location.hash = '/entrar';
  }, []);

  if (!pronto) return <div className="carregando-tela" aria-label="Carregando" />;
  return <Contexto.Provider value={{ usuario, config, atualizar, sair, setConfig }}>{children}</Contexto.Provider>;
}

export function useSessao() {
  const v = useContext(Contexto);
  if (!v) throw new Error('useSessao fora do ProvedorSessao');
  return v;
}
