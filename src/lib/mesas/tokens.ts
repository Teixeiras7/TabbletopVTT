import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, combats, creatureImages, creatureInstances, creatures, gameTableMembers, gameTables, scenes, tokens } from "@/lib/db/schema";
import { combatFor, type CombatState } from "@/lib/engine/combat";
import { canManage, loadAccess } from "./characters";
import { insideBoard } from "./map";
import { sceneBoard } from "./queries";

// Personagens e criaturas no mapa. Personagem: todos da mesa veem; o dono e o Mestre colocam, movem e tiram.
// Criatura: só o Mestre coloca, move e tira; oculta, só o Mestre vê (o jogador não recebe nada dela).

/**
 * Um token do mapa: de personagem (`characterId`, `ownerId`, imagem) ou de criatura (`instanceId`, "Thrullg #2").
 * `hidden`: criatura oculta, só na resposta do Mestre. `grid`: tamanho do quadrado da cena quando a posição foi lida
 * (a tela recoloca se o grid já mudou).
 */
export type TokenView = {
  id: string;
  kind: "personagem" | "criatura";
  characterId: string | null;
  instanceId: string | null;
  ownerId: string | null;
  name: string;
  imageUrl: string | null;
  /** Número da instância ("#2") para o selo do token; null em personagem. */
  number: number | null;
  x: number;
  y: number;
  grid: number;
  hidden: boolean;
};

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
 * Confere se o usuário é da mesa da cena (a conexão do servidor ignora o RLS): quem não é recebe null. Criatura
 * oculta sai no próprio SELECT para quem não é o Mestre: nem id, nem nome, nem casa chegam ao jogador.
 */
export async function sceneView(sceneId: string, userId: string): Promise<SceneView | null> {
  const [row] = await db.execute<{
    version: number; grid: number; url: string | null; width: number | null; height: number | null; combat: CombatState | null; tokens: TokenView[];
    master: boolean; revealed: string[];
  }>(sql`
    select ${scenes.version} as version, ${scenes.gridSize} as grid, ${scenes.backgroundUrl} as url,
      ${scenes.backgroundWidth} as width, ${scenes.backgroundHeight} as height, ${combats.state} as combat,
      coalesce((
        select json_agg(json_build_object('id', ${tokens.id},
          'kind', case when ${tokens.characterId} is null then 'criatura' else 'personagem' end,
          'characterId', ${tokens.characterId}, 'instanceId', ${tokens.instanceId}, 'ownerId', ${characters.ownerId},
          'name', coalesce(${characters.name}, coalesce(${creatures.name}, ${creatureInstances.creatureId}) || ' #' || ${creatureInstances.number}),
          'imageUrl', coalesce(${characters.imageUrl}, ${creatureImages.imageUrl}), 'number', ${creatureInstances.number}, 'x', ${tokens.x}, 'y', ${tokens.y}, 'grid', ${scenes.gridSize},
          'hidden', coalesce(${creatureInstances.hidden}, false)))
        from ${tokens}
        left join ${characters} on ${characters.id} = ${tokens.characterId}
        left join ${creatureInstances} on ${creatureInstances.id} = ${tokens.instanceId}
        left join ${creatures} on ${creatures.slug} = ${creatureInstances.creatureId}
        left join ${creatureImages} on ${creatureImages.tableId} = ${creatureInstances.tableId} and ${creatureImages.creatureId} = ${creatureInstances.creatureId}
        where ${tokens.sceneId} = ${scenes.id} and (${tokens.instanceId} is null or not ${creatureInstances.hidden} or ${gameTables.ownerId} = ${userId})
      ), '[]'::json) as tokens,
      ${gameTables.ownerId} = ${userId} as master,
      coalesce((select json_agg(${creatureInstances.id}) from ${creatureInstances}
        where ${creatureInstances.tableId} = ${scenes.tableId} and not ${creatureInstances.hidden}), '[]'::json) as revealed
    from ${scenes}
    join ${gameTableMembers} on ${gameTableMembers.tableId} = ${scenes.tableId} and ${gameTableMembers.userId} = ${userId}
    join ${gameTables} on ${gameTables.id} = ${scenes.tableId}
    left join ${combats} on ${combats.sceneId} = ${scenes.id}
    where ${scenes.id} = ${sceneId}`);
  if (!row) return null;
  return {
    version: row.version,
    gridSize: row.grid,
    background: row.url ? { url: row.url, width: row.width, height: row.height } : null,
    tokens: row.tokens,
    // O jogador recebe a ordem sem as criaturas ocultas (nem id, nem nome, nem total; na vez delas, ninguém é o da vez).
    // Emboscada das criaturas: o jogador não vê o combate até o Mestre apertar "Detectados".
    combat:
      !row.combat || row.master ? row.combat
      : row.combat.surprise?.side === "criaturas" ? null
      : combatFor(row.combat, (i) => i.tipo === "personagem" || row.revealed.includes(i.id)),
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

/**
 * Coloca (ou move) a criatura na casa: só o Mestre da mesa, só instância da mesma mesa da cena, casa dentro do
 * tabuleiro real. Grava só se o tabuleiro ainda for o lido (como `placeToken`).
 */
export async function placeCreatureToken(sceneId: string, instanceId: string, userId: string, x: number, y: number) {
  const board = await sceneBoard(sceneId);
  if (!board || board.ownerId !== userId || !insideBoard({ x, y }, board.cells)) return false;
  const written = await db.execute(sql`
    insert into ${tokens} (cena_id, instancia_id, x, y)
    select ${sceneId}, ${instanceId}, ${x}, ${y}
    where exists (
      select 1 from ${scenes} join ${creatureInstances} on ${creatureInstances.tableId} = ${scenes.tableId}
      where ${scenes.id} = ${sceneId} and ${creatureInstances.id} = ${instanceId}
        and ${scenes.gridSize} = ${board.gridSize} and ${scenes.backgroundUrl} is not distinct from ${board.url})
    on conflict (cena_id, instancia_id) do update set x = excluded.x, y = excluded.y
    returning 1`);
  return written.length > 0;
}

/** Tira a criatura do mapa (só o Mestre; ela continua na mesa, na aba Mestre). */
export async function removeCreatureToken(sceneId: string, instanceId: string, userId: string) {
  const board = await sceneBoard(sceneId);
  if (!board || board.ownerId !== userId) return false;
  await db.delete(tokens).where(and(eq(tokens.sceneId, sceneId), eq(tokens.instanceId, instanceId)));
  return true;
}
