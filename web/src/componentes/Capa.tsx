import { Enso } from './Enso';

/**
 * Capa do curso. Se o criador não enviou imagem, desenhamos uma: degradê em tons quentes
 * (cada curso sorteia um a partir do próprio slug, sempre o mesmo para o mesmo curso)
 * e um ensō pintado. Assim a vitrine nunca fica com "imagem quebrada".
 */
const PALETAS = [
  ['#8a2f17', '#3a1409', '#140a07'], // vermelho do salmão
  ['#8c5a1f', '#3b230c', '#130c07'], // dourado do gergelim
  ['#2f4a3a', '#14241b', '#0a0f0c'], // verde da alga nori
  ['#6b2a3a', '#2c1018', '#120709'], // vinho do gengibre
  ['#28405e', '#101b2a', '#090d13'], // azul do mar
];

function paleta(texto: string) {
  let h = 0;
  for (const c of texto) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETAS[h % PALETAS.length]!;
}

export function Capa({ slug, url, pequena = false }: { slug: string; titulo?: string; url?: string | null; pequena?: boolean }) {
  if (url) return <img className={`capa${pequena ? ' capa-pequena' : ''}`} src={url} alt="" loading="lazy" />;
  const [a, b, c] = paleta(slug);
  return (
    <div
      className={`capa capa-gerada${pequena ? ' capa-pequena' : ''}`}
      style={{ background: `radial-gradient(120% 100% at 75% 20%, ${a}, ${b} 55%, ${c})` }}
    >
      <Enso className="capa-enso" id={`pincel-${slug}-${pequena ? 'p' : 'g'}`} />
    </div>
  );
}
