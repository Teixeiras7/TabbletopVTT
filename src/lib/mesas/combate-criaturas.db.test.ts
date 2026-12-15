// Fatia 1b, parte 4: iniciativa por criatura, contra o Postgres de verdade (`npm run test:db`). Personagens e
// criaturas na mesma ordem; criatura oculta não chega ao jogador (nem pela ordem, nem pelo chat); só o Mestre encerra
// o turno de criatura e corrige o total.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, chatMessages, combats, creatureInstances, gameTableMembers, scenes } from "@/lib/db/schema";
import { getCreatures } from "@/lib/catalog/db";
import { entryKey, seenTurn, type CombatState, type Initiative } from "@/lib/engine/combat";
import { CHANGED_MEANWHILE } from "@/lib/db/guarded";
import { TAG, caster, details } from "@/test/fixtures";
import { setCharacterImage, updateCharacterDetails } from "./characters";
import { createTestUser, deleteTestUsers } from "@/test/users";
import { createTable } from "./queries";
import { addCreatures, setCreatureHidden } from "./creatures";
import { placeToken, sceneView } from "./tokens";
import { detected, endCombat, endTurn, setInitiativeTotal, startCombat } from "./combat";

let master = "";
let player = "";

beforeAll(async () => {
  await deleteTestUsers();
  master = await createTestUser(`${TAG} Mestre combate criaturas`);
  player = await createTestUser(`${TAG} Jogador combate criaturas`);
});

afterAll(async () => {
  await deleteTestUsers();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

/** Mesa nova com o jogador, um personagem dele no mapa e as criaturas pedidas no mapa (ocultas). */
async function arenaFor(master: string, ...slugs: string[]) {
  const tableId = (await createTable(master, { name: `${TAG} combate criaturas`, description: null })).id;
  await db.insert(gameTableMembers).values({ tableId, userId: player });
  const sceneId = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, tableId)))[0]!.id;
  const [ch] = await db.insert(characters).values({ tableId, ownerId: player, name: `${TAG} Herói`, choices: caster, details }).returning({ id: characters.id });
  expect((await placeToken(sceneId, { kind: "personagem", id: ch!.id }, player, 0, 0)).ok).toBe(true);
  const ids: string[] = [];
  for (const [n, slug] of slugs.entries()) {
    const r = await addCreatures(tableId, master, slug, 1);
    if (!r.ok) throw new Error(r.error);
    ids.push(r.ids[0]!);
    expect((await placeToken(sceneId, { kind: "criatura", id: r.ids[0]! }, master, n + 1, 1)).ok).toBe(true);
  }
  return { tableId, sceneId, character: ch!.id, ids };
}
const arena = (...slugs: string[]) => arenaFor(master, ...slugs);
const combat = async (sceneId: string) => (await db.select({ c: combats.state }).from(combats).where(eq(combats.sceneId, sceneId)))[0]?.c ?? null;
/** Grava um combate exato (para começar numa vez conhecida). */
const setCombat = (sceneId: string, state: CombatState) => db.update(combats).set({ state }).where(eq(combats.sceneId, sceneId));
/** Entrada como os combates antigos gravavam, com o nome copiado (a visão deve ignorar esse nome). */
const entry = (tipo: Initiative["tipo"], id: string, total: number, name = id): Initiative => ({ tipo, id, name, rolls: [1, 1], bonus: 0, total }) as Initiative;
const instanceState = async (id: string) => (await db.select({ s: creatureInstances.state }).from(creatureInstances).where(eq(creatureInstances.id, id)))[0]!.s;

describe("iniciar: personagens e criaturas na mesma ordem", () => {
  it("todos no mapa rolam (oculta também); bônus da criatura = Iniciativa do Bestiário; chat só com o personagem", async () => {
    const { tableId, sceneId, character, ids } = await arena("thrullg", "humano-guarda");
    expect(await startCombat(sceneId, master)).toEqual({ ok: true });
    const state = (await combat(sceneId))!;
    expect(state.order.map(entryKey).sort()).toEqual([`personagem:${character}`, `criatura:${ids[0]}`, `criatura:${ids[1]}`].sort());
    const catalog = await getCreatures();
    const thrullg = state.order.find((e) => e.id === ids[0])!;
    expect(thrullg).toMatchObject({ tipo: "criatura", bonus: catalog.get("thrullg")!.stats.INIC });
    expect(thrullg).not.toHaveProperty("name"); // o nome não é copiado para o combate
    expect((await sceneView(sceneId, master))!.combat!.order.find((e) => e.id === ids[0])!.name).toBe("Thrullg #1");
    expect(thrullg.total).toBe(thrullg.rolls[0]! + thrullg.rolls[1]! + thrullg.bonus);

    const cards = await db.select({ content: chatMessages.content, roll: chatMessages.roll }).from(chatMessages).where(eq(chatMessages.tableId, tableId));
    expect(cards).toHaveLength(1); // só o personagem; criatura nunca vai ao chat
    expect(JSON.stringify(cards)).not.toMatch(/Thrullg|Guarda/);
  });

  it("sem ninguém no mapa não começa; só criaturas no mapa começa", async () => {
    const tableId = (await createTable(master, { name: `${TAG} vazia`, description: null })).id;
    const sceneId = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, tableId)))[0]!.id;
    expect(await startCombat(sceneId, master)).toMatchObject({ ok: false });
    const r = await addCreatures(tableId, master, "mawg-escavador", 1);
    await placeToken(sceneId, { kind: "criatura", id: r.ok ? r.ids[0]! : "" }, master, 1, 1);
    expect(await startCombat(sceneId, master)).toEqual({ ok: true });
  });
});

describe("o jogador não vê criatura oculta na ordem", () => {
  it("oculta fora da lista (nem id, nem nome); revelada aparece; na vez da oculta ninguém é o da vez", async () => {
    const { sceneId, character, ids } = await arena("thrullg", "mawg-escavador");
    const [hidden, shown] = ids as [string, string];
    await setCreatureHidden(shown, master, false);
    await startCombat(sceneId, master);
    await setCombat(sceneId, {
      round: 1,
      turn: 0,
      order: [entry("criatura", hidden, 20, "Thrullg #1"), entry("personagem", character, 15), entry("criatura", shown, 10, "Mawg Escavador #1")],
    });

    const mine = (await sceneView(sceneId, player))!;
    expect(JSON.stringify(mine)).not.toContain(hidden);
    expect(JSON.stringify(mine)).not.toContain("Thrullg");
    expect(mine.combat).toMatchObject({ round: 1, turn: 0, hiddenTurn: true });
    expect(mine.combat!.order.map((e) => e.id)).toEqual([character, shown]);
    expect((await sceneView(sceneId, master))!.combat!.order).toHaveLength(3); // o Mestre vê tudo

    await setCreatureHidden(hidden, master, false); // revelada: entra na lista do jogador, e a vez é dela
    const after = (await sceneView(sceneId, player))!.combat!;
    expect(after.hiddenTurn).toBeUndefined();
    expect(seenTurn(after)).toEqual({ round: 1, entry: { tipo: "criatura", id: hidden } });
  });
});

describe("turno de criatura", () => {
  it("só o Mestre encerra; ao começar a vez dela, as ações da instância zeram junto", async () => {
    const { sceneId, character, ids } = await arena("humano-capanga");
    const [capanga] = ids as [string];
    await startCombat(sceneId, master);
    await setCombat(sceneId, { round: 1, turn: 0, order: [entry("criatura", capanga, 20), entry("personagem", character, 10)] });
    const creatureTurn = { round: 1, entry: { tipo: "criatura" as const, id: capanga } };
    expect(await endTurn(sceneId, player, creatureTurn)).toMatchObject({ ok: false });
    expect(await endTurn(sceneId, master, creatureTurn)).toEqual({ ok: true });

    // vez do personagem; o jogador encerra e começa a vez da criatura de novo (rodada 2), com as ações zeradas
    await db.update(creatureInstances).set({ state: { damage: 2, actionsUsed: ["quick", "attack"] } }).where(eq(creatureInstances.id, capanga));
    expect(await endTurn(sceneId, player, { round: 1, entry: { tipo: "personagem", id: character } })).toEqual({ ok: true });
    expect(await combat(sceneId)).toMatchObject({ round: 2, turn: 0 });
    expect(await instanceState(capanga)).toEqual({ damage: 2, actionsUsed: [] }); // o dano fica
  });

  it("criatura que chega ao mapa no meio entra ao virar a rodada", async () => {
    const { tableId, sceneId, character } = await arena();
    await startCombat(sceneId, master);
    const r = await addCreatures(tableId, master, "servo-erguido", 1);
    const late = r.ok ? r.ids[0]! : "";
    await placeToken(sceneId, { kind: "criatura", id: late }, master, 3, 3);
    expect(await endTurn(sceneId, player, { round: 1, entry: { tipo: "personagem", id: character } })).toEqual({ ok: true });
    const state = (await combat(sceneId))!;
    expect(state.round).toBe(2);
    expect(state.order.map(entryKey)).toContain(`criatura:${late}`);
  });
});

describe("Mestre corrige o total", () => {
  it("só o Mestre; a ordem é refeita e a vez continua com quem estava; vez que já passou é recusada", async () => {
    const { sceneId, character, ids } = await arena("thrullg");
    const [t] = ids as [string];
    await startCombat(sceneId, master);
    await setCombat(sceneId, { round: 1, turn: 0, order: [entry("personagem", character, 15), entry("criatura", t, 10)] });
    const seen = { round: 1, entry: { tipo: "personagem" as const, id: character } };
    expect(await setInitiativeTotal(sceneId, player, seen, `criatura:${t}`, 30)).toMatchObject({ ok: false });
    expect(await setInitiativeTotal(sceneId, master, seen, `criatura:${t}`, 30)).toEqual({ ok: true });
    const state = (await combat(sceneId))!;
    expect(state.order.map((e) => e.id)).toEqual([t, character]);
    expect(seenTurn(state)).toEqual(seen); // continua a vez do personagem
    expect(await setInitiativeTotal(sceneId, master, { round: 9, entry: seen.entry }, `criatura:${t}`, 5)).toEqual({ ok: false, error: CHANGED_MEANWHILE });
    expect(await setInitiativeTotal(sceneId, master, seen, `criatura:${t}`, 120)).toMatchObject({ ok: false });
    await endCombat(sceneId, master, seen);
    expect(await combat(sceneId)).toBeNull();
  });
});

describe("emboscada: rodada surpresa (p. 197)", () => {
  const chatCount = async (tableId: string) => (await db.select({ id: chatMessages.id }).from(chatMessages).where(eq(chatMessages.tableId, tableId))).length;

  it("jogadores emboscam: só eles rolam; sem detecção vem outra rodada surpresa; Detectados rola todos e começa a batalha", async () => {
    const { tableId, sceneId, character, ids } = await arena("thrullg");
    expect(await startCombat(sceneId, player, "personagens")).toMatchObject({ ok: false }); // só o Mestre
    expect(await startCombat(sceneId, master, "personagens")).toEqual({ ok: true });
    let state = (await combat(sceneId))!;
    expect(state).toMatchObject({ round: 1, turn: 0, surprise: { side: "personagens" } });
    expect(state.order.map(entryKey)).toEqual([`personagem:${character}`]);
    expect((await sceneView(sceneId, player))!.combat).toMatchObject({ surprise: { side: "personagens" } }); // o jogador vê a surpresa
    expect(await chatCount(tableId)).toBe(1);

    // a rodada surpresa acaba sem detecção: outra rodada surpresa (a criatura continua fora)
    expect(await endTurn(sceneId, player, seenTurn(state)!)).toEqual({ ok: true });
    state = (await combat(sceneId))!;
    expect(state).toMatchObject({ round: 2, surprise: { side: "personagens" } });
    expect(state.order).toHaveLength(1);

    expect(await detected(sceneId, player, seenTurn(state)!)).toMatchObject({ ok: false }); // só o Mestre
    expect(await detected(sceneId, master, { round: 1, entry: seenTurn(state)!.entry })).toEqual({ ok: false, error: CHANGED_MEANWHILE });
    expect(await detected(sceneId, master, seenTurn(state)!)).toEqual({ ok: true });
    state = (await combat(sceneId))!;
    expect(state.surprise).toBeUndefined();
    expect(state).toMatchObject({ round: 1, turn: 0 });
    expect(state.order.map(entryKey).sort()).toEqual([`personagem:${character}`, `criatura:${ids[0]}`].sort());
    expect(await chatCount(tableId)).toBe(2); // a nova iniciativa do personagem; a da criatura não vai ao chat
    expect(await detected(sceneId, master, seenTurn(state)!)).toMatchObject({ ok: false }); // já não há surpresa
  });

  it("criaturas emboscam: o jogador não vê o combate (nem revelada) até Detectados; só o Mestre encerra os turnos", async () => {
    const { tableId, sceneId, character, ids } = await arena("thrullg");
    const [t] = ids as [string];
    await setCreatureHidden(t, master, false);
    expect(await startCombat(sceneId, master, "criaturas")).toEqual({ ok: true });
    const state = (await combat(sceneId))!;
    expect(state.order.map(entryKey)).toEqual([`criatura:${t}`]);
    const mine = (await sceneView(sceneId, player))!;
    expect(mine.combat).toBeNull();
    expect((await sceneView(sceneId, master))!.combat).toMatchObject({ surprise: { side: "criaturas" } });
    expect(await chatCount(tableId)).toBe(0); // nada vai ao chat
    expect(await endTurn(sceneId, player, seenTurn(state)!)).toMatchObject({ ok: false });

    expect(await detected(sceneId, master, seenTurn(state)!)).toEqual({ ok: true });
    const view = (await sceneView(sceneId, player))!.combat!;
    expect(view.surprise).toBeUndefined();
    expect(view.order.map(entryKey).sort()).toEqual([`personagem:${character}`, `criatura:${t}`].sort());
  });

  it("emboscada sem ninguém do lado emboscador no mapa não começa", async () => {
    const { sceneId } = await arena();
    expect(await startCombat(sceneId, master, "criaturas")).toMatchObject({ ok: false });
    expect(await combat(sceneId)).toBeNull();
  });
});

describe("migration 0041: combate antigo (characterId) lido no formato novo", () => {
  it("a coluna não guarda mais characterId", async () => {
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from combates where estado::text like '%characterId%'`);
    expect(row!.n).toBe(0);
  });
});

describe("nome na lista de iniciativa: o atual, lido pelo id", () => {
  let boss = ""; // Mestre próprio: o teto de 10 mesas por usuário
  beforeAll(async () => {
    boss = await createTestUser(`${TAG} Mestre nomes`);
  });
  const rename = async (id: string, by: string, name: string) => expect(await updateCharacterDetails(id, by, { ...details, name })).toMatchObject({ ok: true });
  const names = async (sceneId: string, userId: string) => (await sceneView(sceneId, userId))!.combat!.order.map((e) => e.name);

  it("renomear em combate muda o nome na lista do Mestre e do jogador; o cartão de iniciativa do chat fica com o antigo", async () => {
    const { tableId, sceneId, character } = await arenaFor(boss);
    await startCombat(sceneId, boss);
    await rename(character, player, `${TAG} Novo`);
    expect(await names(sceneId, boss)).toEqual([`${TAG} Novo`]);
    expect(await names(sceneId, player)).toEqual([`${TAG} Novo`]);
    await rename(character, boss, `${TAG} Do Mestre`);
    expect(await names(sceneId, player)).toEqual([`${TAG} Do Mestre`]);
    const cards = await db.select({ roll: chatMessages.roll }).from(chatMessages).where(eq(chatMessages.tableId, tableId));
    expect(cards.map((c) => c.roll?.label)).toEqual([`${TAG} Herói`]); // histórico: o nome da hora da rolagem
  });

  it("combate já em andamento com o nome antigo gravado: a visão mostra o nome atual", async () => {
    const { sceneId, character, ids } = await arenaFor(boss, "thrullg");
    await startCombat(sceneId, boss);
    await setCombat(sceneId, { round: 1, turn: 0, order: [entry("personagem", character, 15, "Nome Velho"), entry("criatura", ids[0]!, 10, "Nome Velho Criatura")] });
    expect(await names(sceneId, boss)).toEqual([`${TAG} Herói`, "Thrullg #1"]);
    expect(JSON.stringify((await sceneView(sceneId, boss))!.combat)).not.toContain("Nome Velho");
  });

  it("depois de renomear, o jogador continua sem receber criatura oculta (nem id, nem nome)", async () => {
    const { sceneId, character, ids } = await arenaFor(boss, "thrullg");
    await startCombat(sceneId, boss);
    await rename(character, player, `${TAG} Renomeado`);
    const view = JSON.stringify((await sceneView(sceneId, player))!);
    expect(view).not.toContain(ids[0]!);
    expect(view).not.toContain("Thrullg");
    expect(await names(sceneId, player)).toEqual([`${TAG} Renomeado`]);
  });
});

describe("renomear e trocar a foto avisam o mapa (sobem a versão da cena)", () => {
  let boss = "";
  beforeAll(async () => {
    boss = await createTestUser(`${TAG} Mestre aviso`);
  });
  const version = async (sceneId: string) => (await db.select({ v: scenes.version }).from(scenes).where(eq(scenes.id, sceneId)))[0]!.v;

  it("renomear, pôr e tirar a foto sobem a versão da cena onde o personagem tem token", async () => {
    const { sceneId, character } = await arenaFor(boss);
    let v = await version(sceneId);
    expect(await updateCharacterDetails(character, player, { ...details, name: `${TAG} Outro` })).toMatchObject({ ok: true });
    expect(await version(sceneId)).toBeGreaterThan(v);
    v = await version(sceneId);
    expect(await setCharacterImage(character, player, "https://exemplo.invalid/foto.webp")).toBe(true);
    expect(await version(sceneId)).toBeGreaterThan(v);
    v = await version(sceneId);
    expect(await setCharacterImage(character, boss, null)).toBe(true);
    expect(await version(sceneId)).toBeGreaterThan(v);
  });

  it("personagem fora do mapa não sobe a versão", async () => {
    const { tableId, sceneId } = await arenaFor(boss);
    const [off] = await db.insert(characters).values({ tableId, ownerId: player, name: `${TAG} Fora`, choices: caster, details }).returning({ id: characters.id });
    const v = await version(sceneId);
    expect(await updateCharacterDetails(off!.id, player, { ...details, name: `${TAG} Fora 2` })).toMatchObject({ ok: true });
    expect(await setCharacterImage(off!.id, player, "https://exemplo.invalid/f.webp")).toBe(true);
    expect(await version(sceneId)).toBe(v);
  });
});
