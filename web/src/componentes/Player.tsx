import type Hls from 'hls.js/light';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { api, ErroApi } from '../api';
import { relogio } from '../formato';
import type { Reproducao } from '../tipos';
import { protegerComMarca } from './MarcaDagua';

const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const INTERVALO_SINAL_MS = 30_000;

type Estado = { tipo: 'carregando' } | { tipo: 'pronto' } | { tipo: 'parado'; mensagem: string; podeRetomar: boolean } | { tipo: 'erro'; mensagem: string };

/** O que a página consegue fazer com o player (as anotações usam: "onde estou?" e "vá para 1:35"). */
export interface ControlePlayer {
  tempo(): number;
  ir(segundo: number): void;
}

interface Props {
  aulaId: number;
  /** Chamado quando o SERVIDOR confirma que a aula foi concluída (assistiu 85% de verdade), com os pontos ganhos. */
  aoConcluir: (pontos: number) => void;
  aoTerminar?: () => void;
  controle?: RefObject<ControlePlayer | null>;
}

/**
 * Player protegido. O vídeo chega em HLS criptografado (hls.js monta no navegador);
 * a playlist e a chave só saem para esta reprodução, com o cookie deste aluno.
 *
 * A cada 30 s (e ao pausar) manda um "sinal" com a posição. O servidor:
 *  - guarda onde parou (continuar depois);
 *  - soma o tempo REALMENTE assistido e conclui a aula aos 85%;
 *  - responde "inativa" se a conta começou a assistir em outro aparelho.
 */
export function Player({ aulaId, aoConcluir, aoTerminar, controle }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const rep = useRef<Reproducao | null>(null);
  const tocouDesdeSinal = useRef(false);
  const concluiu = useRef(false);
  // A página pode passar uma função nova a cada render; guardamos a última sem reiniciar o player.
  const aoConcluirRef = useRef(aoConcluir);
  aoConcluirRef.current = aoConcluir;

  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });
  const [marca, setMarca] = useState<Reproducao['marca'] | null>(null);
  const [tocando, setTocando] = useState(false);
  const [tempo, setTempo] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const [carregado, setCarregado] = useState(0);
  const [velocidade, setVelocidade] = useState(1);
  const [volume, setVolume] = useState(1);
  const [mudo, setMudo] = useState(false);
  const [niveis, setNiveis] = useState<{ indice: number; altura: number }[]>([]);
  const [nivel, setNivel] = useState(-1); // -1 = automático
  const [cheia, setCheia] = useState(false);
  const [controles, setControles] = useState(true);
  const [menu, setMenu] = useState<'velocidade' | 'qualidade' | null>(null);
  const [versao, setVersao] = useState(0); // muda para recomeçar a reprodução

  // ------------------------------------------------------------ sinal
  const sinal = useCallback(async () => {
    const r = rep.current;
    const v = video.current;
    if (!r || !v) return;
    const assistindo = tocouDesdeSinal.current;
    tocouDesdeSinal.current = !v.paused;
    try {
      const res = await api.sinal(r.token, Math.floor(v.currentTime), assistindo);
      if (!res.ativa) {
        v.pause();
        hls.current?.destroy();
        rep.current = null;
        if (res.motivo === 'sem_sinal') setVersao((x) => x + 1); // ficou parado muito tempo: recomeça quieto
        else setEstado({ tipo: 'parado', mensagem: 'Sua conta começou a assistir em outro aparelho.', podeRetomar: true });
        return;
      }
      if (res.concluida && !concluiu.current) {
        concluiu.current = true;
        aoConcluirRef.current(res.pontos ?? 0);
      }
    } catch {
      /* sem internet: tenta no próximo sinal */
    }
  }, []);

  // ---------------------------------------------------- iniciar/carregar
  useEffect(() => {
    let vivo = true;
    const v = video.current!;
    setEstado({ tipo: 'carregando' });

    (async () => {
      let r: Reproducao;
      try {
        r = await api.iniciarReproducao(aulaId);
      } catch (e) {
        if (vivo) setEstado({ tipo: 'erro', mensagem: (e as ErroApi).message });
        return;
      }
      if (!vivo) return api.encerrarReproducao(r.token);
      rep.current = r;
      setMarca(r.marca);

      // Versão "light": sem legendas, áudio alternativo e DRM (não usamos); a descriptografia AES-128 está nela.
      const { default: HlsJs } = await import('hls.js/light');
      if (!vivo) return;
      if (HlsJs.isSupported()) {
        const h = new HlsJs({ startPosition: r.posicao, maxBufferLength: 30, enableWorker: true });
        hls.current = h;
        h.on(HlsJs.Events.MANIFEST_PARSED, (_e, d) => {
          setNiveis(d.levels.map((l, i) => ({ indice: i, altura: l.height })).sort((a, b) => b.altura - a.altura));
          setEstado({ tipo: 'pronto' });
        });
        h.on(HlsJs.Events.ERROR, (_e, d) => {
          if (!d.fatal) return;
          if (d.response?.code === 409) return void sinal(); // o sinal descobre o motivo e avisa
          if (d.response?.code === 403) return setEstado({ tipo: 'erro', mensagem: 'Seu acesso a esta aula terminou.' });
          if (d.type === HlsJs.ErrorTypes.NETWORK_ERROR) return h.startLoad();
          if (d.type === HlsJs.ErrorTypes.MEDIA_ERROR) return h.recoverMediaError();
          setEstado({ tipo: 'erro', mensagem: 'Não foi possível tocar o vídeo. Recarregue a página.' });
        });
        h.loadSource(r.master);
        h.attachMedia(v);
      } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
        // Safari do iPhone toca HLS sozinho (e manda o cookie para a playlist e a chave).
        v.src = r.master;
        v.addEventListener('loadedmetadata', () => (v.currentTime = r.posicao), { once: true });
        setEstado({ tipo: 'pronto' });
      } else {
        setEstado({ tipo: 'erro', mensagem: 'Este navegador não toca o vídeo. Use Chrome, Edge, Firefox ou Safari atualizados.' });
      }
    })();

    const timer = window.setInterval(() => void sinal(), INTERVALO_SINAL_MS);
    return () => {
      vivo = false;
      clearInterval(timer);
      const r = rep.current;
      if (r) {
        void api.sinal(r.token, Math.floor(v.currentTime), tocouDesdeSinal.current).catch(() => {});
        api.encerrarReproducao(r.token);
      }
      rep.current = null;
      hls.current?.destroy();
      hls.current = null;
    };
  }, [aulaId, versao, sinal]);

  // ------------------------------------------- controle para a página
  useEffect(() => {
    if (!controle) return;
    controle.current = {
      tempo: () => Math.floor(video.current?.currentTime ?? 0),
      ir: (s) => {
        const v = video.current;
        if (!v) return;
        v.currentTime = s;
        if (v.paused) void v.play().catch(() => {});
        caixa.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    };
    return () => {
      controle.current = null;
    };
  }, [controle]);

  // ------------------------------------------------------ marca d'água
  useEffect(() => {
    if (!marca || !caixa.current) return;
    return protegerComMarca(caixa.current, `${marca.nome} · ${marca.email} · ${marca.codigo}`, () => {
      video.current?.pause();
      setEstado({ tipo: 'parado', mensagem: 'A marca d’água do vídeo foi alterada. Recarregue a página para continuar.', podeRetomar: false });
    });
  }, [marca]);

  // ------------------------------------- pausa ao trocar de aba/minimizar
  useEffect(() => {
    const f = () => {
      if (document.hidden && video.current && !video.current.paused) {
        video.current.pause();
        void sinal();
      }
    };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [sinal]);

  // -------------------------------------------------------- controles
  const alternar = () => {
    const v = video.current;
    if (!v || estado.tipo !== 'pronto') return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };
  const pular = (s: number) => {
    const v = video.current;
    if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + s));
  };
  const mudarVelocidade = (x: number) => {
    if (video.current) video.current.playbackRate = x;
    setVelocidade(x);
    setMenu(null);
  };
  const mudarNivel = (n: number) => {
    if (hls.current) hls.current.currentLevel = n;
    setNivel(n);
    setMenu(null);
  };
  const mudarVolume = (x: number) => {
    const v = video.current;
    if (!v) return;
    v.volume = x;
    v.muted = x === 0;
  };
  const telaCheia = () => {
    const c = caixa.current;
    if (!c) return;
    // Tela cheia na CAIXA (não no <video>): a marca d'água vai junto.
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (c.requestFullscreen) void c.requestFullscreen().catch(() => setCheia((x) => !x));
    else setCheia((x) => !x); // iPhone: não tem fullscreen de elemento; ocupa a tela via CSS
  };
  useEffect(() => {
    const f = () => setCheia(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);

  // Atalhos de teclado (quando não está digitando num campo).
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(alvo.tagName) || alvo.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
      const v = video.current;
      if (!v) return;
      const acoes: Record<string, () => void> = {
        ' ': alternar, k: alternar,
        ArrowLeft: () => pular(-5), ArrowRight: () => pular(5),
        j: () => pular(-10), l: () => pular(10),
        ArrowUp: () => mudarVolume(Math.min(1, v.volume + 0.1)), ArrowDown: () => mudarVolume(Math.max(0, v.volume - 0.1)),
        m: () => (v.muted = !v.muted), f: telaCheia,
        '>': () => mudarVelocidade(VELOCIDADES.find((x) => x > v.playbackRate) ?? 2),
        '<': () => mudarVelocidade([...VELOCIDADES].reverse().find((x) => x < v.playbackRate) ?? 0.5),
      };
      const acao = acoes[e.key];
      if (!acao) return;
      e.preventDefault();
      acao();
      mostrarControles();
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  });

  // Esconde os controles depois de 2,5 s parado (enquanto toca).
  const esconder = useRef<number>(0);
  const mostrarControles = () => {
    setControles(true);
    clearTimeout(esconder.current);
    esconder.current = window.setTimeout(() => {
      if (video.current && !video.current.paused) {
        setControles(false);
        setMenu(null);
      }
    }, 2500);
  };

  const v = video.current;
  return (
    <div
      ref={caixa}
      className={`player${cheia ? ' player-cheio' : ''}${controles || !tocando ? ' com-controles' : ''}`}
      onPointerMove={mostrarControles}
      onContextMenu={(e) => e.preventDefault()}
    >
      <video
        ref={video}
        className="player-video"
        playsInline
        disablePictureInPicture
        controlsList="nodownload noremoteplayback"
        draggable={false}
        onClick={alternar}
        onDoubleClick={telaCheia}
        onPlay={() => {
          setTocando(true);
          tocouDesdeSinal.current = true;
          mostrarControles();
        }}
        onPause={() => {
          setTocando(false);
          setControles(true);
          void sinal();
        }}
        onEnded={() => {
          void sinal();
          aoTerminar?.();
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setTempo(el.currentTime);
          if (!el.paused) tocouDesdeSinal.current = true;
          if (el.buffered.length) setCarregado(el.buffered.end(el.buffered.length - 1));
        }}
        onDurationChange={(e) => setDuracao(e.currentTarget.duration || 0)}
        onRateChange={(e) => setVelocidade(e.currentTarget.playbackRate)}
        onVolumeChange={(e) => {
          setVolume(e.currentTarget.volume);
          setMudo(e.currentTarget.muted);
        }}
      />

      {estado.tipo === 'carregando' && <div className="player-aviso"><span className="girando" aria-label="Carregando" /></div>}
      {(estado.tipo === 'parado' || estado.tipo === 'erro') && (
        <div className="player-aviso player-aviso-forte" role="alert">
          <p>{estado.mensagem}</p>
          {estado.tipo === 'parado' && estado.podeRetomar && (
            <button className="botao botao-cheio" onClick={() => setVersao((x) => x + 1)}>
              Assistir aqui
            </button>
          )}
        </div>
      )}

      {estado.tipo === 'pronto' && !tocando && (
        <button className="player-grande" onClick={alternar} aria-label="Assistir">
          ▶
        </button>
      )}

      {estado.tipo === 'pronto' && (
        <div className="player-barra" onPointerDown={(e) => e.stopPropagation()}>
          <div className="player-linha" style={{ ['--carregado' as string]: `${duracao ? (carregado / duracao) * 100 : 0}%`, ['--tempo' as string]: `${duracao ? (tempo / duracao) * 100 : 0}%` }}>
            <input
              type="range"
              aria-label="Posição do vídeo"
              min={0}
              max={duracao || 0}
              step={0.1}
              value={tempo}
              onChange={(e) => {
                if (v) v.currentTime = Number(e.target.value);
              }}
            />
          </div>
          <div className="player-botoes">
            <button onClick={alternar} aria-label={tocando ? 'Pausar' : 'Assistir'}>{tocando ? '❚❚' : '▶'}</button>
            <button onClick={() => pular(-10)} aria-label="Voltar 10 segundos">↺10</button>
            <button onClick={() => pular(10)} aria-label="Avançar 10 segundos">10↻</button>
            <div className="player-volume">
              <button onClick={() => v && (v.muted = !v.muted)} aria-label={mudo ? 'Ligar som' : 'Tirar som'}>{mudo || volume === 0 ? '🔇' : '🔊'}</button>
              <input type="range" aria-label="Volume" min={0} max={1} step={0.05} value={mudo ? 0 : volume} onChange={(e) => mudarVolume(Number(e.target.value))} />
            </div>
            <span className="player-tempo">
              {relogio(tempo)} / {relogio(duracao)}
            </span>
            <span className="espaco" />
            <div className="player-menu">
              <button onClick={() => setMenu(menu === 'velocidade' ? null : 'velocidade')} aria-expanded={menu === 'velocidade'} aria-label="Velocidade">
                {velocidade}x
              </button>
              {menu === 'velocidade' && (
                <ul role="menu">
                  {VELOCIDADES.map((x) => (
                    <li key={x}>
                      <button role="menuitemradio" aria-checked={x === velocidade} onClick={() => mudarVelocidade(x)}>{x}x</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {niveis.length > 1 && (
              <div className="player-menu">
                <button onClick={() => setMenu(menu === 'qualidade' ? null : 'qualidade')} aria-expanded={menu === 'qualidade'} aria-label="Qualidade">
                  {nivel === -1 ? 'Auto' : `${niveis.find((n) => n.indice === nivel)?.altura}p`}
                </button>
                {menu === 'qualidade' && (
                  <ul role="menu">
                    <li><button role="menuitemradio" aria-checked={nivel === -1} onClick={() => mudarNivel(-1)}>Automática</button></li>
                    {niveis.map((n) => (
                      <li key={n.indice}>
                        <button role="menuitemradio" aria-checked={nivel === n.indice} onClick={() => mudarNivel(n.indice)}>{n.altura}p</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <button onClick={telaCheia} aria-label={cheia ? 'Sair da tela cheia' : 'Tela cheia'}>{cheia ? '⤡' : '⤢'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
