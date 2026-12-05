// Escritas seguras (Etapa 2B): duas chamadas ao mesmo tempo, só uma vale. Roda contra o Postgres de verdade
// (`npm run test:db`, com a trava de src/test/db-guard.ts). Tudo leva TESTE-AUTO e é apagado no fim, mesmo se falhar.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, like, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, chatMessages, gameTableMembers, gameTables, profiles, scenes, tokens } from "@/lib/db/schema";
import { CHANGED_MEANWHILE } from "@/lib/db/guarded";
import { catalogFromFiles } from "@/lib/catalog/data";
import { chooseGroups, indexCatalog, languageSlots, type CareerPick, type CharacterChoices } from "@/lib/engine/character";
import { castSpell, chooseAdvance, createCharacterNote, editInventory, magicNewRound, rollSpell, updateCharacterState } from "./characters";
import { endNegotiation, negotiate, setMoney } from "./shop";
import { endCombat, endTurn, startCombat } from "./combat";

const TAG = "TESTE-AUTO";
const idx = indexCatalog(catalogFromFiles);
const pick = (career: string, over: Partial<CareerPick> = {}): CareerPick => {
  const c = idx.careers.get(career)!;
  return {
    career,
    skillChoices: chooseGroups(c).map((g) => g.options.slice(0, g.count).map((o) => o.skill)),
    languages: Array.from({ length: languageSlots(c) }, () => "Cygnarano"),
    variant: c.variants?.[0]?.slug,
    ...over,
  };
};
// Feiticeiro de fogo: conjura (tem Acender Fogo, ofensiva sem POD) — serve para todos os testes.
const caster: CharacterChoices = {
  race: "humano",
  raceAttributeChoice: "AGI",
  archetype: "dotado",
  archetypeBenefit: "conjurador-rapido",
  careers: [pick("feiticeiro", { variant: "fogo" }), pick("soldado", { skillChoices: [["arma-de-mao", "pistola"]] })],
  attributePoints: { ARC: 1, INT: 1, FIS: 1 },
};
const details = { name: TAG, age: "30", nationality: "Ordic", filiation: "", organization: "", crimes: "", height: "", weight: "", appearance: "" };

const master = randomUUID();
const player = randomUUID();
let tableId = "";
let sceneId = "";

async function cleanup() {
  await db.delete(gameTables).where(like(gameTables.name, `${TAG}%`)); // personagens, cenas, tokens, membros e chat vão junto
  await db.delete(profiles).where(like(profiles.displayName, `${TAG}%`));
}

async function newCharacter(over: Partial<typeof characters.$inferInsert> = {}) {
  const [row] = await db
    .insert(characters)
    .values({ tableId, ownerId: player, name: `${TAG} ${randomUUID().slice(0, 4)}`, choices: caster, details, ...over })
    .returning({ id: characters.id });
  return row!.id;
}
const read = async (id: string) => (await db.select().from(characters).where(eq(characters.id, id)))[0]!;
/** Espiral de vitalidade: 6 ramos; `n` marcas no primeiro. */
const m = (n: number) => [n, 0, 0, 0, 0, 0];
const oks =(results: { ok: boolean }[]) => results.filter((r) => r.ok).length;
const errorOf = (r: { ok: boolean; errors?: string[]; error?: string }) => r.errors?.join(" ") ?? r.error;

beforeAll(async () => {
  await cleanup(); // sobras de uma execução interrompida
  await db.insert(profiles).values([
    { id: master, displayName: `${TAG} Mestre` },
    { id: player, displayName: `${TAG} Jogador` },
  ]);
  const [mesa] = await db
    .insert(gameTables)
    .values({ name: `${TAG} mesa`, ownerId: master, inviteCode: `TA${randomUUID().slice(0, 6).toUpperCase()}` })
    .returning({ id: gameTables.id });
  tableId = mesa!.id;
  await db.insert(gameTableMembers).values([
    { tableId, userId: master },
    { tableId, userId: player },
  ]);
  const [cena] = await db.insert(scenes).values({ tableId }).returning({ id: scenes.id });
  sceneId = cena!.id;
});

afterAll(async () => {
  await cleanup();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

describe("duas chamadas juntas: só uma vale", () => {
  it("marcas de dano (updateCharacterState)", async () => {
    const id = await newCharacter();
    const r = await Promise.all([updateCharacterState(id, player, { marks: m(1) }), updateCharacterState(id, player, { marks: m(2) })]);
    expect(oks(r)).toBe(1);
    expect(r.map(errorOf)).toContain(CHANGED_MEANWHILE);
    const winner = r.findIndex((x) => x.ok) === 0 ? 1 : 2;
    expect((await read(id)).state).toMatchObject({ marks: m(winner) });
  });

  it("conjurar (saveState): o custo sai uma vez só", async () => {
    const id = await newCharacter();
    const r = await Promise.all([castSpell(id, player, "acender-fogo"), castSpell(id, player, "acender-fogo")]);
    expect(oks(r)).toBe(1);
    const cost = idx.spells.get("acender-fogo")!.cost;
    const magic = ((await read(id)).state as { magic: { focus: number; fatigue: number } }).magic;
    const arc = 3; // feiticeiro: ARC 2 + 1 ponto
    expect(magic.focus === arc - cost || magic.fatigue === cost).toBe(true);
  });

  it("notas", async () => {
    const id = await newCharacter();
    const r = await Promise.all([
      createCharacterNote(id, player, { title: "A", content: "a" }),
      createCharacterNote(id, player, { title: "B", content: "b" }),
    ]);
    expect(oks(r)).toBe(1);
    expect((await read(id)).notes).toHaveLength(1);
  });

  it("inventário (item da Lista de Preços)", async () => {
    const id = await newCharacter();
    const item = catalogFromFiles.equipment[0]!.slug;
    const op = { type: "add-catalog", id: item, qty: 1 };
    const r = await Promise.all([editInventory(id, player, op), editInventory(id, player, op)]);
    expect(oks(r)).toBe(1);
    expect((await read(id)).inventory).toEqual([{ id: item, qty: 1 }]);
  });

  it("dinheiro pela ficha (editInventory) e pelo Mestre (setMoney)", async () => {
    const id = await newCharacter();
    const a = await Promise.all([editInventory(id, player, { type: "money", money: 10 }), editInventory(id, player, { type: "money", money: 20 })]);
    expect(oks(a)).toBe(1);
    const b = await Promise.all([setMoney(id, master, 50), setMoney(id, master, 60)]);
    expect(oks(b)).toBe(1);
    expect([50, 60]).toContain((await read(id)).money);
  });

  it("progressão (chooseAdvance)", async () => {
    const id = await newCharacter({ xp: 2 });
    const advance = { xp: 2, grant: "professional-points", skills: [{ skill: "nadar" }, { skill: "nadar" }] };
    const r = await Promise.all([chooseAdvance(id, player, advance), chooseAdvance(id, player, advance)]);
    expect(oks(r)).toBe(1);
    expect(((await read(id)).choices as CharacterChoices).advances).toHaveLength(1);
  });

  it("negociação: uma rolagem só (gravada e no chat)", async () => {
    const id = await newCharacter();
    const r = await Promise.all([negotiate(id, player, "buy", "INT"), negotiate(id, player, "buy", "INT")]);
    expect(oks(r)).toBe(1);
    const cards = await db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(and(eq(chatMessages.tableId, tableId), sql`${chatMessages.roll}->>'label' = ${(await read(id)).name}`));
    expect(cards).toHaveLength(1);
  });
});

describe("combate: início, turno e fim", () => {
  let a = "";
  let b = "";
  beforeAll(async () => {
    a = await newCharacter();
    b = await newCharacter();
    await db.insert(tokens).values([
      { sceneId, characterId: a, x: 0, y: 0 },
      { sceneId, characterId: b, x: 1, y: 0 },
    ]);
  });
  const combat = async () => (await db.select({ c: scenes.combat }).from(scenes).where(eq(scenes.id, sceneId)))[0]!.c;

  it("startCombat: uma iniciativa só", async () => {
    const r = await Promise.all([startCombat(sceneId, master), startCombat(sceneId, master)]);
    expect(oks(r)).toBe(1);
    expect(await combat()).toMatchObject({ round: 1, turn: 0 });
  });

  it("conjurar em combate só na vez do personagem; Nova rodada recusada", async () => {
    const order = (await combat())!.order.map((i) => i.characterId);
    const waiting = order[1]!;
    expect(errorOf(await castSpell(waiting, player, "acender-fogo"))).toMatch(/vez do personagem/);
    expect(errorOf(await magicNewRound(order[0]!, player))).toMatch(/início do turno/);
  });

  const spentActions = async (id: string) => ((await read(id)).state as { actionsUsed?: string[] }).actionsUsed;
  const spend = (id: string) => db.update(characters).set({ state: { actionsUsed: ["quick"] } }).where(eq(characters.id, id));

  it("endTurn: dois cliques avançam um turno só, e as ações de quem começa zeram junto", async () => {
    const nextUp = (await combat())!.order[1]!.characterId;
    await spend(nextUp);
    const r = await Promise.all([endTurn(sceneId, master), endTurn(sceneId, master)]);
    expect(oks(r)).toBe(1);
    expect(await combat()).toMatchObject({ round: 1, turn: 1 });
    expect(await spentActions(nextUp)).toEqual([]);
  });

  it("endCombat junto com endTurn: só um vale; sem a vez passar, ninguém tem as ações zeradas", async () => {
    const nextUp = (await combat())!.order[0]!.characterId; // quem começaria a rodada 2
    await spend(nextUp);
    const r = await Promise.all([endCombat(sceneId, master), endTurn(sceneId, master)]);
    expect(oks(r)).toBe(1);
    const after = await combat();
    if (r[0]!.ok) {
      expect(after).toBeNull();
      expect(await spentActions(nextUp)).toEqual(["quick"]);
    } else {
      expect(after).toMatchObject({ round: 2, turn: 0 });
      expect(await spentActions(nextUp)).toEqual([]);
    }
    await endCombat(sceneId, master);
  });
});

describe("regras corrigidas", () => {
  it("ampliar o dano de magia sem POD não cobra foco/fadiga", async () => {
    const id = await newCharacter();
    const r = await rollSpell(id, player, "acender-fogo", "damage", true);
    expect(r.ok).toBe(false);
    expect((await read(id)).state).toEqual({});
  });

  it("só o Mestre zera a negociação", async () => {
    const id = await newCharacter({ negotiation: { buy: 90 } });
    expect((await endNegotiation(id, player)).ok).toBe(false);
    expect((await read(id)).negotiation).toEqual({ buy: 90 });
    expect((await endNegotiation(id, master)).ok).toBe(true);
    expect((await read(id)).negotiation).toBeNull();
  });

  it("edição manual do jogador vai para o chat; cliques seguidos viram uma linha", async () => {
    const id = await newCharacter({ money: 10 });
    const name = (await read(id)).name;
    await editInventory(id, player, { type: "money", money: 20 });
    await editInventory(id, player, { type: "money", money: 35 });
    await updateCharacterState(id, player, { marks: m(2) });
    await updateCharacterState(id, player, { actionsUsed: ["quick"] }); // gasto de ação pelos botões: sem linha
    const lines = await db
      .select({ content: chatMessages.content })
      .from(chatMessages)
      .where(and(eq(chatMessages.tableId, tableId), like(chatMessages.content, `${name}:%`)));
    expect(lines.map((l) => l.content).sort()).toEqual([`${name}: dinheiro 10 CO → 35 CO`, `${name}: marcas de dano 0 → 2`]);
    // Mestre mexendo: sem linha
    await setMoney(id, master, 99);
    await editInventory(id, master, { type: "money", money: 98 });
    const after = await db.select({ id: chatMessages.id }).from(chatMessages).where(and(eq(chatMessages.tableId, tableId), like(chatMessages.content, `${name}:%`)));
    expect(after).toHaveLength(2);
  });
});
