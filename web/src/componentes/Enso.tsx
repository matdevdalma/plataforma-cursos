/**
 * Ensō: o círculo zen pintado num traço só, com começo e fim que não se encontram.
 * O traço é uma espiral leve (o raio diminui um pouco ao longo da volta), e um filtro
 * de ruído deixa as bordas irregulares, como tinta de pincel. Desenha-se sozinho ao aparecer.
 */
function espiral() {
  const pontos: string[] = [];
  const passos = 90;
  for (let i = 0; i <= passos; i++) {
    const t = i / passos;
    const ang = ((-70 + t * 325) * Math.PI) / 180; // 325° de volta: sobra um vão
    const r = 78 - t * 9;
    pontos.push(`${(100 + r * Math.cos(ang)).toFixed(1)} ${(100 + r * Math.sin(ang)).toFixed(1)}`);
  }
  return `M${pontos.join(' L')}`;
}
const CAMINHO = espiral();

export function Enso({ className, id }: { className?: string; id: string }) {
  return (
    <svg className={className} viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <filter id={id} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="5" />
        </filter>
      </defs>
      <g filter={`url(#${id})`}>
        <path className="enso-traco" d={CAMINHO} pathLength={1} />
        <path className="enso-seco" d={CAMINHO} pathLength={1} />
      </g>
    </svg>
  );
}
