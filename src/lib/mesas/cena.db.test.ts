// Cena com versão e combate só do servidor (Etapa 1a do plano do combate), contra o Postgres de verdade
// (`npm run test:db`, trava em src/test/db-guard.ts). Tudo leva TESTE-AUTO e é apagado no fim, mesmo se falhar.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, creatureInstances, gameTableMembers, gameTables, scenes, tokens } from "@/lib/db/schema";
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

describe("tokens e combate só pelo servidor (0036)", () => {
  it("tokens fora do Realtime (a cena continua nele, é o aviso), sem policy e sem grant", async () => {
    const pub = await db.execute<{ t: string }>(sql`
      select tablename as t from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('tokens', 'cenas', 'combates')`);
    expect(pub.map((r) => r.t)).toEqual(["cenas"]);
    const policies = await db.execute(sql`select 1 from pg_policies where schemaname = 'public' and tablename = 'tokens'`);
    expect(policies.length).toBe(0);
    const grants = await db.execute(sql`
      select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name = 'tokens' and grantee in ('anon', 'authenticated')`);
    expect(grants.length).toBe(0);
    const [rls] = await db.execute<{ on: boolean }>(sql`select relrowsecurity as on from pg_class where oid = 'public.tokens'::regclass`);
    expect(rls!.on).toBe(true);
  });

  it("cenas não tem mais a coluna combate (o combate vive em combates)", async () => {
    const cols = await db.execute(sql`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cenas' and column_name = 'combate'`);
    expect(cols.length).toBe(0);
  });
});

describe("versão da cena: todo aviso sai do banco", () => {
  it("colocar, mover e tirar o token sobem a versão uma vez cada", async () => {
    const id = await newCharacter();
    let v = await version();
    expect((await placeToken(sceneId, { kind: "personagem", id: id }, player, 1, 1)).ok).toBe(true);
    expect(await version()).toBe(++v);
    expect((await placeToken(sceneId, { kind: "personagem", id: id }, player, 2, 1)).ok).toBe(true);
    expect(await version()).toBe(++v);
    expect((await removeToken(sceneId, { kind: "personagem", id: id }, player)).ok).toBe(true);
    expect(await version()).toBe(++v);
  });

  it("apagar um personagem que está no mapa (cascata) sobe a versão", async () => {
    const id = await newCharacter();
    await placeToken(sceneId, { kind: "personagem", id: id }, player, 3, 3);
    const v = await version();
    await db.delete(characters).where(eq(characters.id, id));
    expect(await version()).toBe(v + 1);
  });

  it("trocar o grid com 10 tokens no mapa sobe a versão no máximo 2 vezes", async () => {
    for (let i = 0; i < 10; i++) await placeToken(sceneId, { kind: "personagem", id: await newCharacter() }, player, 20 + i, 20);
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
    await placeToken(sceneId, { kind: "personagem", id: id }, player, 5, 6);
    await db.execute(sql`insert into combates (cena_id, estado) values (${sceneId}, '{"round":2,"turn":0,"order":[]}'::jsonb)`);
    const v = await version();
    for (const user of [master, player]) {
      const view = (await sceneView(sceneId, user))!;
      expect(view.version).toBe(v);
      expect(view.gridSize).toBe(40);
      expect(view.background).toBeNull();
      expect(view.combat).toMatchObject({ round: 2, turn: 0 });
      expect(view.tokens.find((t) => t.characterId === id)).toMatchObject({ kind: "personagem", x: 5, y: 6, ownerId: player, grid: 40, hidden: false });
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

describe("apagar a conta pelo Supabase Auth leva tudo junto", () => {
  // O Supabase Auth apaga com o papel dele (sem acesso às tabelas do app): as triggers de apagar tokens e combates
  // (as únicas que uma cascata alcança) não podem depender do papel de quem apaga.
  it("dona de mesa com cena, personagem e criatura no mapa e combate: apaga, e a cascata leva tudo", async () => {
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({
      email: `teste-auto-${randomUUID().slice(0, 8)}@exemplo.test`,
      password: `Ta1${randomUUID()}`,
      user_metadata: { display_name: `Apagável ${randomUUID().slice(0, 6)}` },
    });
    expect(error).toBeNull();
    const owner = data.user!.id;
    const [mesa] = await db
      .insert(gameTables)
      .values({ name: `${TAG} apagar`, ownerId: owner, inviteCode: `TA${randomUUID().slice(0, 6).toUpperCase()}` })
      .returning({ id: gameTables.id });
    await db.insert(gameTableMembers).values({ tableId: mesa!.id, userId: owner });
    const [scene] = await db.insert(scenes).values({ tableId: mesa!.id, gridSize: 40 }).returning({ id: scenes.id });
    const [ch] = await db.insert(characters).values({ tableId: mesa!.id, ownerId: owner, name: `${TAG} apagar`, choices: {}, details: {} }).returning({ id: characters.id });
    await db.insert(tokens).values({ sceneId: scene!.id, characterId: ch!.id, x: 1, y: 1 });
    const [beast] = await db.insert(creatureInstances).values({ tableId: mesa!.id, creatureId: "thrullg", number: 1, hidden: false }).returning({ id: creatureInstances.id });
    await db.insert(tokens).values({ sceneId: scene!.id, instanceId: beast!.id, x: 2, y: 1 });
    await db.execute(sql`insert into combates (cena_id, estado) values (${scene!.id}, '{"round":1,"turn":0,"order":[]}'::jsonb)`);

    expect((await admin.auth.admin.deleteUser(owner)).error).toBeNull();

    const [left] = await db.execute<Record<string, number>>(sql`select
      (select count(*)::int from auth.users where id = ${owner}) as conta,
      (select count(*)::int from perfis where id = ${owner}) as perfil,
      (select count(*)::int from mesas where id = ${mesa!.id}) as mesa,
      (select count(*)::int from membros where mesa_id = ${mesa!.id}) as membros,
      (select count(*)::int from cenas where id = ${scene!.id}) as cena,
      (select count(*)::int from personagens where id = ${ch!.id}) as personagem,
      (select count(*)::int from tokens where cena_id = ${scene!.id}) as tokens,
      (select count(*)::int from criaturas_instancias where mesa_id = ${mesa!.id}) as criaturas,
      (select count(*)::int from combates where cena_id = ${scene!.id}) as combate`);
    expect(left).toEqual({ conta: 0, perfil: 0, mesa: 0, membros: 0, cena: 0, personagem: 0, tokens: 0, criaturas: 0, combate: 0 });
  });

  it("toda trigger de apagar em public roda como o dono, e ninguém de fora executa a função", async () => {
    const rows = await db.execute<{ fn: string; definer: boolean; anon: boolean; logado: boolean }>(sql`
      select distinct p.proname as fn, p.prosecdef as definer,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as logado
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
      where not t.tgisinternal and c.relnamespace = 'public'::regnamespace and t.tgtype & 8 > 0`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r).toEqual({ fn: r.fn, definer: true, anon: false, logado: false });
  });
});
