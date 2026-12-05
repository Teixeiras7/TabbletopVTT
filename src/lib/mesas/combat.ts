import "server-only";
import { CHANGED_MEANWHILE } from "@/lib/db/guarded";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, combats, gameTables, scenes, tokens } from "@/lib/db/schema";
import { getCatalogIndex } from "@/lib/catalog/db";
import { evaluateCharacter, type CatalogIndex } from "@/lib/engine/character";
import { endsRound, isSeenTurn, nextTurn, rollInitiative, type CombatState, type Initiative, type SeenTurn } from "@/lib/engine/combat";
import { sendChatRolls } from "./chat";
import { isTableMember, startTurnState, turnStartState } from "./characters";
import { choicesSchema, detailsSchema } from "./character-schemas";

// Combate da cena: o Mestre inicia (todos no mapa rolam iniciativa), o dono do personagem da vez (ou o Mestre)
// encerra o turno, e o Mestre encerra o combate. O estado fica em `combates` (só o servidor lê); gravar ali sobe
// `cenas.versao` (trigger), e o mapa de cada um busca o que mudou.

type Result = { ok: true } | { ok: false; error: string };

async function sceneInfo(sceneId: string) {
  const [row] = await db
    .select({ tableId: scenes.tableId, combat: combats.state, ownerId: gameTables.ownerId })
    .from(scenes)
    .innerJoin(gameTables, eq(scenes.tableId, gameTables.id))
    .leftJoin(combats, eq(combats.sceneId, scenes.id))
    .where(eq(scenes.id, sceneId))
    .limit(1);
  return row ?? null;
}

/** Personagens no mapa da cena (uma query; a ficha só é calculada em `withInitiative`, para quem vai rolar). */
function onMap(sceneId: string) {
  return db
    .select({ id: characters.id, name: characters.name, ownerId: characters.ownerId, choices: characters.choices, details: characters.details, xp: characters.xp })
    .from(tokens)
    .innerJoin(characters, eq(tokens.characterId, characters.id))
    .where(eq(tokens.sceneId, sceneId));
}

/** Bônus de Iniciativa de cada um, calculado pela ficha. */
function withInitiative(idx: CatalogIndex, rows: Awaited<ReturnType<typeof onMap>>) {
  return rows.map((r) => {
    const choices = choicesSchema.safeParse(r.choices);
    const details = detailsSchema.safeParse(r.details);
    const sheet = choices.success && details.success ? evaluateCharacter(idx, choices.data, details.data, r).sheet : null;
    return { characterId: r.id, name: r.name, ownerId: r.ownerId, bonus: sheet?.derived.initiative ?? 0 };
  });
}

/** Cartão de iniciativa no chat: total grande, nome embaixo; o detalhe dos dados aparece ao passar o mouse. */
const initiativeCards = (list: Initiative[]) =>
  list.map((i) => ({ title: "Iniciativa", total: i.total, label: i.name, detail: `2d6 (${i.rolls.join(" + ")}) + ${i.bonus} = ${i.total}`, dice: i.rolls }));

const json = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

/**
 * Grava (ou apaga, com `next` null) o combate só se ele ainda for o lido (`seen`: rodada, vez e ordem inteiros;
 * null = sem combate, ou seja, começar: só um começa). Dois "Encerrar turno" juntos avançam um turno só;
 * "Encerrar combate" no meio de um turno não é desfeito por ele.
 */
const writeCombat = (sceneId: string, seen: CombatState | null, next: CombatState | null) =>
  seen === null
    ? sql`insert into ${combats} (cena_id, estado) values (${sceneId}, ${json(next)}::jsonb) on conflict (cena_id) do nothing returning 1`
    : next === null
      ? sql`delete from ${combats} where ${combats.sceneId} = ${sceneId} and ${combats.state} = ${json(seen)}::jsonb returning 1`
      : sql`update ${combats} set estado = ${json(next)}::jsonb where ${combats.sceneId} = ${sceneId} and ${combats.state} = ${json(seen)}::jsonb returning 1`;

async function save(sceneId: string, seen: CombatState, combat: null) {
  return (await db.execute(writeCombat(sceneId, seen, combat))).length > 0;
}

/**
 * Passa a vez e libera o turno de quem começa (ações zeradas, rodada de magia) num comando SQL só: o Postgres faz
 * as duas gravações juntas ou nenhuma (sem transação: o driver roda sem pipelining, src/lib/db/index.ts). A cena só
 * grava se o combate ainda for o lido (guarda da 2B), e a ficha só é zerada se a cena gravou. Assim o aviso da vez
 * (Realtime da cena) nunca chega antes das ações zeradas. Se o jogador gravou a ficha no mesmo instante, a vez vale
 * e o zeramento é refeito logo em seguida (startTurnState tenta 3 vezes).
 */
async function saveTurn(sceneId: string, seen: CombatState | null, next: CombatState) {
  const characterId = next.order[next.turn]?.characterId;
  const start = characterId ? await turnStartState(characterId) : null;
  const [row] = await db.execute<{ scene: number; sheet: number }>(sql`
    with scene as (${writeCombat(sceneId, seen, next)}), sheet as (
      update ${characters} set ${sql.identifier(characters.state.name)} = ${json(start?.state)}::jsonb
      where ${start ? sql`${characters.id} = ${characterId} and ${characters.state} is not distinct from ${json(start.seen)}::jsonb` : sql`false`}
        and exists (select 1 from scene)
      returning 1
    )
    select (select count(*) from scene)::int as scene, (select count(*) from sheet)::int as sheet`);
  if (!row?.scene) return false;
  if (start && !row.sheet && characterId) await startTurnState(characterId);
  return true;
}

const CHANGED = { ok: false as const, error: CHANGED_MEANWHILE };

export async function startCombat(sceneId: string, userId: string): Promise<Result> {
  const scene = await sceneInfo(sceneId);
  if (!scene || scene.ownerId !== userId) return { ok: false, error: "Só o Mestre inicia o combate." };
  if (scene.combat) return { ok: false, error: "O combate já começou." };
  const [rows, idx] = await Promise.all([onMap(sceneId), getCatalogIndex()]);
  if (rows.length === 0) return { ok: false, error: "Coloque os personagens no mapa antes de iniciar." };
  const order = rollInitiative(withInitiative(idx, rows));
  const state: CombatState = { round: 1, turn: 0, order };
  if (!(await saveTurn(sceneId, null, state))) return { ok: false, error: "O combate já começou." }; // só um início vale
  await sendChatRolls(scene.tableId, userId, initiativeCards(order));
  return { ok: true };
}

/**
 * Encerra o turno da vez e passa para o próximo (ao virar a rodada, entra quem chegou ao mapa no meio). `seen`: a vez
 * que o usuário via; se ela já passou (outro clique, ou outra pessoa encerrou antes), recusa: o clique não pula turnos.
 */
export async function endTurn(sceneId: string, userId: string, seen: SeenTurn): Promise<Result> {
  // Cena e quem está no mapa em paralelo; a ficha só é calculada para quem entra no combate ao virar a rodada.
  const [scene, present] = await Promise.all([sceneInfo(sceneId), onMap(sceneId)]);
  if (!scene?.combat) return { ok: false, error: "Não há combate." };
  if (!isSeenTurn(scene.combat, seen)) return CHANGED;
  const current = scene.combat.order[scene.combat.turn];
  const owner = present.find((f) => f.id === current?.characterId)?.ownerId;
  // O dono só enquanto participa da mesa: quem saiu ou foi expulso não encerra mais o turno do personagem.
  const allowed = scene.ownerId === userId || (owner === userId && (await isTableMember(scene.tableId, userId)));
  if (!allowed) return { ok: false, error: "Só o dono do personagem da vez ou o Mestre encerra o turno." };

  const inOrder = new Set(scene.combat.order.map((i) => i.characterId));
  const newcomers = present.filter((f) => !inOrder.has(f.id));
  const stillOnMap = new Set(present.map((f) => f.id));
  // Vira a rodada pela ordem de AGORA (quem saiu do mapa não conta): só então quem chegou no meio rola e entra.
  const joining = newcomers.length && endsRound(scene.combat, stillOnMap) ? rollInitiative(withInitiative(await getCatalogIndex(), newcomers)) : [];
  const next = nextTurn(scene.combat, stillOnMap, joining);
  if (next.order.length === 0) return (await save(sceneId, scene.combat, null)) ? { ok: true } : CHANGED;
  if (!(await saveTurn(sceneId, scene.combat, next))) return CHANGED;
  await sendChatRolls(scene.tableId, userId, initiativeCards(joining));
  return { ok: true };
}

/** Encerra o combate, só se ainda estiver na vez que o Mestre via (`seen`): se a vez passou, ele confere e repete. */
export async function endCombat(sceneId: string, userId: string, seen: SeenTurn): Promise<Result> {
  const scene = await sceneInfo(sceneId);
  if (!scene || scene.ownerId !== userId) return { ok: false, error: "Só o Mestre encerra o combate." };
  if (!scene.combat) return { ok: true };
  if (!isSeenTurn(scene.combat, seen)) return CHANGED;
  return (await save(sceneId, scene.combat, null)) ? { ok: true } : CHANGED;
}

