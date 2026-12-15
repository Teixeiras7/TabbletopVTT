// Tabuleiro real (Etapa 2F), contra o Postgres de verdade (`npm run test:db`, trava em src/test/db-guard.ts). Cena com
// imagem mais estreita que a área padrão; tudo leva TESTE-AUTO e é apagado no fim, mesmo se falhar.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, gameTableMembers, gameTables, scenes, tokens } from "@/lib/db/schema";
import { createTestUser, deleteTestUsers } from "@/test/users";
import { GRID_SIZES } from "./map";
import { updateSceneBackground, updateSceneGridSize } from "./queries";
import { placeToken } from "./tokens";

const TAG = "TESTE-AUTO";
const master = randomUUID();
const player = randomUUID();
const narrow = { url: "https://exemplo.test/fundo.webp", width: 1000, height: 1440 }; // 22 × 32 casas com grid 45
let sceneId = "";
let middle = "";
let edge = "";
let spare = "";

const cleanup = deleteTestUsers;
const pos = async (characterId: string) =>
  (await db.select({ x: tokens.x, y: tokens.y }).from(tokens).where(eq(tokens.characterId, characterId)))[0];

beforeAll(async () => {
  await cleanup();
  await createTestUser(`${TAG} Mestre mapa`, master);
  await createTestUser(`${TAG} Jogador mapa`, player);
  const [mesa] = await db
    .insert(gameTables)
    .values({ name: `${TAG} mapa`, ownerId: master, inviteCode: `TM${randomUUID().slice(0, 6).toUpperCase()}` })
    .returning({ id: gameTables.id });
  const tableId = mesa!.id;
  await db.insert(gameTableMembers).values([
    { tableId, userId: master },
    { tableId, userId: player },
  ]);
  const [cena] = await db
    .insert(scenes)
    .values({ tableId, gridSize: 45, backgroundUrl: narrow.url, backgroundWidth: narrow.width, backgroundHeight: narrow.height })
    .returning({ id: scenes.id });
  sceneId = cena!.id;
  const make = async (name: string) =>
    (await db.insert(characters).values({ tableId, ownerId: player, name: `${TAG} ${name}`, choices: {}, details: {} }).returning({ id: characters.id }))[0]!.id;
  [middle, edge, spare] = [await make("meio"), await make("borda"), await make("livre")];
});

afterAll(async () => {
  await cleanup();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

describe("tabuleiro com imagem mais estreita que o padrão", () => {
  it("grid 45 → 80 → 45: token no meio e na borda terminam dentro do mapa nos dois tamanhos", async () => {
    expect((await placeToken(sceneId, { kind: "personagem", id: middle }, player, 11, 16)).ok).toBe(true);
    expect((await placeToken(sceneId, { kind: "personagem", id: edge }, player, 21, 31)).ok).toBe(true); // última coluna e última linha (22 × 32)

    expect(await updateSceneGridSize(sceneId, master, 80)).toBe(true); // 12 × 18
    expect(await pos(middle)).toEqual({ x: 6, y: 9 });
    expect(await pos(edge)).toEqual({ x: 11, y: 17 });

    expect(await updateSceneGridSize(sceneId, master, 45)).toBe(true); // 22 × 32
    for (const id of [middle, edge]) {
      const p = (await pos(id))!;
      expect(p.x).toBeLessThan(22);
      expect(p.y).toBeLessThan(32);
    }
  });

  it("escrita do token: última coluna/linha aceita, uma casa além recusada, nos tamanhos de grid", async () => {
    for (const cell of GRID_SIZES) {
      expect(await updateSceneGridSize(sceneId, master, cell)).toBe(true);
      const cols = Math.max(1, Math.floor(narrow.width / cell));
      const rows = Math.floor(narrow.height / cell);
      expect((await placeToken(sceneId, { kind: "personagem", id: spare }, player, cols - 1, rows - 1)).ok).toBe(true);
      expect((await placeToken(sceneId, { kind: "personagem", id: spare }, player, cols, rows - 1)).ok).toBe(false);
      expect((await placeToken(sceneId, { kind: "personagem", id: spare }, player, cols - 1, rows)).ok).toBe(false);
      expect(await pos(spare)).toEqual({ x: cols - 1, y: rows - 1 }); // a recusada não mexeu
    }
    await updateSceneGridSize(sceneId, master, 45);
  });

  it("trocar e remover a imagem recolocam os tokens; só o Mestre muda o tabuleiro", async () => {
    await placeToken(sceneId, { kind: "personagem", id: middle }, player, 11, 16);
    expect(await updateSceneBackground(sceneId, master, { url: "https://exemplo.test/largo.webp", width: 1440, height: 600 })).toBe(true); // 32 × 13
    expect(await pos(middle)).toEqual({ x: 11, y: 12 });
    expect(await updateSceneBackground(sceneId, master, null)).toBe(true); // área padrão 32 × 32
    expect(await pos(middle)).toEqual({ x: 11, y: 12 });
    expect((await placeToken(sceneId, { kind: "personagem", id: middle }, player, 31, 31)).ok).toBe(true);
    expect(await updateSceneGridSize(sceneId, player, 80)).toBe(false);
    expect((await db.select({ g: scenes.gridSize }).from(scenes).where(eq(scenes.id, sceneId)))[0]!.g).toBe(45);
  });
});
