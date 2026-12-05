// Contas de teste para os testes de banco: criadas direto em auth.users (sem e-mail, sem senha), como o Supabase Auth
// cria; a trigger do banco cria o perfil com o apelido. E-mail sempre teste-auto-…@exemplo.test, apagado no fim
// (o perfil e o que depende dele vão junto pelas FKs).
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const TEST_EMAIL_LIKE = "teste-auto-%@exemplo.test";

export async function createTestUser(displayName: string | null, id: string = randomUUID()) {
  const meta = displayName === null ? {} : { display_name: displayName };
  await db.execute(sql`
    insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
    values (${id}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      ${`teste-auto-${id.slice(0, 8)}@exemplo.test`}, ${JSON.stringify(meta)}::jsonb, '{}'::jsonb, now(), now())`);
  return id;
}

export async function deleteTestUsers() {
  await db.execute(sql`delete from auth.users where email like ${TEST_EMAIL_LIKE}`);
}
