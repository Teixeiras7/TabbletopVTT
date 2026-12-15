// Fatia 1b, parte 1: instâncias de criatura do Bestiário, contra o Postgres de verdade (`npm run test:db`).
// Só o Mestre da mesa cria, vê, revela, ajusta e apaga; cada instância tem estado próprio; teto por mesa.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, creatureInstances, gameTableMembers, scenes, tokens } from "@/lib/db/schema";
import { TAG } from "@/test/fixtures";
import { createTestUser, deleteTestUsers } from "@/test/users";
import { LIMITS } from "./limits";
import { createTable, leaveTable } from "./queries";
import { addCreatures, bestiary, creatureSheet, creatureWindowSheet, listCreatures, removeCreature, setCreatureDamage, setCreatureHidden, setCreatureImage, removeCreatureImage, bulkCreatures } from "./creatures";
import { placeToken, removeToken, sceneView } from "./tokens";

let master = "";
let player = "";
let otherMaster = "";
let tableId = "";
let sceneId = "";

const newTable = async (owner = master) => (await createTable(owner, { name: `${TAG} criaturas`, description: null })).id;
const add = async (slug: string, qty = 1, mesa = tableId, user = master) => {
  const r = await addCreatures(mesa, user, slug, qty);
  if (!r.ok) throw new Error(r.error);
  return r.ids;
};
const stateOf = async (id: string) =>
  (await db.select({ state: creatureInstances.state }).from(creatureInstances).where(eq(creatureInstances.id, id)))[0]?.state;

beforeAll(async () => {
  await deleteTestUsers();
  master = await createTestUser(`${TAG} Mestre criaturas`);
  player = await createTestUser(`${TAG} Jogador criaturas`);
  otherMaster = await createTestUser(`${TAG} Outro Mestre criaturas`);
  tableId = await newTable();
  await db.insert(gameTableMembers).values({ tableId, userId: player });
  sceneId = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, tableId)))[0]!.id;
});

const version = async (scene = sceneId) => (await db.execute<{ v: number }>(sql`select versao as v from cenas where id = ${scene}`))[0]!.v;
/** A resposta inteira do mapa como o usuário a recebe (texto: nada da oculta pode aparecer, nem id nem nome). */
const viewText = async (user: string) => JSON.stringify(await sceneView(sceneId, user));

afterAll(async () => {
  await deleteTestUsers();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

describe("criar instâncias", () => {
  it("só o Mestre cria; numeradas por criatura na mesa; começam ocultas", async () => {
    expect(await addCreatures(tableId, player, "thrullg", 1)).toMatchObject({ ok: false });
    const [a, b] = await add("thrullg", 2);
    const [c] = await add("humano-guarda");
    const list = (await listCreatures(tableId, master))!;
    const label = (id: string) => list.find((x) => x.id === id)?.label;
    expect([label(a!), label(b!), label(c!)]).toEqual(["Thrullg #1", "Thrullg #2", "Humano Guarda #1"]);
    expect(list.every((x) => x.hidden)).toBe(true);
    // a vitalidade do livro vai junto (resumo da linha: espiral por aspecto, valor simples em PV)
    expect(list.find((x) => x.id === a)?.vitality).toEqual({ type: "espiral", FIS: 10, AGI: 8, INT: 8 });
    expect(list.find((x) => x.id === c)?.vitality).toEqual({ type: "valor", value: 7 });
    await removeCreature(a!, master);
    const [d] = await add("thrullg"); // depois de apagar o #1, a contagem continua (não repete o número de outra)
    expect((await listCreatures(tableId, master))!.find((x) => x.id === d)?.label).toBe("Thrullg #3");
  });

  it("criatura fora do catálogo e quantidade fora de 1 a 10 são recusadas", async () => {
    expect(await addCreatures(tableId, master, "dragao", 1)).toMatchObject({ ok: false });
    expect(await addCreatures(tableId, master, "thrullg", 0)).toMatchObject({ ok: false });
    expect(await addCreatures(tableId, master, "thrullg", 11)).toMatchObject({ ok: false });
  });

  it(`teto de ${LIMITS.creaturesPerTable} por mesa, também ao adicionar várias de uma vez`, async () => {
    const mesa = await newTable();
    for (let i = 0; i < 4; i++) await add("servo-erguido", 10, mesa);
    await add("servo-erguido", 9, mesa); // 49
    const over = await addCreatures(mesa, master, "servo-erguido", 2);
    expect(over).toMatchObject({ ok: false });
    expect(!over.ok && over.error).toMatch(/Limite de 50 criaturas/);
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from criaturas_instancias where mesa_id = ${mesa}`);
    expect(row!.n).toBe(49);
    expect((await add("servo-erguido", 1, mesa)).length).toBe(1);
  });
});

describe("estado de cada instância", () => {
  it("instâncias independentes: dano no #1 não muda o #2", async () => {
    const [a, b] = await add("humano-capanga", 2);
    expect(await setCreatureDamage(a!, master, { damage: 3 })).toEqual({ ok: true });
    expect(await stateOf(a!)).toMatchObject({ damage: 3 });
    expect(await stateOf(b!)).toEqual({});
  });

  it("dano é limitado pela vitalidade do livro (valor simples ou espiral)", async () => {
    const [guard] = await add("humano-guarda"); // vitalidade 7
    await setCreatureDamage(guard!, master, { damage: 99 });
    expect(await stateOf(guard!)).toMatchObject({ damage: 7 });
    const [thrullg] = await add("thrullg"); // espiral 10/8/8: ramos 5/5, 4/4, 4/4
    await setCreatureDamage(thrullg!, master, { marks: [9, 0, 9, 0, 9, 0] });
    expect(await stateOf(thrullg!)).toMatchObject({ marks: [5, 0, 4, 0, 4, 0] });
  });

  it("revelar e ocultar", async () => {
    const [id] = await add("mawg-escavador");
    expect(await setCreatureHidden(id!, master, false)).toEqual({ ok: true });
    expect((await listCreatures(tableId, master))!.find((x) => x.id === id)?.hidden).toBe(false);
    expect(await setCreatureHidden(id!, master, true)).toEqual({ ok: true });
    expect((await listCreatures(tableId, master))!.find((x) => x.id === id)?.hidden).toBe(true);
  });

  it("ficha completa: a instância com a ficha do catálogo (texto incluído)", async () => {
    const [id] = await add("filho-do-porco-xama");
    const sheet = (await creatureSheet(id!, master))!;
    expect(sheet.label).toMatch(/^Filho do Porco Xamã #\d+$/);
    expect(sheet.creature).toMatchObject({ slug: "filho-do-porco-xama", arc: { value: 4 }, vitality: { type: "espiral" } });
    expect(sheet.creature.loot.length).toBeGreaterThan(0);
    expect(sheet.spells.map((x) => x.name)).toEqual(["Lâmina Guiada", "Rajada Mística"]); // nome e texto vêm do catálogo de magias
    expect(sheet.spells[0]).toMatchObject({ cost: 1, range: "6" });
    expect(sheet.spells[0]!.text.length).toBeGreaterThan(0);
  });

  it("Bestiário para escolher: as 17 fichas completas (prévia sem adicionar), só para o Mestre", async () => {
    const before = await listCreatures(tableId, master);
    const list = (await bestiary(tableId, master))!;
    expect(list).toHaveLength(17);
    const thrullg = list.find((x) => x.creature.slug === "thrullg")!;
    expect(thrullg.creature).toMatchObject({ name: "Thrullg", pe: 11, sourcePage: 335, vitality: { type: "espiral", FIS: 10, AGI: 8, INT: 8 } });
    expect(thrullg.creature.abilities.length).toBe(4);
    const xama = list.find((x) => x.creature.slug === "filho-do-porco-xama")!;
    expect(xama.spells.map((x) => x.name)).toEqual(["Lâmina Guiada", "Rajada Mística"]); // igual à ficha da instância
    expect(await listCreatures(tableId, master)).toEqual(before); // ver a prévia não adiciona nada
    expect(await bestiary(tableId, player)).toBeNull();
    expect(await bestiary(tableId, otherMaster)).toBeNull();
  });

  it("apagar", async () => {
    const [id] = await add("servo-guerreiro");
    expect(await removeCreature(id!, master)).toEqual({ ok: true });
    expect(await stateOf(id!)).toBeUndefined();
  });
});

describe("permissões", () => {
  it("jogador não lista, não vê ficha, não revela, não ajusta, não apaga", async () => {
    const [id] = await add("thrullg");
    expect(await listCreatures(tableId, player)).toBeNull();
    expect(await creatureSheet(id!, player)).toBeNull();
    expect(await setCreatureHidden(id!, player, false)).toMatchObject({ ok: false });
    expect(await setCreatureDamage(id!, player, { marks: [1, 0, 0, 0, 0, 0] })).toMatchObject({ ok: false });
    expect(await removeCreature(id!, player)).toMatchObject({ ok: false });
    expect(await stateOf(id!)).toEqual({});
    expect((await listCreatures(tableId, master))!.find((x) => x.id === id)?.hidden).toBe(true);
  });

  it("o Mestre de outra mesa não mexe nas criaturas desta", async () => {
    const [id] = await add("thrullg");
    await newTable(otherMaster);
    expect(await addCreatures(tableId, otherMaster, "thrullg", 1)).toMatchObject({ ok: false });
    expect(await listCreatures(tableId, otherMaster)).toBeNull();
    expect(await creatureSheet(id!, otherMaster)).toBeNull();
    expect(await setCreatureHidden(id!, otherMaster, false)).toMatchObject({ ok: false });
    expect(await setCreatureDamage(id!, otherMaster, { damage: 1 })).toMatchObject({ ok: false });
    expect(await removeCreature(id!, otherMaster)).toMatchObject({ ok: false });
  });

  it("ex-membro não faz nada", async () => {
    const ex = await createTestUser(`${TAG} Ex criaturas`);
    await db.insert(gameTableMembers).values({ tableId, userId: ex });
    await leaveTable(tableId, ex);
    const [id] = await add("thrullg");
    expect(await listCreatures(tableId, ex)).toBeNull();
    expect(await bestiary(tableId, ex)).toBeNull();
    expect(await setCreatureHidden(id!, ex, false)).toMatchObject({ ok: false });
    expect(await removeCreature(id!, ex)).toMatchObject({ ok: false });
  });

  it("acesso direto: tabelas sem policy, sem GRANT e fora do Realtime", async () => {
    const grants = await db.execute(sql`
      select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name in ('criaturas', 'criaturas_instancias', 'imagens_criaturas') and grantee in ('anon', 'authenticated')`);
    expect(grants.length).toBe(0);
    const policies = await db.execute(sql`select 1 from pg_policies where tablename in ('criaturas', 'criaturas_instancias', 'imagens_criaturas')`);
    expect(policies.length).toBe(0);
    const rls = await db.execute<{ r: boolean }>(sql`select relrowsecurity r from pg_class where relname in ('criaturas', 'criaturas_instancias', 'imagens_criaturas')`);
    expect(rls.map((x) => x.r)).toEqual([true, true, true]);
    const pub = await db.execute(sql`
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('criaturas', 'criaturas_instancias', 'imagens_criaturas')`);
    expect(pub.length).toBe(0);
  });
});

describe("criatura no mapa", () => {
  it("só o Mestre coloca, move e tira; oculta não chega ao jogador (nem id, nem nome, nem casa); revelar sobe a versão", async () => {
    const [id] = await add("thrullg");
    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, player, 4, 4)).ok).toBe(false);
    let v = await version();
    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, master, 4, 4)).ok).toBe(true);
    expect(await version()).toBe(++v);
    const label = (await listCreatures(tableId, master))!.find((x) => x.id === id)!.label;

    const mine = (await sceneView(sceneId, master))!.tokens.find((t) => t.instanceId === id);
    expect(mine).toMatchObject({ kind: "criatura", name: label, x: 4, y: 4, hidden: true, characterId: null, ownerId: null });
    const theirs = await viewText(player);
    expect(theirs).not.toContain(id!);
    expect(theirs).not.toContain(label);
    expect(theirs).not.toContain(mine!.id);
    expect((await sceneView(sceneId, player))!.tokens.some((t) => t.kind === "criatura")).toBe(false);

    expect(await setCreatureHidden(id!, master, false)).toEqual({ ok: true });
    expect(await version()).toBe(++v);
    expect((await sceneView(sceneId, player))!.tokens.find((t) => t.instanceId === id)).toMatchObject({ kind: "criatura", name: label, x: 4, y: 4, hidden: false });

    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, master, 5, 4)).ok).toBe(true); // mover
    expect(await version()).toBe(++v);
    expect(await setCreatureHidden(id!, master, true)).toEqual({ ok: true }); // ocultar de novo: some para o jogador
    expect(await version()).toBe(++v);
    expect(await viewText(player)).not.toContain(id!);
    expect(await setCreatureDamage(id!, master, { marks: [1, 0, 0, 0, 0, 0] })).toEqual({ ok: true }); // dano não avisa ninguém
    expect(await version()).toBe(v);

    expect((await removeToken(sceneId, { kind: "criatura", id: id! }, player)).ok).toBe(false);
    expect((await removeToken(sceneId, { kind: "criatura", id: id! }, master)).ok).toBe(true);
    expect(await version()).toBe(++v);
    expect((await sceneView(sceneId, master))!.tokens.some((t) => t.instanceId === id)).toBe(false);
  });

  it("casa fora do tabuleiro, cena de outra mesa e Mestre de outra mesa são recusados", async () => {
    const [id] = await add("mawg-escavador");
    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, master, 999, 0)).ok).toBe(false);
    const other = await newTable(otherMaster);
    const otherScene = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, other)))[0]!.id;
    expect((await placeToken(otherScene, { kind: "criatura", id: id! }, otherMaster, 1, 1)).ok).toBe(false);
    expect((await placeToken(otherScene, { kind: "criatura", id: id! }, master, 1, 1)).ok).toBe(false);
    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, otherMaster, 1, 1)).ok).toBe(false);
  });

  it("apagar a criatura tira o token do mapa e sobe a versão", async () => {
    const [id] = await add("servo-erguido");
    await placeToken(sceneId, { kind: "criatura", id: id! }, master, 7, 7);
    const v = await version();
    await removeCreature(id!, master);
    expect(await version()).toBe(v + 1);
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from tokens where instancia_id = ${id}`);
    expect(row!.n).toBe(0);
  });

  it("o banco exige exatamente um dono do token (personagem ou criatura) e uma criatura por casa de cena", async () => {
    const [id] = await add("servo-erguido");
    const [ch] = await db.insert(characters).values({ tableId, ownerId: player, name: `${TAG} c`, choices: {}, details: {} }).returning({ id: characters.id });
    const fails = (values: typeof tokens.$inferInsert) =>
      db.insert(tokens).values(values).then(
        () => false,
        () => true,
      );
    expect(await fails({ sceneId, x: 1, y: 1 })).toBe(true);
    expect(await fails({ sceneId, characterId: ch!.id, instanceId: id!, x: 1, y: 1 })).toBe(true);
    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, master, 1, 1)).ok).toBe(true);
    expect(await fails({ sceneId, instanceId: id!, x: 2, y: 2 })).toBe(true); // a mesma criatura duas vezes na cena
    expect((await placeToken(sceneId, { kind: "personagem", id: ch!.id }, player, 2, 2)).ok).toBe(true); // personagem continua como antes
  });
});

describe("imagem da criatura (por tipo, salva na mesa)", () => {
  const url = (n: string) => `https://exemplo.test/${n}.webp`;
  const slug = "mawg-escavador-alfa";

  it("só o Mestre grava; todas as instâncias usam a mesma; continua depois de apagar todas; trocar devolve o arquivo velho", async () => {
    const mesa = await newTable();
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: player });
    const [a, b] = await add(slug, 2, mesa);
    expect(await setCreatureImage(mesa, player, slug, url("x"), `${mesa}/criaturas/x`)).toMatchObject({ ok: false });
    expect(await setCreatureImage(mesa, otherMaster, slug, url("x"), `${mesa}/criaturas/x`)).toMatchObject({ ok: false });
    expect(await setCreatureImage(mesa, master, "dragao", url("x"), `${mesa}/criaturas/x`)).toMatchObject({ ok: false });
    expect(await setCreatureImage(mesa, master, slug, url("1"), "p1")).toEqual({ ok: true, oldPath: null });

    const images = async () => (await listCreatures(mesa, master))!.map((x) => x.imageUrl);
    expect(await images()).toEqual([url("1"), url("1")]);
    expect((await creatureSheet(b!, master))!.imageUrl).toBe(url("1"));
    const entries = (await bestiary(mesa, master))!;
    expect(entries.find((e) => e.creature.slug === slug)!.imageUrl).toBe(url("1")); // prévia do Bestiário
    expect(entries.filter((e) => e.imageUrl !== null)).toHaveLength(1);
    expect((await bestiary(tableId, master))!.find((e) => e.creature.slug === slug)!.imageUrl).toBeNull(); // é da mesa, não do catálogo

    expect(await setCreatureImage(mesa, master, slug, url("2"), "p2")).toEqual({ ok: true, oldPath: "p1" });
    await removeCreature(a!, master);
    await removeCreature(b!, master);
    await add(slug, 1, mesa);
    expect(await images()).toEqual([url("2")]);
  });

  it("mapa: oculta não manda imagem nem número ao jogador; revelada manda; versão sobe só com token revelado", async () => {
    const kind = "dregg-instiga-dor";
    const [id] = await add(kind);
    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, master, 6, 6)).ok).toBe(true);
    let v = await version();
    expect(await setCreatureImage(tableId, master, kind, url("d1"), "d1")).toMatchObject({ ok: true });
    expect(await version()).toBe(v); // só oculta no mapa: ninguém é avisado
    const mine = (await sceneView(sceneId, master))!.tokens.find((t) => t.instanceId === id)!;
    expect(mine).toMatchObject({ imageUrl: url("d1"), hidden: true });
    expect(mine.number).toBe(Number(mine.name.split("#")[1]));
    expect(await viewText(player)).not.toContain(url("d1"));

    await setCreatureHidden(id!, master, false);
    v = await version();
    expect((await sceneView(sceneId, player))!.tokens.find((t) => t.instanceId === id)).toMatchObject({ imageUrl: url("d1"), number: mine.number });
    expect(await setCreatureImage(tableId, master, kind, url("d2"), "d2")).toMatchObject({ ok: true, oldPath: "d1" });
    expect(await version()).toBe(v + 1); // revelada no mapa: o jogador busca a imagem nova
    expect((await sceneView(sceneId, player))!.tokens.find((t) => t.instanceId === id)!.imageUrl).toBe(url("d2"));
    // personagem não tem número
    const [ch] = await db.insert(characters).values({ tableId, ownerId: player, name: `${TAG} n`, choices: {}, details: {} }).returning({ id: characters.id });
    await placeToken(sceneId, { kind: "personagem", id: ch!.id }, player, 3, 3);
    expect((await sceneView(sceneId, player))!.tokens.find((t) => t.characterId === ch!.id)!.number).toBeNull();
  });

  it("remover: só o Mestre; devolve o arquivo para apagar; sem imagem não dá erro; lista e token voltam ao disco simples", async () => {
    const kind = "humano-arcanista";
    const [id] = await add(kind);
    expect((await placeToken(sceneId, { kind: "criatura", id: id! }, master, 8, 8)).ok).toBe(true);
    await setCreatureHidden(id!, master, false);
    await setCreatureImage(tableId, master, kind, url("arc"), "arc");
    const ex = await createTestUser(`${TAG} Ex imagem`);
    await db.insert(gameTableMembers).values({ tableId, userId: ex });
    await leaveTable(tableId, ex);
    for (const who of [player, otherMaster, ex]) expect(await removeCreatureImage(tableId, who, kind)).toMatchObject({ ok: false });
    expect((await listCreatures(tableId, master))!.find((x) => x.id === id)!.imageUrl).toBe(url("arc")); // nada mudou

    const v = await version();
    expect(await removeCreatureImage(tableId, master, kind)).toEqual({ ok: true, oldPath: "arc" });
    expect(await version()).toBe(v + 1); // revelada no mapa: o jogador busca e vê o disco simples
    expect((await listCreatures(tableId, master))!.find((x) => x.id === id)!.imageUrl).toBeNull();
    expect((await sceneView(sceneId, player))!.tokens.find((t) => t.instanceId === id)!.imageUrl).toBeNull();
    expect(await removeCreatureImage(tableId, master, kind)).toEqual({ ok: true, oldPath: null }); // de novo: sem erro
    expect(await version()).toBe(v + 1);
  });

  it("remover a imagem de um tipo só oculto não avisa os jogadores", async () => {
    const kind = "humano-ladrao";
    const [id] = await add(kind);
    await placeToken(sceneId, { kind: "criatura", id: id! }, master, 8, 9);
    await setCreatureImage(tableId, master, kind, url("l"), "l");
    const v = await version();
    expect(await removeCreatureImage(tableId, master, kind)).toMatchObject({ ok: true });
    expect(await version()).toBe(v);
  });

  it("apagar a mesa apaga as imagens dela", async () => {
    const mesa = await newTable();
    await setCreatureImage(mesa, master, "thrullg", url("t"), "t");
    await db.execute(sql`delete from mesas where id = ${mesa}`);
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from imagens_criaturas where mesa_id = ${mesa}`);
    expect(row!.n).toBe(0);
  });
});

describe("ações em lote (aba Mestre: apagar, revelar, ocultar várias)", () => {
  const url = (n: string) => `https://exemplo.test/${n}.webp`;
  /** Mesa nova com o jogador, a cena dela e `n` criaturas no mapa (todas ocultas). */
  async function board(slug: string, n: number) {
    const mesa = await newTable();
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: player });
    const scene = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, mesa)))[0]!.id;
    const ids = await add(slug, Math.min(n, 10), mesa);
    while (ids.length < n) ids.push(...(await add(slug, Math.min(n - ids.length, 10), mesa)));
    for (const [i, id] of ids.entries()) expect((await placeToken(scene, { kind: "criatura", id: id }, master, i % 10, Math.floor(i / 10))).ok).toBe(true);
    return { mesa, scene, ids };
  }
  const count = async (mesa: string) =>
    (await db.execute<{ n: number }>(sql`select count(*)::int n from criaturas_instancias where mesa_id = ${mesa}`))[0]!.n;

  it("revelar 5 em lote avisa o jogador uma vez só; ocultar também", async () => {
    const { mesa, scene, ids } = await board("mawg-escavador", 5);
    let v = await version(scene);
    expect(await bulkCreatures(mesa, master, ids, "revelar")).toEqual({ ok: true, count: 5 });
    expect(await version(scene)).toBe(++v);
    expect((await sceneView(scene, player))!.tokens.filter((t) => t.kind === "criatura")).toHaveLength(5);
    expect(await bulkCreatures(mesa, master, ids, "ocultar")).toEqual({ ok: true, count: 5 });
    expect(await version(scene)).toBe(++v);
    expect((await sceneView(scene, player))!.tokens.filter((t) => t.kind === "criatura")).toHaveLength(0);
    expect(await setCreatureDamage(ids[0]!, master, { damage: 1 })).toEqual({ ok: true }); // dano continua sem avisar
    expect(await version(scene)).toBe(v);
  });

  it("apagar 30 no mapa: some tudo, um aviso só; a imagem do tipo fica na mesa", async () => {
    const { mesa, scene, ids } = await board("servo-erguido", 30);
    await setCreatureImage(mesa, master, "servo-erguido", url("se"), "se");
    const v = await version(scene);
    expect(await bulkCreatures(mesa, master, ids, "apagar")).toEqual({ ok: true, count: 30 });
    expect(await version(scene)).toBe(v + 1);
    expect(await count(mesa)).toBe(0);
    expect((await sceneView(scene, master))!.tokens).toHaveLength(0);
    const [again] = await add("servo-erguido", 1, mesa);
    expect((await listCreatures(mesa, master))!.find((x) => x.id === again)!.imageUrl).toBe(url("se"));
  });

  it("só o Mestre da mesa; id de outra mesa recusa o pedido inteiro sem mexer em nada; lista vazia ou acima do teto é recusada", async () => {
    const { mesa, ids } = await board("thrullg", 3);
    const [foreign] = await add("thrullg"); // da mesa principal
    const ex = await createTestUser(`${TAG} Ex lote`);
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: ex });
    await leaveTable(mesa, ex);
    for (const who of [player, otherMaster, ex]) expect(await bulkCreatures(mesa, who, ids, "apagar")).toMatchObject({ ok: false });
    expect(await bulkCreatures(mesa, master, [...ids, foreign!], "apagar")).toMatchObject({ ok: false });
    expect(await bulkCreatures(mesa, master, [...ids, foreign!], "revelar")).toMatchObject({ ok: false });
    expect(await count(mesa)).toBe(3);
    expect((await listCreatures(mesa, master))!.every((x) => x.hidden)).toBe(true);
    expect(await stateOf(foreign!)).toEqual({});
    expect(await bulkCreatures(mesa, master, [], "apagar")).toMatchObject({ ok: false });
    const tooMany = Array.from({ length: LIMITS.creaturesPerTable + 1 }, () => ids[0]!);
    expect(await bulkCreatures(mesa, master, tooMany, "apagar")).toMatchObject({ ok: false });
    expect(await bulkCreatures(mesa, master, [ids[0]!, ids[0]!], "apagar")).toEqual({ ok: true, count: 1 }); // repetido conta uma vez
  });
});

describe("ficha da criatura em janela separada (/mesas/<mesa>/criaturas/<id>)", () => {
  it("só o Mestre da mesa abre; jogador, outro Mestre, ex-membro e criatura de outra mesa: não encontrada", async () => {
    const [id] = await add("thrullg");
    expect(await creatureWindowSheet(tableId, id!, master)).toMatchObject({ id, tableId, label: expect.stringMatching(/^Thrullg #\d+$/) });
    expect(await creatureWindowSheet(tableId, id!, player)).toBeNull();
    expect(await creatureWindowSheet(tableId, id!, otherMaster)).toBeNull();
    const ex = await createTestUser(`${TAG} Ex-membro janela`);
    await db.insert(gameTableMembers).values({ tableId, userId: ex });
    await db.delete(gameTableMembers).where(eq(gameTableMembers.userId, ex));
    expect(await creatureWindowSheet(tableId, id!, ex)).toBeNull();
    // o mesmo Mestre com outra mesa: a criatura desta mesa não abre pelo endereço da outra
    const other = await newTable();
    expect(await creatureWindowSheet(other, id!, master)).toBeNull();
    // criatura apagada: não encontrada
    await removeCreature(id!, master);
    expect(await creatureWindowSheet(tableId, id!, master)).toBeNull();
  });
});
