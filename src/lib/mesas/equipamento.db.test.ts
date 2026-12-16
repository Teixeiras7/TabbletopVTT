// Fatia 1c: equipar, vestir, sacar, guardar e recarregar pelo servidor (equipItem), contra o Postgres de verdade
// (`npm run test:db`, trava em src/test/db-guard.ts). Quem pode (dono ou Mestre), fora da vez, ações gastas junto
// com o equipamento e dois cliques ao mesmo tempo. Tudo leva TESTE-AUTO e é apagado no fim, mesmo se falhar.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, combats, gameTableMembers, gameTables, scenes, tokens, type InventoryItem } from "@/lib/db/schema";
import { CHANGED_MEANWHILE } from "@/lib/db/guarded";
import { TAG, caster, details } from "@/test/fixtures";
import { createTestUser, deleteTestUsers } from "@/test/users";
import { equipItem, getCharacter } from "./characters";
import { seenOf } from "./seen-state";
import { startCombat } from "./combat";

const master = randomUUID();
const player = randomUUID();
const other = randomUUID(); // participa da mesa, mas não é dono do personagem
const outsider = randomUUID(); // não participa da mesa
let tableId = "";

const PISTOL = "pistola";
const AMMO = "municao-leve-revestimento-de-papel-5-tiros";
const HEAVY_ARMOR = "armadura-de-lamina-tempestuosa"; // VEL −2, DEF −3, ARM +9
const inv = (...items: [string, number][]): InventoryItem[] => items.map(([id, qty]) => ({ id, qty }));

async function newCharacter(over: Partial<typeof characters.$inferInsert> = {}, mesa = tableId) {
  const [row] = await db
    .insert(characters)
    .values({ tableId: mesa, ownerId: player, name: `${TAG} ${randomUUID().slice(0, 4)}`, choices: caster, details, inventory: inv([PISTOL, 1], [HEAVY_ARMOR, 1], [AMMO, 1]), ...over })
    .returning({ id: characters.id });
  return row!.id;
}
const read = async (id: string) => (await db.select().from(characters).where(eq(characters.id, id)))[0]!;
const view = async (id: string, who = player) => (await getCharacter(id, who))!;
/** O que a ficha mostra (o cliente manda junto: um clique com a tela velha é recusado). */
const seen = async (id: string, who = player) => seenOf(await view(id, who));
const errorOf = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error);
const oks = (rs: { ok: boolean }[]) => rs.filter((r) => r.ok).length;
const spent = async (id: string) => ((await read(id)).state as { actionsUsed?: string[] }).actionsUsed ?? [];

beforeAll(async () => {
  await deleteTestUsers();
  await createTestUser(`${TAG} Mestre equip`, master);
  await createTestUser(`${TAG} Jogador equip`, player);
  await createTestUser(`${TAG} Outro equip`, other);
  await createTestUser(`${TAG} De fora equip`, outsider);
  const [mesa] = await db
    .insert(gameTables)
    .values({ name: `${TAG} equipamento`, ownerId: master, inviteCode: `TE${randomUUID().slice(0, 6).toUpperCase()}` })
    .returning({ id: gameTables.id });
  tableId = mesa!.id;
  await db.insert(gameTableMembers).values([
    { tableId, userId: master },
    { tableId, userId: player },
    { tableId, userId: other },
  ]);
});

afterAll(async () => {
  await deleteTestUsers();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

describe("fora de combate", () => {
  it("o dono equipa, saca e guarda sem gastar ação; a ficha mostra a arma com ADI e a carga inicial", async () => {
    const id = await newCharacter();
    expect(await equipItem(id, player, { type: "equip", key: PISTOL }, await seen(id))).toMatchObject({ ok: true });
    expect(await equipItem(id, player, { type: "draw", index: 0, hand: "main" }, await seen(id))).toMatchObject({ ok: true });
    const v = await view(id);
    expect(v.equipped.items).toEqual([{ key: PISTOL, hand: "main" }]);
    expect(v.weapons[0]).toMatchObject({ key: PISTOL, inHand: "main", modes: [{ kind: "ADI", pod: 10 }], ammo: { loaded: 1, capacity: 1 } });
    expect(await equipItem(id, player, { type: "stow", index: 0 }, await seen(id))).toMatchObject({ ok: true });
    expect(await spent(id)).toEqual([]);
  });

  it("a ficha diz o que se equipa e como, o combate (fora) e os custos de cada botão da arma", async () => {
    const id = await newCharacter({ equipment: { armor: null, items: [{ key: PISTOL }], loose: {} } });
    const v = await view(id);
    expect(Object.fromEntries(v.equipment.map((r) => [r.key, r.equip]))).toEqual({ [PISTOL]: "item", [HEAVY_ARMOR]: "armor", [AMMO]: null });
    expect(v.combat).toEqual({ inCombat: false, myTurn: false });
    expect(v.weapons[0]!.ops).toMatchObject({ draw: { actions: ["pegar-item"] }, ammo: [{ key: AMMO, rounds: 5 }] });
    expect(v.shield).toBe(0);
  });

  it("vestir armadura muda ARM, DEF e VEL na ficha (e a Iniciativa, que soma VEL)", async () => {
    const id = await newCharacter();
    const before = (await view(id)).sheet!.derived;
    expect(await equipItem(id, player, { type: "wear", key: HEAVY_ARMOR }, await seen(id))).toMatchObject({ ok: true });
    const after = (await view(id)).sheet!.derived;
    expect(after.armor - before.armor).toBe(9);
    expect(after.speed - before.speed).toBe(-2);
    expect(after.defense - before.defense).toBe(-5); // −3 da armadura e −2 da VEL
    expect(after.initiative - before.initiative).toBe(-2);
  });

  it("o Mestre mexe no equipamento; outro jogador e quem é de fora, não", async () => {
    const id = await newCharacter();
    expect(await equipItem(id, master, { type: "equip", key: PISTOL }, await seen(id, master))).toMatchObject({ ok: true });
    const viewed = await seen(id);
    expect(errorOf(await equipItem(id, other, { type: "unequip", index: 0 }, viewed))).toBe("Só o dono ou o Mestre usam este personagem.");
    expect(errorOf(await equipItem(id, outsider, { type: "unequip", index: 0 }, viewed))).toBe("Só o dono ou o Mestre usam este personagem.");
    expect((await read(id)).equipment).toMatchObject({ items: [{ key: PISTOL }] });
  });

  it("pedido inválido, item que o personagem não tem e regra quebrada são recusados com o motivo", async () => {
    const id = await newCharacter();
    expect(errorOf(await equipItem(id, player, { type: "fly" }, await seen(id)))).toBe("Pedido inválido.");
    expect(errorOf(await equipItem(id, player, { type: "equip", key: "espada" }, await seen(id)))).toMatch(/não está no inventário|não tem/i);
    expect(errorOf(await equipItem(id, player, { type: "equip", key: HEAVY_ARMOR }, await seen(id)))).toBeTruthy(); // armadura se veste
    expect((await read(id)).equipment).toEqual({});
  });

  it("recarregar tira a munição do inventário: abre um pacote e guarda as soltas, tudo na mesma gravação", async () => {
    const id = await newCharacter({ equipment: { armor: null, items: [{ key: PISTOL, loaded: 0 }], loose: {} } });
    expect(await equipItem(id, player, { type: "reload", index: 0 }, await seen(id))).toMatchObject({ ok: true });
    const row = await read(id);
    expect(row.equipment).toMatchObject({ items: [{ key: PISTOL, loaded: 1 }], loose: { [AMMO]: 4 } });
    expect(row.inventory).toEqual(inv([PISTOL, 1], [HEAVY_ARMOR, 1]));
  });
});

describe("dois cliques e tela velha", () => {
  it("dois cliques com a mesma tela: só um vale", async () => {
    const id = await newCharacter({ inventory: inv([PISTOL, 2]) });
    const viewed = await seen(id);
    const r = await Promise.all([equipItem(id, player, { type: "equip", key: PISTOL }, viewed), equipItem(id, player, { type: "equip", key: PISTOL }, viewed)]);
    expect(oks(r)).toBe(1);
    expect((await read(id)).equipment).toMatchObject({ items: [{ key: PISTOL }] });
  });

  it("o segundo clique chegando depois do primeiro, com a tela velha, é recusado (não equipa duas vezes)", async () => {
    const id = await newCharacter({ inventory: inv([PISTOL, 2]) });
    const viewed = await seen(id);
    expect((await equipItem(id, player, { type: "equip", key: PISTOL }, viewed)).ok).toBe(true);
    expect(errorOf(await equipItem(id, player, { type: "equip", key: PISTOL }, viewed))).toBe(CHANGED_MEANWHILE);
  });
});

describe("em combate", () => {
  let sceneId = "";
  let first = "";
  let second = "";
  const combat = async () => (await db.select({ c: combats.state }).from(combats).where(eq(combats.sceneId, sceneId)))[0]!.c;
  beforeAll(async () => {
    const [mesa] = await db
      .insert(gameTables)
      .values({ name: `${TAG} equipamento combate`, ownerId: master, inviteCode: `TC${randomUUID().slice(0, 6).toUpperCase()}` })
      .returning({ id: gameTables.id });
    await db.insert(gameTableMembers).values([
      { tableId: mesa!.id, userId: master },
      { tableId: mesa!.id, userId: player },
    ]);
    const [cena] = await db.insert(scenes).values({ tableId: mesa!.id }).returning({ id: scenes.id });
    sceneId = cena!.id;
    const pistolOnBelt = { armor: null, items: [{ key: PISTOL }], loose: {} };
    const a = await newCharacter({ equipment: pistolOnBelt }, mesa!.id);
    const b = await newCharacter({ equipment: pistolOnBelt }, mesa!.id);
    await db.insert(tokens).values([
      { sceneId, characterId: a, x: 0, y: 0 },
      { sceneId, characterId: b, x: 1, y: 0 },
    ]);
    expect((await startCombat(sceneId, master)).ok).toBe(true);
    [first, second] = (await combat())!.order.map((i) => i.id) as [string, string];
  });

  it("a ficha sabe se é a vez do personagem", async () => {
    expect((await view(first)).combat).toEqual({ inCombat: true, myTurn: true });
    expect((await view(second)).combat).toEqual({ inCombat: true, myTurn: false });
  });

  it("na vez do personagem, sacar gasta a ação rápida junto com o equipamento", async () => {
    expect(await equipItem(first, player, { type: "draw", index: 0, hand: "main" }, await seen(first))).toMatchObject({ ok: true });
    expect(await spent(first)).toEqual(["quick"]);
    expect((await read(first)).equipment).toMatchObject({ items: [{ key: PISTOL, hand: "main" }] });
  });

  it("sem ação sobrando no turno, recusa e nada muda", async () => {
    await db.update(characters).set({ state: { actionsUsed: ["full"] } }).where(eq(characters.id, first));
    expect(errorOf(await equipItem(first, player, { type: "stow", index: 0 }, await seen(first)))).toMatch(/ação/);
    expect((await read(first)).equipment).toMatchObject({ items: [{ key: PISTOL, hand: "main" }] });
    await db.update(characters).set({ state: { actionsUsed: [] } }).where(eq(characters.id, first));
  });

  it("fora da vez: o jogador é recusado; o Mestre ajusta sem gastar ação de ninguém", async () => {
    expect(errorOf(await equipItem(second, player, { type: "draw", index: 0, hand: "main" }, await seen(second)))).toBe("Em combate, só na vez do personagem.");
    expect(await equipItem(second, master, { type: "draw", index: 0, hand: "main" }, await seen(second, master))).toMatchObject({ ok: true });
    expect(await spent(second)).toEqual([]);
  });

  it("equipar ou tirar item do corpo em combate: só o Mestre (o jogador saca e guarda)", async () => {
    expect(errorOf(await equipItem(first, player, { type: "unequip", index: 0 }, await seen(first)))).toBe("Em combate, só o Mestre equipa ou tira um item; o jogador saca e guarda.");
    expect(errorOf(await equipItem(first, player, { type: "equip", key: PISTOL }, await seen(first)))).toBe("Em combate, só o Mestre equipa ou tira um item; o jogador saca e guarda.");
  });

  it("vestir ou tirar armadura em combate: só o Mestre", async () => {
    expect(errorOf(await equipItem(first, player, { type: "wear", key: HEAVY_ARMOR }, await seen(first)))).toBe("Em combate, só o Mestre veste ou tira armadura.");
    expect(await equipItem(first, master, { type: "wear", key: HEAVY_ARMOR }, await seen(first, master))).toMatchObject({ ok: true });
  });

  it("ação gasta à parte depois de a tela abrir: o clique é recusado (não gasta além do turno)", async () => {
    const viewed = await seen(first);
    await db.update(characters).set({ state: { actionsUsed: ["quick"] } }).where(eq(characters.id, first));
    expect(errorOf(await equipItem(first, player, { type: "stow", index: 0 }, viewed))).toBe(CHANGED_MEANWHILE);
  });
});

describe("Iniciativa", () => {
  it("o bônus de Iniciativa do combate conta a armadura vestida (VEL −2)", async () => {
    const [mesa] = await db
      .insert(gameTables)
      .values({ name: `${TAG} equipamento iniciativa`, ownerId: master, inviteCode: `TI${randomUUID().slice(0, 6).toUpperCase()}` })
      .returning({ id: gameTables.id });
    await db.insert(gameTableMembers).values([{ tableId: mesa!.id, userId: master }]);
    const [cena] = await db.insert(scenes).values({ tableId: mesa!.id }).returning({ id: scenes.id });
    const bare = await newCharacter({}, mesa!.id);
    const armored = await newCharacter({ equipment: { armor: HEAVY_ARMOR, items: [], loose: {} } }, mesa!.id);
    await db.insert(tokens).values([
      { sceneId: cena!.id, characterId: bare, x: 0, y: 0 },
      { sceneId: cena!.id, characterId: armored, x: 1, y: 0 },
    ]);
    expect((await startCombat(cena!.id, master)).ok).toBe(true);
    const order = (await db.select({ c: combats.state }).from(combats).where(eq(combats.sceneId, cena!.id)))[0]!.c!.order;
    const bonus = (id: string) => order.find((i) => i.id === id)!.bonus;
    expect(bonus(armored) - bonus(bare)).toBe(-2);
  });
});
