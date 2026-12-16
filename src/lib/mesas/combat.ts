import "server-only";
import { CHANGED_MEANWHILE } from "@/lib/db/guarded";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, combats, creatureInstances, gameTables, scenes, tokens } from "@/lib/db/schema";
import { getCatalog, getCatalogIndex, getCreatures } from "@/lib/catalog/db";
import { evaluateCharacter, type CatalogIndex } from "@/lib/engine/character";
import { creatureLabel } from "@/lib/engine/creature";
import { applyEquipment, readEquipment } from "@/lib/engine/equipment";
import { currentEntry, endsRound, entryKey, isSeenTurn, nextTurn, raceInitiativeBonus, rollInitiative, setTotal, type AmbushSide, type CombatState, type Initiative, type SeenTurn } from "@/lib/engine/combat";
import { sendChatRolls } from "./chat";
import { isTableMember, startTurnState, turnStartState } from "./characters";
import { choicesSchema, detailsSchema } from "./character-schemas";

// Combate da cena: o Mestre inicia (todos no mapa rolam iniciativa: personagens e criaturas, ocultas também), o dono
// do personagem da vez (ou o Mestre) encerra o turno, e o Mestre encerra o combate e o turno das criaturas. O estado
// fica em `combates` (só o servidor lê; o jogador recebe pelo sceneView sem as criaturas ocultas); gravar ali sobe
// `cenas.versao` (trigger), e o mapa de cada um busca o que mudou.

type Result = { ok: true } | { ok: false; error: string };
type Entrant = { tipo: Initiative["tipo"]; id: string; name: string; bonus: number };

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
function charactersOnMap(sceneId: string) {
  return db
    .select({
      id: characters.id,
      name: characters.name,
      ownerId: characters.ownerId,
      choices: characters.choices,
      details: characters.details,
      xp: characters.xp,
      inventory: characters.inventory,
      equipment: characters.equipment,
    })
    .from(tokens)
    .innerJoin(characters, eq(tokens.characterId, characters.id))
    .where(eq(tokens.sceneId, sceneId));
}

/** Criaturas no mapa da cena (ocultas também: o combate é do Mestre; o jogador recebe a ordem filtrada). */
function creaturesOnMap(sceneId: string) {
  return db
    .select({ id: creatureInstances.id, creatureId: creatureInstances.creatureId, number: creatureInstances.number })
    .from(tokens)
    .innerJoin(creatureInstances, eq(tokens.instanceId, creatureInstances.id))
    .where(eq(tokens.sceneId, sceneId));
}

async function onMap(sceneId: string) {
  const [people, creatures] = await Promise.all([charactersOnMap(sceneId), creaturesOnMap(sceneId)]);
  return { people, creatures, keys: new Set([...people.map((p) => `personagem:${p.id}`), ...creatures.map((c) => `criatura:${c.id}`)]) };
}

/** Bônus de Iniciativa: do personagem, o da ficha (com a armadura vestida) mais o racial do teste (Nyss +1); da criatura, o do Bestiário. */
async function entrants(people: Awaited<ReturnType<typeof charactersOnMap>>, creatures: Awaited<ReturnType<typeof creaturesOnMap>>): Promise<Entrant[]> {
  const [idx, catalog, equipmentCatalog]: [CatalogIndex | null, Awaited<ReturnType<typeof getCreatures>> | null, Awaited<ReturnType<typeof getCatalog>> | null] = await Promise.all([
    people.length ? getCatalogIndex() : null,
    creatures.length ? getCreatures() : null,
    people.length ? getCatalog() : null,
  ]);
  const items = new Map((equipmentCatalog?.equipment ?? []).map((e) => [e.slug, e]));
  return [
    ...people.map((r) => {
      const choices = choicesSchema.safeParse(r.choices);
      const details = detailsSchema.safeParse(r.details);
      const base = idx && choices.success && details.success ? evaluateCharacter(idx, choices.data, details.data, r).sheet : null;
      const sheet = base && applyEquipment(base, readEquipment(r.equipment, r.inventory, items), items);
      return { tipo: "personagem" as const, id: r.id, name: r.name, bonus: sheet ? sheet.derived.initiative + raceInitiativeBonus(sheet.race.slug) : 0 };
    }),
    ...creatures.map((c) => {
      const entry = catalog?.get(c.creatureId);
      return { tipo: "criatura" as const, id: c.id, name: creatureLabel(entry?.name ?? c.creatureId, c.number), bonus: entry?.stats.INIC ?? 0 };
    }),
  ];
}

/**
 * Cartão de iniciativa no chat: total grande, nome embaixo; o detalhe dos dados aparece ao passar o mouse. Só de
 * personagem: a iniciativa de criatura nunca vai ao chat (revelaria uma oculta).
 */
const initiativeCards = (list: Initiative[], who: Entrant[]) =>
  list
    .filter((i) => i.tipo === "personagem")
    .map((i) => ({ title: "Iniciativa", total: i.total, label: who.find((e) => entryKey(e) === entryKey(i))!.name, detail: `2d6 (${i.rolls.join(" + ")}) + ${i.bonus} = ${i.total}`, dice: i.rolls }));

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

async function save(sceneId: string, seen: CombatState, combat: CombatState | null) {
  return (await db.execute(writeCombat(sceneId, seen, combat))).length > 0;
}

/**
 * Passa a vez e libera o turno de quem começa num comando SQL só: o Postgres faz as gravações juntas ou nenhuma (sem
 * transação: o driver roda sem pipelining, src/lib/db/index.ts). A cena só grava se o combate ainda for o lido (guarda
 * da 2B), e o resto só se a cena gravou. Personagem: ações zeradas e rodada de magia (se o jogador gravou a ficha no
 * mesmo instante, a vez vale e o zeramento é refeito logo em seguida: startTurnState tenta 3 vezes). Criatura: as
 * ações do turno da instância zeram (o dano fica). Assim o aviso da vez nunca chega antes das ações zeradas.
 */
async function saveTurn(sceneId: string, seen: CombatState | null, next: CombatState) {
  const current = currentEntry(next);
  const characterId = current?.tipo === "personagem" ? current.id : null;
  const instanceId = current?.tipo === "criatura" ? current.id : null;
  const start = characterId ? await turnStartState(characterId) : null;
  const [row] = await db.execute<{ scene: number; sheet: number }>(sql`
    with scene as (${writeCombat(sceneId, seen, next)}), sheet as (
      update ${characters} set ${sql.identifier(characters.state.name)} = ${json(start?.state)}::jsonb
      where ${start ? sql`${characters.id} = ${characterId} and ${characters.state} is not distinct from ${json(start.seen)}::jsonb` : sql`false`}
        and exists (select 1 from scene)
      returning 1
    ), creature as (
      update ${creatureInstances} set estado = estado || '{"actionsUsed": []}'::jsonb
      where ${instanceId ? sql`${creatureInstances.id} = ${instanceId}` : sql`false`} and exists (select 1 from scene)
      returning 1
    )
    select (select count(*) from scene)::int as scene, (select count(*) from sheet)::int as sheet`);
  if (!row?.scene) return false;
  if (start && !row.sheet && characterId) await startTurnState(characterId);
  return true;
}

const CHANGED = { ok: false as const, error: CHANGED_MEANWHILE };

/**
 * Inicia o combate. `ambush`: emboscada (p. 197): só o lado emboscador rola e age, em rodadas surpresa, até o Mestre
 * apertar "Detectados" (`detected`).
 */
export async function startCombat(sceneId: string, userId: string, ambush?: AmbushSide): Promise<Result> {
  const scene = await sceneInfo(sceneId);
  if (!scene || scene.ownerId !== userId) return { ok: false, error: "Só o Mestre inicia o combate." };
  if (scene.combat) return { ok: false, error: "O combate já começou." };
  const map = await onMap(sceneId);
  const people = ambush === "criaturas" ? [] : map.people;
  const creatures = ambush === "personagens" ? [] : map.creatures;
  if (people.length + creatures.length === 0) {
    return { ok: false, error: ambush ? "Coloque no mapa quem vai emboscar antes de iniciar." : "Coloque personagens ou criaturas no mapa antes de iniciar." };
  }
  const who = await entrants(people, creatures);
  const order = rollInitiative(who);
  const state: CombatState = { round: 1, turn: 0, order, ...(ambush && { surprise: { side: ambush } }) };
  if (!(await saveTurn(sceneId, null, state))) return { ok: false, error: "O combate já começou." }; // só um início vale
  await announce(scene.tableId, userId, initiativeCards(order, who));
  return { ok: true };
}

/**
 * Encerra o turno da vez e passa para o próximo (ao virar a rodada, entra quem chegou ao mapa no meio). `seen`: a vez
 * que o usuário via; se ela já passou (outro clique, ou outra pessoa encerrou antes), recusa: o clique não pula turnos.
 * Turno de criatura: só o Mestre encerra.
 */
export async function endTurn(sceneId: string, userId: string, seen: SeenTurn): Promise<Result> {
  // Cena e quem está no mapa em paralelo; a ficha só é calculada para quem entra no combate ao virar a rodada.
  const [scene, map] = await Promise.all([sceneInfo(sceneId), onMap(sceneId)]);
  if (!scene?.combat) return { ok: false, error: "Não há combate." };
  if (!isSeenTurn(scene.combat, seen)) return CHANGED;
  const current = currentEntry(scene.combat);
  const owner = current?.tipo === "personagem" ? map.people.find((f) => f.id === current.id)?.ownerId : undefined;
  // O dono só enquanto participa da mesa: quem saiu ou foi expulso não encerra mais o turno do personagem.
  const allowed = scene.ownerId === userId || (!!owner && owner === userId && (await isTableMember(scene.tableId, userId)));
  if (!allowed) return { ok: false, error: "Só o dono do personagem da vez ou o Mestre encerra o turno." };

  // Na rodada surpresa só o lado emboscador entra (o outro lado entra quando o Mestre aperta "Detectados").
  const side = scene.combat.surprise?.side;
  const inOrder = new Set(scene.combat.order.map(entryKey));
  const newPeople = side === "criaturas" ? [] : map.people.filter((f) => !inOrder.has(`personagem:${f.id}`));
  const newCreatures = side === "personagens" ? [] : map.creatures.filter((c) => !inOrder.has(`criatura:${c.id}`));
  // Vira a rodada pela ordem de AGORA (quem saiu do mapa não conta): só então quem chegou no meio rola e entra.
  const who = (newPeople.length || newCreatures.length) && endsRound(scene.combat, map.keys) ? await entrants(newPeople, newCreatures) : [];
  const joining = rollInitiative(who);
  const next = nextTurn(scene.combat, map.keys, joining);
  if (next.order.length === 0) return (await save(sceneId, scene.combat, null)) ? { ok: true } : CHANGED;
  if (!(await saveTurn(sceneId, scene.combat, next))) return CHANGED;
  await announce(scene.tableId, userId, initiativeCards(joining, who));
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

/**
 * O Mestre corrige o total de iniciativa de uma entrada (`key`: "personagem:<id>" ou "criatura:<id>"): a ordem é
 * refeita e a vez continua com quem a tinha. Só na vez que ele via (`seen`), como encerrar turno.
 */
export async function setInitiativeTotal(sceneId: string, userId: string, seen: SeenTurn, key: string, total: number): Promise<Result> {
  const scene = await sceneInfo(sceneId);
  if (!scene || scene.ownerId !== userId) return { ok: false, error: "Só o Mestre ajusta a ordem." };
  if (!scene.combat) return { ok: false, error: "Não há combate." };
  if (!isSeenTurn(scene.combat, seen)) return CHANGED;
  const next = setTotal(scene.combat, key, total);
  if (!next) return { ok: false, error: "Total inválido (de 0 a 99)." };
  return (await save(sceneId, scene.combat, next)) ? { ok: true } : CHANGED;
}

/**
 * "Detectados" (p. 197): o inimigo percebeu a emboscada. A rodada surpresa termina, a iniciativa é rolada de novo
 * para todos no mapa (os emboscadores também) e a batalha começa na rodada 1. Só o Mestre, só na vez que ele via.
 */
export async function detected(sceneId: string, userId: string, seen: SeenTurn): Promise<Result> {
  const [scene, map] = await Promise.all([sceneInfo(sceneId), onMap(sceneId)]);
  if (!scene || scene.ownerId !== userId) return { ok: false, error: "Só o Mestre decide quando a emboscada é detectada." };
  if (!scene.combat?.surprise) return { ok: false, error: "Não há rodada surpresa." };
  if (!isSeenTurn(scene.combat, seen)) return CHANGED;
  const who = await entrants(map.people, map.creatures);
  const order = rollInitiative(who);
  if (order.length === 0) return (await save(sceneId, scene.combat, null)) ? { ok: true } : CHANGED;
  if (!(await saveTurn(sceneId, scene.combat, { round: 1, turn: 0, order }))) return CHANGED;
  await announce(scene.tableId, userId, initiativeCards(order, who));
  return { ok: true };
}

/**
 * Cartões de iniciativa no chat, depois de o combate já estar gravado: se o chat falhar, a ação continua valendo
 * (devolver erro faria a tela dizer que não deu certo, com o combate já em andamento). Só fica no log do servidor.
 */
async function announce(...args: Parameters<typeof sendChatRolls>) {
  await sendChatRolls(...args).catch((error: unknown) => console.error("Cartões de iniciativa não foram ao chat:", error));
}
