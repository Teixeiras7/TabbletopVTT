// Trava dos testes de banco (npm run test:db), carregada antes de qualquer teste:
// 1) nunca em produção (Vercel ou NODE_ENV);
// 2) só roda contra o projeto marcado como de teste/desenvolvimento em TEST_DB_REF (.env.local): a DATABASE_URL e a
//    NEXT_PUBLIC_SUPABASE_URL precisam ser desse projeto. Sem a marca, ou com outro projeto, recusa: na dúvida,
//    não toca em nada. A regra está em test-env.ts (testada em test-env.test.ts).
import { config } from "dotenv";
import { testDbRefusal } from "./test-env";

config({ path: ".env.local", quiet: true });

const refusal = testDbRefusal(process.env);
if (refusal) throw new Error(refusal);
