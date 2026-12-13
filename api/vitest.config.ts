import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Cada arquivo de teste sobe um PostgreSQL em memória (PGlite) e calcula hashes scrypt
    // (lentos de propósito). Em paralelo, numa máquina ocupada, 5 s (o padrão) é pouco.
    testTimeout: 20_000,
  },
});
