import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, gameTableMembers, scenes, tokens } from "@/lib/db/schema";
import { canManage, loadAccess } from "./characters";
import { insideBoard } from "./map";
import { sceneBoard } from "./queries";

// Personagens no mapa. Todos da mesa veem; só o dono do personagem e o Mestre colocam, movem e tiram.

/** `grid`: tamanho do quadrado da cena quando a posição foi lida (a tela recoloca se o grid já mudou). */
export type TokenView = { id: string; characterId: string; ownerId: string; name: string; imageUrl: string | null; x: number; y: number; grid: number };

/**
 * Tokens da cena, com nome e imagem do personagem. Uma query só, que também confere se o usuário é membro da mesa
 * da cena (a conexão do servidor ignora o RLS): quem não participa recebe lista vazia.
 */
export async function listTokens(sceneId: string, userId: string): Promise<TokenView[]> {
  return db
    .select({ id: tokens.id, characterId: tokens.characterId, ownerId: characters.ownerId, name: characters.name, imageUrl: characters.imageUrl, x: tokens.x, y: tokens.y, grid: scenes.gridSize })
    .from(tokens)
    .innerJoin(characters, eq(tokens.characterId, characters.id))
    .innerJoin(scenes, eq(tokens.sceneId, scenes.id))
    .innerJoin(gameTableMembers, and(eq(gameTableMembers.tableId, scenes.tableId), eq(gameTableMembers.userId, userId)))
    .where(eq(tokens.sceneId, sceneId));
}

/**
 * Coloca o personagem na casa (ou move, se já está no mapa). Casa fora do tabuleiro real (grid e imagem de fundo da
 * cena) é recusada. Grava só se o tabuleiro ainda for o lido: um grid mudado no meio não deixa o token fora do mapa.
 */
export async function placeToken(sceneId: string, characterId: string, userId: string, x: number, y: number) {
  const [a, board] = await Promise.all([loadAccess(characterId, userId), sceneBoard(sceneId)]);
  if (!a || !canManage(a) || !board || a.tableId !== board.tableId) return false;
  if (!insideBoard({ x, y }, board.cells)) return false;
  const written = await db.execute(sql`
    insert into ${tokens} (cena_id, personagem_id, x, y)
    select ${sceneId}, ${characterId}, ${x}, ${y}
    where exists (select 1 from ${scenes} where ${scenes.id} = ${sceneId} and ${scenes.gridSize} = ${board.gridSize} and ${scenes.backgroundUrl} is not distinct from ${board.url})
    on conflict (cena_id, personagem_id) do update set x = excluded.x, y = excluded.y
    returning 1`);
  return written.length > 0;
}

/** Tira o personagem do mapa. */
export async function removeToken(sceneId: string, characterId: string, userId: string) {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return false;
  await db.delete(tokens).where(and(eq(tokens.sceneId, sceneId), eq(tokens.characterId, characterId)));
  return true;
}
