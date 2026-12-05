// Cadastro (Etapa 2E): o perfil nasce pela trigger em auth.users, pelo próprio Supabase Auth (Admin API, sem e-mail).
// Apelido válido cadastra; inválido ou repetido (ignorando maiúsculas e acentos) desfaz tudo: nem perfil nem conta.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import { emailForNickname } from "@/lib/db/profiles";
import { deleteTestUsers } from "@/test/users";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const nick = `Joãozinho ${randomUUID().slice(0, 6)}`;

async function signUp(displayName: string | undefined) {
  const email = `teste-auto-${randomUUID().slice(0, 8)}@exemplo.test`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: `Ta1${randomUUID()}`,
    user_metadata: displayName === undefined ? {} : { display_name: displayName },
  });
  const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from auth.users where email = ${email}`);
  return { id: data.user?.id, error, accounts: row!.n };
}

beforeAll(deleteTestUsers);
afterAll(async () => {
  await deleteTestUsers();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

describe("cadastro: perfil criado pela trigger", () => {
  it("apelido válido cadastra, com o perfil e o login pelo apelido", async () => {
    const r = await signUp(`  ${nick} `);
    expect(r.error).toBeNull();
    const [p] = await db.select().from(profiles).where(eq(profiles.id, r.id!));
    expect(p?.displayName).toBe(nick); // sem os espaços das pontas
    expect(await emailForNickname(nick.toUpperCase())).toMatch(/^teste-auto-/);
  });

  it("apelido repetido (maiúsculas, acentos, espaços) desfaz tudo", async () => {
    const same = ` ${nick.toUpperCase().replace("Ã", "A")} `;
    const r = await signUp(same);
    expect(r.error).not.toBeNull();
    expect(r.accounts).toBe(0);
  });

  it("apelido inválido ou ausente desfaz tudo", async () => {
    for (const bad of [undefined, "", "A", "ana@exemplo", "x".repeat(61)]) {
      const r = await signUp(bad);
      expect(r.error, String(bad)).not.toBeNull();
      expect(r.accounts, String(bad)).toBe(0);
    }
  });
});
