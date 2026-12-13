/** Anel de progresso (0 a 1) com a porcentagem no meio. */
export function Anel({ valor, tamanho = 56 }: { valor: number; tamanho?: number }) {
  const r = 22;
  const volta = 2 * Math.PI * r;
  return (
    <div className="anel" style={{ width: tamanho, height: tamanho }} role="img" aria-label={`${Math.round(valor * 100)}% concluído`}>
      <svg viewBox="0 0 50 50">
        <circle cx="25" cy="25" r={r} className="anel-fundo" />
        <circle cx="25" cy="25" r={r} className="anel-cheio" strokeDasharray={volta} strokeDashoffset={volta * (1 - valor)} />
      </svg>
      <span>{Math.round(valor * 100)}%</span>
    </div>
  );
}
