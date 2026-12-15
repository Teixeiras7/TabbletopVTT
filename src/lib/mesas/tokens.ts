import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, combats, creatureImages, creatureInstances, creatures, gameTableMembers, gameTables, scenes, tokens } from "@/lib/db/schema";
import { combatFor, type CombatState, type CombatView } from "@/lib/engine/combat";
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
type SceneView = {
  version: number;
  gridSize: number;
  background: { url: string; width: number | null; height: number | null } | null;
  tokens: TokenView[];
  combat: CombatView | null;
};

/**
 * Tudo do mapa num SELECT só (uma foto do banco: a versão corresponde exatamente aos tokens e ao combate lidos).
 * Confere se o usuário é da mesa da cena (a conexão do servidor ignora o RLS): quem não é recebe null. Criatura
 * oculta sai no próprio SELECT para quem não é o Mestre: nem id, nem nome, nem casa chegam ao jogador.
 */
export async function sceneView(sceneId: string, userId: string): Promise<SceneView | null> {
  const [row] = await db.execute<{
    version: number; grid: number; url: string | null; width: number | null; height: number | null; combat: CombatState | null; tokens: TokenView[];
    master: boolean; revealed: string[]; names: Record<string, string>;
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
      -- O nome atual de cada entrada da iniciativa, pelo id (o combate gravado não guarda nome).
      coalesce((
        select json_object_agg(e->>'id', coalesce(${characters.name}, coalesce(${creatures.name}, ${creatureInstances.creatureId}) || ' #' || ${creatureInstances.number}))
        from jsonb_array_elements(${combats.state}->'order') e
        left join ${characters} on e->>'tipo' = 'personagem' and ${characters.id} = (e->>'id')::uuid
        left join ${creatureInstances} on e->>'tipo' = 'criatura' and ${creatureInstances.id} = (e->>'id')::uuid
        left join ${creatures} on ${creatures.slug} = ${creatureInstances.creatureId}
      ), '{}'::json) as names,
      ${gameTables.ownerId} = ${userId} as master,
      coalesce((select json_agg(${creatureInstances.id}) from ${creatureInstances}
        where ${creatureInstances.tableId} = ${scenes.tableId} and not ${creatureInstances.hidden}), '[]'::json) as revealed
    from ${scenes}
    join ${gameTableMembers} on ${gameTableMembers.tableId} = ${scenes.tableId} and ${gameTableMembers.userId} = ${userId}
    join ${gameTables} on ${gameTables.id} = ${scenes.tableId}
    left join ${combats} on ${combats.sceneId} = ${scenes.id}
    where ${scenes.id} = ${sceneId}`);
  if (!row) return null;
  const combat: CombatView | null = row.combat && { ...row.combat, order: row.combat.order.map((i) => ({ ...i, name: row.names[i.id] ?? "—" })) };
  return {
    version: row.version,
    gridSize: row.grid,
    background: row.url ? { url: row.url, width: row.width, height: row.height } : null,
    tokens: row.tokens,
    // O jogador recebe a ordem sem as criaturas ocultas (nem id, nem nome, nem total; na vez delas, ninguém é o da vez).
    // Emboscada das criaturas: o jogador não vê o combate até o Mestre apertar "Detectados".
    combat:
      !combat || row.master ? combat
      : combat.surprise?.side === "criaturas" ? null
      : combatFor(combat, (i) => i.tipo === "personagem" || row.revealed.includes(i.id)),
  };
}

/** O personagem ou a criatura (instância) de um token. */
export type TokenRef = { kind: TokenView["kind"]; id: string };
export type TokenResult = { ok: true } | { ok: false; error: string };

const refused = (error: string): TokenResult => ({ ok: false, error });
const IN_COMBAT_PLACE = refused("Em combate, só o Mestre põe um token no mapa.");
const IN_COMBAT_REMOVE = refused("Em combate, só o Mestre tira um token do mapa.");
const NOT_YOURS = refused("Só o dono do personagem ou o Mestre mexe neste token.");
const MASTER_ONLY = refused("Só o Mestre mexe nas criaturas.");

/**
 * Quem mexe no token e se é o Mestre. Personagem: o dono ou o Mestre, da mesa da cena. Criatura: só o Mestre (a
 * instância é conferida na gravação: precisa ser da mesa da cena).
 */
async function tokenAccess(board: NonNullable<Awaited<ReturnType<typeof sceneBoard>>>, ref: TokenRef, userId: string) {
  if (ref.kind === "criatura") return board.ownerId === userId ? { isMaster: true } : MASTER_ONLY;
  const a = await loadAccess(ref.id, userId);
  return a && canManage(a) && a.tableId === board.tableId ? { isMaster: a.isMaster } : NOT_YOURS;
}

const refColumn = (ref: TokenRef) => sql.identifier(ref.kind === "personagem" ? tokens.characterId.name : tokens.instanceId.name);
const noCombat = (sceneId: string) => sql`not exists (select 1 from ${combats} where ${combats.sceneId} = ${sceneId})`;

/**
 * Coloca o personagem ou a criatura na casa (ou move, se já está no mapa). Casa fora do tabuleiro real (grid e imagem
 * de fundo da cena) é recusada. Grava só se o tabuleiro ainda for o lido: um grid mudado no meio não deixa o token
 * fora do mapa. Em combate, o jogador só move o token que já está no mapa; pôr um novo, só o Mestre (A8; o movimento
 * pela VEL fica para a fatia 2). Mover e pôr num comando só: o combate que começa no meio já vale.
 */
export async function placeToken(sceneId: string, ref: TokenRef, userId: string, x: number, y: number): Promise<TokenResult> {
  const board = await sceneBoard(sceneId);
  if (!board) return refused("Cena não encontrada.");
  const who = await tokenAccess(board, ref, userId);
  if ("ok" in who) return who;
  if (!insideBoard({ x, y }, board.cells)) return refused("Essa casa fica fora do tabuleiro.");
  const column = refColumn(ref);
  const sameBoard = sql`exists (
    select 1 from ${scenes}
    ${ref.kind === "criatura" ? sql`join ${creatureInstances} on ${creatureInstances.tableId} = ${scenes.tableId} and ${creatureInstances.id} = ${ref.id}` : sql``}
    where ${scenes.id} = ${sceneId} and ${scenes.gridSize} = ${board.gridSize} and ${scenes.backgroundUrl} is not distinct from ${board.url})`;
  const [row] = await db.execute<{ n: number }>(sql`
    with moved as (
      update ${tokens} set x = ${x}, y = ${y}
      where ${tokens.sceneId} = ${sceneId} and ${column} = ${ref.id} and ${sameBoard}
      returning 1
    ), added as (
      insert into ${tokens} (cena_id, ${column}, x, y)
      select ${sceneId}, ${ref.id}, ${x}, ${y}
      where not exists (select 1 from moved) and ${sameBoard} and ${who.isMaster ? sql`true` : noCombat(sceneId)}
      on conflict (cena_id, ${column}) do update set x = excluded.x, y = excluded.y
      returning 1
    )
    select ((select count(*) from moved) + (select count(*) from added))::int as n`);
  if (row && row.n > 0) return { ok: true };
  if (!who.isMaster && (await inCombat(sceneId))) return IN_COMBAT_PLACE;
  return refused(ref.kind === "criatura" ? "Criatura não encontrada nesta mesa." : "O mapa mudou. Tente de novo.");
}

/** Tira do mapa (a criatura continua na mesa, na aba Mestre). Em combate, só o Mestre tira (A8). */
export async function removeToken(sceneId: string, ref: TokenRef, userId: string): Promise<TokenResult> {
  const board = await sceneBoard(sceneId);
  if (!board) return refused("Cena não encontrada.");
  const who = await tokenAccess(board, ref, userId);
  if ("ok" in who) return who;
  const removed = await db.execute(sql`
    delete from ${tokens}
    where ${tokens.sceneId} = ${sceneId} and ${refColumn(ref)} = ${ref.id} and ${who.isMaster ? sql`true` : noCombat(sceneId)}
    returning 1`);
  if (removed.length === 0 && !who.isMaster && (await inCombat(sceneId))) return IN_COMBAT_REMOVE;
  return { ok: true }; // já fora do mapa também é ok
}

async function inCombat(sceneId: string) {
  return (await db.select({ id: combats.sceneId }).from(combats).where(eq(combats.sceneId, sceneId)).limit(1)).length > 0;
}
