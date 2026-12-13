export const reais = (centavos: number) =>
  (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** 1084 → "18 min"; 4000 → "1 h 07 min" */
export function duracao(seg: number) {
  const min = Math.round(seg / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** 312 → "5:12" */
export const relogio = (seg: number) => `${Math.floor(seg / 60)}:${String(Math.floor(seg % 60)).padStart(2, '0')}`;

export const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

export const primeiroNome = (nome: string) => nome.split(' ')[0] ?? nome;

/** "Mozilla/5.0 (Windows NT 10.0...) Chrome/..." → "Chrome no Windows" */
export function nomeAparelho(ua: string) {
  const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const so = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return so ? `${nav} no ${so}` : nav;
}

const relativa = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias"; mais de 30 dias vira data. */
export function haQuanto(iso: string, agora = Date.now()) {
  const seg = Math.round((agora - new Date(iso).getTime()) / 1000);
  if (seg < 60) return 'agora';
  if (seg < 3600) return relativa.format(-Math.floor(seg / 60), 'minute');
  if (seg < 86_400) return relativa.format(-Math.floor(seg / 3600), 'hour');
  if (seg < 30 * 86_400) return relativa.format(-Math.floor(seg / 86_400), 'day');
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** "+10 pontos" para os avisos (nada quando não rendeu pontos). */
export const maisPontos = (n: number | undefined) => (n ? ` +${n} pontos` : '');
