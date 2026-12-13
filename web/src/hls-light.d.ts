// A versão "light" do hls.js tem a mesma API da completa, mas não publica tipos próprios.
declare module 'hls.js/light' {
  export * from 'hls.js';
  export { default } from 'hls.js';
}
