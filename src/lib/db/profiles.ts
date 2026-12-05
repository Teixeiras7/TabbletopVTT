import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { nicknameKey, profiles } from "@/lib/db/schema";

export async function getProfile(userId: string) {
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  return profile ?? null;
}

/**
 * Idempotente: se o perfil já existir (ex. novo login após confirmação de e-mail), não faz nada. O conflito é só pelo
 * id: apelido repetido (índice único) dá erro em vez de criar uma conta sem perfil em silêncio.
 */
export async function ensureProfile(userId: string, displayName: string) {
  await db.insert(profiles).values({ id: userId, displayName }).onConflictDoNothing({ target: profiles.id });
}

/** Já existe alguém com esse apelido (ignorando maiúsculas, acentos e espaços nas pontas)? */
export async function isNicknameTaken(displayName: string) {
  const [row] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(sql`${nicknameKey(sql`${profiles.displayName}`)} = ${nicknameKey(sql`${displayName}`)}`)
    .limit(1);
  return !!row;
}

/**
 * E-mail da conta para entrar pelo apelido (null se não existe). Só no servidor: o e-mail nunca vai para o
 * navegador, e quem chama responde igual para apelido inexistente e senha errada.
 */
export async function emailForNickname(displayName: string): Promise<string | null> {
  const rows = await db.execute<{ email: string | null }>(sql`
    select u.email from auth.users u join ${profiles} p on p.id = u.id
    where ${nicknameKey(sql`p.nome`)} = ${nicknameKey(sql`${displayName}`)}
    limit 1`);
  return rows[0]?.email ?? null;
}
