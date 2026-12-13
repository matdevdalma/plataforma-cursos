/**
 * O ffmpeg gera playlists com nomes relativos ("v360.m3u8", "v360_0001.ts", URI="chave").
 * A API reescreve cada playlist PARA CADA REPRODUÇÃO:
 *  - master: cada qualidade aponta para a rota da reprodução (que confere o cookie);
 *  - variante: a chave aponta para a rota da chave (que confere o cookie) e cada pedaço
 *    vira um link temporário (expira em poucas horas).
 * Assim nada do que o navegador recebe funciona fora daquela conta, por muito tempo.
 */
export function reescreverMaster(texto: string, urlQualidade: (q: string) => string, permitidas: string[]) {
  return texto
    .split(/\r?\n/)
    .map((linha) => {
      const m = linha.match(/^v(\d+)\.m3u8$/);
      if (!m) return linha;
      if (!permitidas.includes(m[1]!)) throw new Error(`Qualidade inesperada na playlist: ${linha}`);
      return urlQualidade(m[1]!);
    })
    .join('\n');
}

export function reescreverVariante(texto: string, urlChave: string, urlPedaco: (nome: string) => string) {
  return texto
    .split(/\r?\n/)
    .map((linha) => {
      if (linha.startsWith('#EXT-X-KEY')) return linha.replace(/URI="[^"]*"/, `URI="${urlChave}"`);
      if (/^v\d+_\d+\.ts$/.test(linha)) return urlPedaco(linha);
      return linha;
    })
    .join('\n');
}
