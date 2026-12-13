/**
 * Marca d'água do player. Não impede gravar a tela (nenhum site consegue), mas faz todo
 * vídeo gravado carregar QUEM gravou: nome, e-mail e o código da reprodução (que diz
 * quando e de qual IP foi). Isso desencoraja o vazamento e permite agir quando acontece.
 *
 * Duas camadas:
 *  1. o texto principal, que muda de lugar a cada poucos segundos (difícil de recortar ou borrar);
 *  2. uma trama bem fraca, repetida na tela inteira (sobrevive a recorte e zoom).
 *
 * Os elementos são criados fora do React, direto no DOM. Um MutationObserver vigia:
 * se alguém apagar, esconder ou mudar o estilo da marca pelo DevTools, ela volta.
 * Na 3ª vez, o vídeo pausa.
 *
 * Cuidado que evita loop infinito: enquanto NÓS mexemos na marca, o vigia fica desligado
 * (senão ele veria a própria mudança como "adulteração", consertaria, veria de novo...).
 */
export function protegerComMarca(caixa: HTMLElement, texto: string, aoAdulterar: () => void) {
  const marca = document.createElement('div');
  marca.textContent = texto;
  marca.setAttribute('aria-hidden', 'true');
  const trama = document.createElement('div');
  trama.setAttribute('aria-hidden', 'true');

  const imagemTrama = desenharTrama(texto);
  const estiloTrama =
    `position:absolute;inset:0;z-index:2;pointer-events:none;display:block;visibility:visible;opacity:1;` +
    `background-image:url("${imagemTrama}");background-repeat:repeat;`;
  let estiloMarca = '';
  let classeMarca = 'marca-dagua';
  // O navegador reescreve o cssText do jeito dele (espaços, ";"): comparamos com a versão dele.
  const normal = { marca: '', trama: '' };
  let adulteracoes = 0;

  const opcoes: MutationObserverInit = { childList: true, subtree: true, attributes: true, characterData: true };
  const vigia = new MutationObserver(() => {
    if (intacta()) return;
    adulteracoes++;
    semVigia(aplicar);
    if (adulteracoes >= 3) aoAdulterar();
  });
  /** Roda uma mudança nossa com o vigia desligado (ele não registra o que fizermos). */
  const semVigia = (fn: () => void) => {
    vigia.disconnect();
    fn();
    vigia.observe(caixa, opcoes);
  };

  /** Recoloca tudo exatamente como deve estar. */
  const aplicar = () => {
    if (marca.textContent !== texto) marca.textContent = texto;
    marca.className = classeMarca;
    marca.style.cssText = estiloMarca;
    trama.style.cssText = estiloTrama;
    if (!caixa.contains(trama)) caixa.append(trama);
    if (!caixa.contains(marca)) caixa.append(marca);
    normal.marca = marca.style.cssText;
    normal.trama = trama.style.cssText;
  };

  /** Conferimos o que NÓS aplicamos (estilo inline, classe, texto) e o resultado final na tela. */
  const intacta = () => {
    if (!caixa.contains(marca) || !caixa.contains(trama)) return false;
    if (marca.className !== classeMarca || marca.style.cssText !== normal.marca || trama.style.cssText !== normal.trama) return false;
    if (marca.textContent !== texto) return false;
    const v = getComputedStyle(marca);
    return v.display !== 'none' && v.visibility !== 'hidden';
  };

  const sortearLugar = () => {
    // Inline e completo: mesmo que alguém mexa no CSS da página, isto é o que vale.
    estiloMarca =
      `position:absolute;z-index:3;pointer-events:none;display:block;visibility:visible;` +
      `left:${(4 + Math.random() * 56).toFixed(1)}%;top:${(6 + Math.random() * 74).toFixed(1)}%;`;
  };

  // Entra: aparece (fade-in pelo CSS da classe .visivel) e depois troca de lugar de tempos em tempos.
  sortearLugar();
  semVigia(aplicar);
  const entrar = requestAnimationFrame(() => {
    classeMarca = 'marca-dagua visivel';
    semVigia(aplicar);
  });

  let relogio = 0;
  const agendar = () => {
    relogio = window.setTimeout(() => {
      classeMarca = 'marca-dagua'; // some (fade-out)...
      semVigia(aplicar);
      relogio = window.setTimeout(() => {
        sortearLugar(); // ...e volta em outro lugar
        classeMarca = 'marca-dagua visivel';
        semVigia(aplicar);
        agendar();
      }, 500);
    }, 6000 + Math.random() * 5000);
  };
  agendar();

  return () => {
    vigia.disconnect();
    cancelAnimationFrame(entrar);
    clearTimeout(relogio);
    marca.remove();
    trama.remove();
  };
}

/** Desenha o texto inclinado num canvas e devolve como imagem para repetir (trama). */
function desenharTrama(texto: string) {
  const c = document.createElement('canvas');
  c.width = 420;
  c.height = 220;
  const g = c.getContext('2d');
  if (!g) return '';
  g.translate(210, 110);
  g.rotate(-0.35);
  g.font = '600 15px system-ui, sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.055)';
  g.textAlign = 'center';
  g.fillText(texto, 0, 0);
  return c.toDataURL('image/png');
}
