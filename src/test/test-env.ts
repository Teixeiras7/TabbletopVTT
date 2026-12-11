// Regra da trava do test:db (usada por db-guard.ts). Devolve o motivo da recusa, ou null se pode rodar.
// Confere o banco (DATABASE_URL) e também o Supabase (NEXT_PUBLIC_SUPABASE_URL): alguns testes criam e apagam
// usuários e arquivos pela API do Supabase com a service role, e esses precisam ser do mesmo projeto de teste.
// (A service role em si não dá para conferir: o formato sb_secret_ não traz o ref. Com a URL certa, uma chave de
// outro projeto só leva 401.)
export function testDbRefusal(env: Record<string, string | undefined>): string | null {
  if (env.VERCEL_ENV === "production" || env.NODE_ENV === "production") {
    return "test:db recusado: ambiente de produção.";
  }
  if (!env.DATABASE_URL) return "test:db recusado: DATABASE_URL ausente.";
  const db = parse(env.DATABASE_URL);
  if (!db) return "test:db recusado: DATABASE_URL inválida.";
  const dbRef = db.username.split(".")[1] ?? db.hostname.split(".")[0];
  if (!env.TEST_DB_REF || env.TEST_DB_REF !== dbRef) {
    return "test:db recusado: a DATABASE_URL não é o banco marcado como de teste. Ponha TEST_DB_REF=<ref do projeto Supabase de desenvolvimento> no .env.local (nunca o de produção).";
  }
  if (!env.NEXT_PUBLIC_SUPABASE_URL) return "test:db recusado: NEXT_PUBLIC_SUPABASE_URL ausente.";
  const supabase = parse(env.NEXT_PUBLIC_SUPABASE_URL);
  if (!supabase) return "test:db recusado: NEXT_PUBLIC_SUPABASE_URL inválida.";
  if (supabase.hostname !== `${env.TEST_DB_REF}.supabase.co`) {
    return "test:db recusado: a NEXT_PUBLIC_SUPABASE_URL não é o projeto marcado como de teste (TEST_DB_REF).";
  }
  return null;
}

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}
