import { describe, expect, it } from "vitest";
import { testDbRefusal } from "./test-env";

const DB = "postgresql://postgres.devref:x@aws-0-sa-east-1.pooler.supabase.com:6543/postgres";
const ok = { DATABASE_URL: DB, TEST_DB_REF: "devref", NEXT_PUBLIC_SUPABASE_URL: "https://devref.supabase.co" };

describe("trava do test:db", () => {
  it("aceita banco e Supabase do projeto de teste", () => {
    expect(testDbRefusal(ok)).toBeNull();
  });

  it("recusa produção", () => {
    expect(testDbRefusal({ ...ok, VERCEL_ENV: "production" })).toMatch(/produção/);
    expect(testDbRefusal({ ...ok, NODE_ENV: "production" })).toMatch(/produção/);
  });

  it("recusa sem DATABASE_URL, sem TEST_DB_REF ou com banco de outro projeto", () => {
    expect(testDbRefusal({ ...ok, DATABASE_URL: undefined })).toMatch(/DATABASE_URL ausente/);
    expect(testDbRefusal({ ...ok, TEST_DB_REF: undefined })).toMatch(/DATABASE_URL não é/);
    expect(testDbRefusal({ ...ok, TEST_DB_REF: "outro" })).toMatch(/DATABASE_URL não é/);
  });

  it("recusa a URL do Supabase de outro projeto (os testes criam e apagam usuários e arquivos com ela)", () => {
    expect(testDbRefusal({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "https://prodref.supabase.co" })).toMatch(
      /NEXT_PUBLIC_SUPABASE_URL não é/,
    );
  });

  it("exige o host exato <ref>.supabase.co (porta e maiúsculas tudo bem)", () => {
    expect(testDbRefusal({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "https://DEVREF.supabase.co:443" })).toBeNull();
    for (const u of ["https://devref.supabase.co.evil.com", "https://devref.outro.com", "http://devref.localhost"]) {
      expect(testDbRefusal({ ...ok, NEXT_PUBLIC_SUPABASE_URL: u })).toMatch(/NEXT_PUBLIC_SUPABASE_URL não é/);
    }
  });

  it("URL malformada vira recusa, não exceção", () => {
    expect(testDbRefusal({ ...ok, DATABASE_URL: "nao é url" })).toMatch(/inválida/);
    expect(testDbRefusal({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "nao é url" })).toMatch(/inválida/);
  });

  it("recusa sem a URL do Supabase", () => {
    expect(testDbRefusal({ ...ok, NEXT_PUBLIC_SUPABASE_URL: undefined })).toMatch(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});
