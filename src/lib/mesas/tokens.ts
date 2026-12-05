import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, combats, gameTableMembers, scenes, tokens } from "@/lib/db/schema";
import type { CombatState } from "@/lib/engine/combat";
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

/** O mapa como cada um o vê: grid, fundo, tokens, combate e a versão da cena (o aviso do Realtime). */
export type SceneView = {
  version: number;
  gridSize: number;
  background: { url: string; width: number | null; height: number | null } | null;
  tokens: TokenView[];
  combat: CombatState | null;
};

/**
 * Tudo do mapa num SELECT só (uma foto do banco: a versão corresponde exatamente aos tokens e ao combate lidos).
 * Confere se o usuário é da mesa da cena (a conexão do servidor ignora o RLS): quem não é recebe null.
 */
export async function sceneView(sceneId: string, userId: string): Promise<SceneView | null> {
  const [row] = await db.execute<{ version: number; grid: number; url: string | null; width: number | null; height: number | null; combat: CombatState | null; tokens: TokenView[] }>(sql`
    select ${scenes.version} as version, ${scenes.gridSize} as grid, ${scenes.backgroundUrl} as url,
      ${scenes.backgroundWidth} as width, ${scenes.backgroundHeight} as height, ${combats.state} as combat,
      coalesce((
        select json_agg(json_build_object('id', ${tokens.id}, 'characterId', ${tokens.characterId}, 'ownerId', ${characters.ownerId},
          'name', ${characters.name}, 'imageUrl', ${characters.imageUrl}, 'x', ${tokens.x}, 'y', ${tokens.y}, 'grid', ${scenes.gridSize}))
        from ${tokens} join ${characters} on ${characters.id} = ${tokens.characterId}
        where ${tokens.sceneId} = ${scenes.id}
      ), '[]'::json) as tokens
    from ${scenes}
    join ${gameTableMembers} on ${gameTableMembers.tableId} = ${scenes.tableId} and ${gameTableMembers.userId} = ${userId}
    left join ${combats} on ${combats.sceneId} = ${scenes.id}
    where ${scenes.id} = ${sceneId}`);
  if (!row) return null;
  return {
    version: row.version,
    gridSize: row.grid,
    background: row.url ? { url: row.url, width: row.width, height: row.height } : null,
    tokens: row.tokens,
    combat: row.combat,
  };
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
