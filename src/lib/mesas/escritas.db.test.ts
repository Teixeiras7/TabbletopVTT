// Escritas seguras (Etapa 2B): duas chamadas ao mesmo tempo, só uma vale. Roda contra o Postgres de verdade
// (`npm run test:db`, com a trava de src/test/db-guard.ts). Tudo leva TESTE-AUTO e é apagado no fim, mesmo se falhar.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, like, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, chatMessages, combats, gameTableMembers, gameTables, profiles, scenes, tokens } from "@/lib/db/schema";
import { CHANGED_MEANWHILE, updateIfUnchanged } from "@/lib/db/guarded";
import { TAG, caster, details } from "@/test/fixtures";
import { catalogFromFiles } from "@/lib/catalog/data";
import { indexCatalog, type CharacterChoices } from "@/lib/engine/character";
import { seenTurn } from "@/lib/engine/combat";

const idx = indexCatalog(catalogFromFiles);
import { createTestUser, deleteTestUsers } from "@/test/users";
import { castSpell, chooseAdvance, createCharacterNote, editInventory, getCharacter, magicNewRound, rollSpell, spendBoost, startTurnState, updateCharacterState } from "./characters";
import { seenOf } from "./seen-state";
import { endNegotiation, negotiate, setMoney } from "./shop";
import { endCombat, endTurn, startCombat } from "./combat";


const master = randomUUID();
const player = randomUUID();
let tableId = "";
let sceneId = "";

async function cleanup() {
  await deleteTestUsers(); // perfil, mesas, personagens, cenas, tokens, membros e chat vão junto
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
  await createTestUser(`${TAG} Mestre`, master);
  await createTestUser(`${TAG} Jogador`, player);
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

/** O estado que a ficha mostra (o que o cliente manda nas ações que gastam foco, fadiga ou ações do turno). */
const sheetSeen = async (id: string) => seenOf((await getCharacter(id, player))!);

describe("guarda das gravações (updateIfUnchanged)", () => {
  // É o que faz só uma de duas chamadas cruzadas valer: as duas leram o mesmo valor, a primeira grava, e a segunda
  // compara com o valor que leu, que já não está lá. Testado direto, sem depender de as duas se cruzarem.
  it("gravar com o valor lido antigo é recusado, e nada muda", async () => {
    const id = await newCharacter();
    const stale = (await read(id)).state;
    expect((await updateCharacterState(id, player, { marks: m(1) })).ok).toBe(true);
    const now = (await read(id)).state;
    expect(await updateIfUnchanged(characters, { column: characters.id, value: id }, [[characters.state, stale]], { state: { marks: m(2) } })).toBe(false);
    expect((await read(id)).state).toEqual(now);
    expect(await updateIfUnchanged(characters, { column: characters.id, value: id }, [[characters.state, now]], { state: { marks: m(2) } })).toBe(true);
  });
});

describe("valores absolutos: em sequência, vale o último (a tela manda o valor inteiro)", () => {
  it("marcas de dano (updateCharacterState)", async () => {
    const id = await newCharacter();
    expect((await updateCharacterState(id, player, { marks: m(1) })).ok).toBe(true);
    expect((await updateCharacterState(id, player, { marks: m(2) })).ok).toBe(true);
    expect((await read(id)).state).toMatchObject({ marks: m(2) });
  });

  it("dinheiro pela ficha (editInventory) e pelo Mestre (setMoney)", async () => {
    const id = await newCharacter();
    expect((await editInventory(id, player, { type: "money", money: 10 })).ok).toBe(true);
    expect((await editInventory(id, player, { type: "money", money: 20 })).ok).toBe(true);
    expect((await read(id)).money).toBe(20);
    expect((await setMoney(id, master, 50)).ok).toBe(true);
    expect((await setMoney(id, master, 60)).ok).toBe(true);
    expect((await read(id)).money).toBe(60);
  });
});

describe("acréscimos: em sequência, cada chamada acrescenta (aceito: a tela fecha o formulário ao salvar)", () => {
  it("notas", async () => {
    const id = await newCharacter();
    expect((await createCharacterNote(id, player, { title: "A", content: "a" })).ok).toBe(true);
    expect((await createCharacterNote(id, player, { title: "B", content: "b" })).ok).toBe(true);
    expect((await read(id)).notes.map((n) => n.title)).toEqual(["B", "A"]);
  });

  it("inventário (item da Lista de Preços)", async () => {
    const id = await newCharacter();
    const item = catalogFromFiles.equipment[0]!.slug;
    const op = { type: "add-catalog", id: item, qty: 1 };
    expect((await editInventory(id, player, op)).ok).toBe(true);
    expect((await editInventory(id, player, op)).ok).toBe(true);
    expect((await read(id)).inventory).toEqual([{ id: item, qty: 2 }]);
  });
});

describe("duas chamadas juntas: só uma vale (em qualquer ordem: o próprio dado recusa a segunda)", () => {

  it("conjurar com o mesmo estado visto: o custo sai uma vez só", async () => {
    const id = await newCharacter();
    const viewed = await sheetSeen(id);
    const r = await Promise.all([castSpell(id, player, "acender-fogo", viewed), castSpell(id, player, "acender-fogo", viewed)]);
    expect(oks(r)).toBe(1);
    const cost = idx.spells.get("acender-fogo")!.cost;
    const magic = ((await read(id)).state as { magic: { focus: number; fatigue: number } }).magic;
    const arc = 3; // feiticeiro: ARC 2 + 1 ponto
    expect(magic.focus === arc - cost || magic.fatigue === cost).toBe(true);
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
  // O combate mora em `combates` (só o servidor lê); `cenas.combate` não é mais usada.
  const combat = async () => (await db.select({ c: combats.state }).from(combats).where(eq(combats.sceneId, sceneId)))[0]?.c ?? null;
  /** A vez que o usuário está vendo na tela (o que o cliente manda ao encerrar turno ou combate). */
  const seen = async () => seenTurn((await combat())!)!;
  it("startCombat: uma iniciativa só", async () => {
    const r = await Promise.all([startCombat(sceneId, master), startCombat(sceneId, master)]);
    expect(oks(r)).toBe(1);
    expect(await combat()).toMatchObject({ round: 1, turn: 0 });
  });

  it("conjurar em combate só na vez do personagem; Nova rodada recusada", async () => {
    const order = (await combat())!.order.map((i) => i.id);
    const waiting = order[1]!;
    expect(errorOf(await castSpell(waiting, player, "acender-fogo", await sheetSeen(waiting)))).toMatch(/vez do personagem/);
    expect(errorOf(await magicNewRound(order[0]!, player, await sheetSeen(order[0]!)))).toMatch(/início do turno/);
  });

  const spentActions = async (id: string) => ((await read(id)).state as { actionsUsed?: string[] }).actionsUsed;
  const spend = (id: string) => db.update(characters).set({ state: { actionsUsed: ["quick"] } }).where(eq(characters.id, id));

  it("endTurn: dois cliques juntos avançam um turno só, e as ações de quem começa zeram junto", async () => {
    const nextUp = (await combat())!.order[1]!.id;
    await spend(nextUp);
    const viewed = await seen();
    // Os dois mandam a mesma vez: em qualquer ordem só um vale (cruzando no banco, a guarda recusa; um depois do
    // outro, o segundo já não vê a vez que mandou).
    const r = await Promise.all([endTurn(sceneId, master, viewed), endTurn(sceneId, master, viewed)]);
    expect(oks(r)).toBe(1);
    expect(await combat()).toMatchObject({ round: 1, turn: 1 });
    expect(await spentActions(nextUp)).toEqual([]);
  });

  it("endTurn: o segundo clique chegando depois de o primeiro terminar é recusado (não pula dois turnos)", async () => {
    const viewed = await seen();
    const before = await combat();
    expect((await endTurn(sceneId, master, viewed)).ok).toBe(true);
    const after = await combat();
    const second = await endTurn(sceneId, master, viewed); // a tela ainda mostrava a vez antiga
    expect(second).toEqual({ ok: false, error: CHANGED_MEANWHILE });
    expect(await combat()).toEqual(after);
    expect(after).not.toEqual(before);
  });

  it("endCombat junto com endTurn: só um vale; sem a vez passar, ninguém tem as ações zeradas", async () => {
    // Avança até o último da rodada, para encerrar o turno virar a rodada.
    let state = (await combat())!;
    while (state.turn < state.order.length - 1) {
      await endTurn(sceneId, master, seenTurn(state)!);
      state = (await combat())!;
    }
    const nextUp = state.order[0]!.id; // quem começaria a próxima rodada
    await spend(nextUp);
    const viewed = await seen();
    const r = await Promise.all([endCombat(sceneId, master, viewed), endTurn(sceneId, master, viewed)]);
    expect(oks(r)).toBe(1);
    const after = await combat();
    if (r[0]!.ok) {
      expect(after).toBeNull();
      expect(await spentActions(nextUp)).toEqual(["quick"]);
    } else {
      expect(after).toMatchObject({ round: state.round + 1, turn: 0 });
      expect(await spentActions(nextUp)).toEqual([]);
    }
    const left = await combat();
    if (left) await endCombat(sceneId, master, seenTurn(left)!);
    expect(await combat()).toBeNull();
  });
});

describe("segundo clique com a ficha antiga na tela é recusado (estado visto)", () => {
  const magicOf = async (id: string) => (await getCharacter(id, player))!.magic!;

  it("conjurar: o custo sai uma vez só", async () => {
    const id = await newCharacter();
    const viewed = await sheetSeen(id);
    expect((await castSpell(id, player, "acender-fogo", viewed)).ok).toBe(true);
    const after = await magicOf(id);
    expect(await castSpell(id, player, "acender-fogo", viewed)).toEqual({ ok: false, error: CHANGED_MEANWHILE });
    expect(await magicOf(id)).toEqual(after);
  });

  it("ampliar: cobra 1 uma vez só", async () => {
    const id = await newCharacter();
    const viewed = await sheetSeen(id);
    expect((await spendBoost(id, player, viewed)).ok).toBe(true);
    const after = await magicOf(id);
    expect(await spendBoost(id, player, viewed)).toEqual({ ok: false, error: CHANGED_MEANWHILE });
    expect(await magicOf(id)).toEqual(after);
  });

  it("nova rodada: vale uma vez sobre a ficha vista", async () => {
    const id = await newCharacter();
    await castSpell(id, player, "acender-fogo", await sheetSeen(id)); // gasta foco, para a nova rodada mudar algo
    const viewed = await sheetSeen(id);
    expect((await magicNewRound(id, player, viewed)).ok).toBe(true);
    const after = await magicOf(id);
    expect(after.focus).toBe(after.arc);
    expect(await magicNewRound(id, player, viewed)).toEqual({ ok: false, error: CHANGED_MEANWHILE }); // a tela ainda mostrava o foco gasto
    expect(await magicOf(id)).toEqual(after);
  });

  it("marca de dano gravada no meio não atrapalha conjurar (a ação só compara foco, fadiga e ações)", async () => {
    const id = await newCharacter();
    const viewed = await sheetSeen(id);
    expect((await updateCharacterState(id, player, { marks: m(1) })).ok).toBe(true);
    expect((await castSpell(id, player, "acender-fogo", viewed)).ok).toBe(true);
  });
});

describe("regras corrigidas", () => {
  it("ampliar o dano de magia sem POD não cobra foco/fadiga", async () => {
    const id = await newCharacter();
    const r = await rollSpell(id, player, "acender-fogo", "damage", true, await sheetSeen(id));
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

describe("estado gravado inválido num campo não apaga os outros", () => {
  // Ex.: um campo gravado por uma versão antiga, que a validação de hoje recusa.
  const broken = { marks: m(3), magic: { focus: 1, fatigue: 0, exhausted: 0 }, actionsUsed: ["voar"] };

  it("início do turno: ações zeram e a espiral fica", async () => {
    const id = await newCharacter({ state: broken });
    await startTurnState(id);
    const state = (await read(id)).state as Record<string, unknown>;
    expect(state.marks).toEqual(m(3));
    expect(state.actionsUsed).toEqual([]);
  });

  it("marcar dano: a magia gravada fica", async () => {
    const id = await newCharacter({ state: { ...broken, actionsUsed: undefined, marks: [1, 0, 0] } });
    expect((await updateCharacterState(id, player, { marks: m(2) })).ok).toBe(true);
    const state = (await read(id)).state as Record<string, unknown>;
    expect(state.marks).toEqual(m(2));
    expect(state.magic).toEqual(broken.magic);
  });
});
