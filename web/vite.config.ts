import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    // Os dicionários do medidor de senha passam de 500 KB, mas só baixam nas telas de
    // senha nova (import dinâmico em MedidorSenha.tsx). Não pesam no resto do site.
    chunkSizeWarningLimit: 700,
  },
  server: {
    port: 5173,
    // Em desenvolvimento, /api vai para a API (porta 3333). Front e API ficam na mesma origem,
    // igual em produção (onde a própria API serve o site), então o cookie de sessão funciona.
    proxy: { '/api': 'http://localhost:3333' },
  },
});
