import { configDefaults, defineConfig } from "vitest/config";
import path from "node:path";

// Testes só das regras do RPG (engine e catálogo).
export default defineConfig({
  // Os de banco (*.db.test.ts) ficam de fora: rodam só com `npm run test:db` (vitest.db.config.ts).
  test: { environment: "node", include: ["src/**/*.test.ts"], exclude: [...configDefaults.exclude, "src/**/*.db.test.ts"] },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
});
