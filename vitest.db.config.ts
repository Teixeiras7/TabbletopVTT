import { defineConfig } from "vitest/config";
import path from "node:path";

// Testes que precisam de Postgres de verdade (corridas entre gravações). Rodam com `npm run test:db`, fora do
// `npm test`, e só depois da trava de src/test/db-guard.ts. Tudo que criam leva TESTE-AUTO e é apagado no fim.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.db.test.ts"],
    setupFiles: ["src/test/db-guard.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "server-only": path.resolve(import.meta.dirname, "./src/test/empty.ts"),
    },
  },
});
