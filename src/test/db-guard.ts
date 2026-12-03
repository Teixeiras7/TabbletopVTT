// Trava dos testes de banco (npm run test:db), carregada antes de qualquer teste:
// 1) nunca em produção (Vercel ou NODE_ENV);
// 2) só roda contra o banco marcado como de teste/desenvolvimento em TEST_DB_REF (.env.local), que precisa ser o
//    mesmo projeto da DATABASE_URL. Sem a marca, ou com outro banco, recusa: na dúvida, não toca em nada.
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const url = process.env.DATABASE_URL;
if (process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") {
  throw new Error("test:db recusado: ambiente de produção.");
}
if (!url) throw new Error("test:db recusado: DATABASE_URL ausente.");
const ref = new URL(url).username.split(".")[1] ?? new URL(url).hostname.split(".")[0];
if (!process.env.TEST_DB_REF || process.env.TEST_DB_REF !== ref) {
  throw new Error(
    "test:db recusado: a DATABASE_URL não é o banco marcado como de teste. Ponha TEST_DB_REF=<ref do projeto Supabase de desenvolvimento> no .env.local (nunca o de produção).",
  );
}
