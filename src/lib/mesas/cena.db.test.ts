// Cena com versão e combate só do servidor (Etapa 1a do plano do combate), contra o Postgres de verdade
// (`npm run test:db`, trava em src/test/db-guard.ts). Tudo leva TESTE-AUTO e é apagado no fim, mesmo se falhar.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, gameTableMembers, gameTables, scenes } from "@/lib/db/schema";
import { TAG } from "@/test/fixtures";
import { createTestUser, deleteTestUsers } from "@/test/users";
import { placeToken, removeToken, sceneView } from "./tokens";
import { updateSceneGridSize } from "./queries";

const master = randomUUID();
const player = randomUUID();
let tableId = "";
let sceneId = "";

const version = async () => (await db.execute<{ v: number }>(sql`select versao as v from cenas where id = ${sceneId}`))[0]!.v;
const newCharacter = async () =>
  (await db.insert(characters).values({ tableId, ownerId: player, name: `${TAG} ${randomUUID().slice(0, 4)}`, choices: {}, details: {} }).returning({ id: characters.id }))[0]!.id;

beforeAll(async () => {
  await deleteTestUsers();
  await createTestUser(`${TAG} Mestre cena`, master);
  await createTestUser(`${TAG} Jogador cena`, player);
  const [mesa] = await db
    .insert(gameTables)
    .values({ name: `${TAG} cena`, ownerId: master, inviteCode: `TC${randomUUID().slice(0, 6).toUpperCase()}` })
    .returning({ id: gameTables.id });
  tableId = mesa!.id;
  await db.insert(gameTableMembers).values([
    { tableId, userId: master },
    { tableId, userId: player },
  ]);
  sceneId = (await db.insert(scenes).values({ tableId, gridSize: 40 }).returning({ id: scenes.id }))[0]!.id;
});

afterAll(async () => {
  await deleteTestUsers();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

describe("combates: só o servidor lê", () => {
  it("anon e authenticated não têm nenhum privilégio em combates", async () => {
    const rows = await db.execute<{ r: string }>(sql`
      select grantee || ':' || privilege_type as r from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'combates' and grantee in ('anon', 'authenticated')`);
    expect(rows.map((r) => r.r)).toEqual([]);
    const [rls] = await db.execute<{ on: boolean }>(sql`select relrowsecurity as on from pg_class where relname = 'combates'`);
    expect(rls!.on).toBe(true);
  });
});

describe("versão da cena: todo aviso sai do banco", () => {
  it("colocar, mover e tirar o token sobem a versão uma vez cada", async () => {
    const id = await newCharacter();
    let v = await version();
    expect(await placeToken(sceneId, id, player, 1, 1)).toBe(true);
    expect(await version()).toBe(++v);
    expect(await placeToken(sceneId, id, player, 2, 1)).toBe(true);
    expect(await version()).toBe(++v);
    expect(await removeToken(sceneId, id, player)).toBe(true);
    expect(await version()).toBe(++v);
  });

  it("apagar um personagem que está no mapa (cascata) sobe a versão", async () => {
    const id = await newCharacter();
    await placeToken(sceneId, id, player, 3, 3);
    const v = await version();
    await db.delete(characters).where(eq(characters.id, id));
    expect(await version()).toBe(v + 1);
  });

  it("trocar o grid com 10 tokens no mapa sobe a versão no máximo 2 vezes", async () => {
    for (let i = 0; i < 10; i++) await placeToken(sceneId, await newCharacter(), player, 20 + i, 20);
    const v = await version();
    expect(await updateSceneGridSize(sceneId, master, 80)).toBe(true); // 18 × 18: todos os 10 são recolocados
    const after = await version();
    expect(after).toBeGreaterThan(v);
    expect(after - v).toBeLessThanOrEqual(2);
    await updateSceneGridSize(sceneId, master, 40);
  });

  it("gravar o combate sobe a versão; apagar também", async () => {
    let v = await version();
    await db.execute(sql`insert into combates (cena_id, estado) values (${sceneId}, '{"round":1,"turn":0,"order":[]}'::jsonb)`);
    expect(await version()).toBe(++v);
    await db.execute(sql`update combates set estado = '{"round":1,"turn":1,"order":[]}'::jsonb where cena_id = ${sceneId}`);
    expect(await version()).toBe(++v);
    await db.execute(sql`delete from combates where cena_id = ${sceneId}`);
    expect(await version()).toBe(++v);
  });
});

describe("sceneView: o mapa inteiro numa leitura só, só para quem é da mesa", () => {
  it("Mestre e jogador recebem grid, tokens, combate e a versão; quem não é da mesa recebe null", async () => {
    const id = await newCharacter();
    await placeToken(sceneId, id, player, 5, 6);
    await db.execute(sql`insert into combates (cena_id, estado) values (${sceneId}, '{"round":2,"turn":0,"order":[]}'::jsonb)`);
    const v = await version();
    for (const user of [master, player]) {
      const view = (await sceneView(sceneId, user))!;
      expect(view.version).toBe(v);
      expect(view.gridSize).toBe(40);
      expect(view.background).toBeNull();
      expect(view.combat).toMatchObject({ round: 2, turn: 0 });
      expect(view.tokens.find((t) => t.characterId === id)).toMatchObject({ x: 5, y: 6, ownerId: player, grid: 40 });
    }
    const stranger = await createTestUser(`${TAG} Estranho cena`);
    expect(await sceneView(sceneId, stranger)).toBeNull();
    await db.execute(sql`delete from combates where cena_id = ${sceneId}`);
    expect((await sceneView(sceneId, master))!.combat).toBeNull();
  });

  it("ex-membro (expulso) recebe null", async () => {
    const gone = await createTestUser(`${TAG} Ex-membro cena`);
    await db.insert(gameTableMembers).values({ tableId, userId: gone });
    expect(await sceneView(sceneId, gone)).not.toBeNull();
    await db.delete(gameTableMembers).where(sql`${gameTableMembers.userId} = ${gone}`);
    expect(await sceneView(sceneId, gone)).toBeNull();
  });
});
