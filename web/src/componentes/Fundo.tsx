import { useEffect } from 'react';

/**
 * Fundo vivo do site inteiro (nunca cor sólida):
 *  - uma luz quente que segue o mouse/dedo, com atraso suave;
 *  - manchas de "tinta" que derivam devagar e se deslocam com a rolagem (paralaxe);
 *  - ondas seigaiha (padrão japonês) e grão de papel por cima.
 * Tudo em CSS; aqui só atualizamos 3 variáveis (--mx, --my, --rolagem) a cada quadro.
 * Com "reduzir movimento" ligado no aparelho, a luz fica parada.
 */
export function Fundo() {
  useEffect(() => {
    const raiz = document.documentElement;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let alvoX = 0.5, alvoY = 0.3, x = alvoX, y = alvoY, quadro = 0;

    const mover = (e: PointerEvent) => {
      alvoX = e.clientX / window.innerWidth;
      alvoY = e.clientY / window.innerHeight;
    };
    const animar = () => {
      x += (alvoX - x) * 0.06; // vai chegando aos poucos: dá o efeito de "luz com peso"
      y += (alvoY - y) * 0.06;
      raiz.style.setProperty('--mx', `${(x * 100).toFixed(2)}%`);
      raiz.style.setProperty('--my', `${(y * 100).toFixed(2)}%`);
      raiz.style.setProperty('--rolagem', String(window.scrollY));
      quadro = requestAnimationFrame(animar);
    };
    window.addEventListener('pointermove', mover, { passive: true });
    quadro = requestAnimationFrame(animar);
    return () => {
      window.removeEventListener('pointermove', mover);
      cancelAnimationFrame(quadro);
    };
  }, []);

  return (
    <div className="fundo" aria-hidden="true">
      <div className="fundo-tinta fundo-tinta-1" />
      <div className="fundo-tinta fundo-tinta-2" />
      <div className="fundo-luz" />
      <div className="fundo-ondas" />
      <div className="fundo-grao" />
    </div>
  );
}

/**
 * Elementos com a classe "revelar" aparecem suavemente ao entrar na tela.
 * Um MutationObserver percebe os elementos novos (ex.: a lista de cursos que chega da API
 * depois que a tela já abriu) e entrega cada um ao IntersectionObserver, que avisa quando
 * ele entrou na área visível.
 */
export function useRevelar() {
  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      document.documentElement.classList.add('sem-revelar');
      return;
    }
    const visivel = new IntersectionObserver(
      (entradas) => {
        for (const e of entradas) {
          if (e.isIntersecting) {
            e.target.classList.add('visivel');
            visivel.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -6% 0px' },
    );
    const procurar = () => document.querySelectorAll('.revelar:not(.visivel)').forEach((el) => visivel.observe(el));
    const novos = new MutationObserver(procurar);
    novos.observe(document.body, { childList: true, subtree: true });
    procurar();
    return () => {
      novos.disconnect();
      visivel.disconnect();
    };
  }, []);
}

/** Cartão que inclina levemente na direção do mouse (efeito 3D). */
export function inclinar(e: React.PointerEvent<HTMLElement>) {
  if (e.pointerType !== 'mouse') return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width - 0.5;
  const py = (e.clientY - r.top) / r.height - 0.5;
  el.style.setProperty('--rx', `${(-py * 6).toFixed(2)}deg`);
  el.style.setProperty('--ry', `${(px * 8).toFixed(2)}deg`);
  el.style.setProperty('--px', `${((px + 0.5) * 100).toFixed(1)}%`);
  el.style.setProperty('--py', `${((py + 0.5) * 100).toFixed(1)}%`);
}

export function soltar(e: React.PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
}
