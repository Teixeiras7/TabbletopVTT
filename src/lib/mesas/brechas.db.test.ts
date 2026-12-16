// Etapa 2E: brechas e limites de conta, contra o Postgres de verdade (`npm run test:db`, trava em src/test/db-guard.ts).
// Contas de teste em auth.users (perfil pela trigger); tudo é apagado no fim, mesmo se falhar.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { characters, chatMessages, combats, creatureImageReservations, gameTableMembers, gameTables, infos, profiles, scenes, tokens } from "@/lib/db/schema";
import { seenTurn } from "@/lib/engine/combat";
import { TAG, caster, details } from "@/test/fixtures";
import { createTestUser, deleteTestUsers } from "@/test/users";
import { LIMITS } from "./limits";
import { createTable, joinTableByCode, kickMember, leaveTable, regenerateInviteCode } from "./queries";
import { castSpell, createCharacter, createCharacterNote, editInventory, updateCharacterDetails, updateCharacterState } from "./characters";
import { placeToken, removeToken } from "./tokens";
import { endTurn, startCombat } from "./combat";
import { sendChatMessage } from "./chat";
import { createInfo, deleteInfo, getEditableInfo, updateInfo } from "./infos";
import { negotiate, setMoney } from "./shop";
import { removeTableImages } from "./storage";
import { releaseCreatureImagePath, reserveCreatureImage } from "./creatures";

const U = "00000000-0000-0000-0000-000000000000";
const big = (n: number) => "€".repeat(n); // 3 bytes por caractere: o maior texto real que o zod aceita
const errorOf = (r: { ok: boolean; errors?: string[]; error?: string }) => r.errors?.join(" ") ?? r.error;
const rejects = async (p: Promise<unknown>) => {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
};

let master = "";
let player = "";
let other = "";
let tableId = "";
let sceneId = "";

async function newTable(owner = master, name = `${TAG} brechas`) {
  const t = await createTable(owner, { name, description: null });
  return t.id;
}
async function newCharacter(owner = player, mesa = tableId) {
  const [row] = await db
    .insert(characters)
    .values({ tableId: mesa, ownerId: owner, name: `${TAG} ${randomUUID().slice(0, 4)}`, choices: caster, details })
    .returning({ id: characters.id });
  return row!.id;
}

beforeAll(async () => {
  await deleteTestUsers();
  master = await createTestUser(`${TAG} Mestre brechas`);
  player = await createTestUser(`${TAG} Jogador brechas`);
  other = await createTestUser(`${TAG} Outro brechas`);
  tableId = await newTable();
  await db.insert(gameTableMembers).values([
    { tableId, userId: player },
    { tableId, userId: other },
  ]);
  sceneId = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, tableId)))[0]!.id;
});

afterAll(async () => {
  await deleteTestUsers();
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end();
});

describe("acesso direto ao banco (REST/Realtime)", () => {
  it("authenticated só tem SELECT nas 8 tabelas com policy de leitura; anon nada; catálogo, tokens e combates fechados", async () => {
    const rows = await db.execute<{ grantee: string; table_name: string; privilege_type: string }>(sql`
      select grantee, table_name, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3`);
    expect(rows.map((r) => `${r.grantee}:${r.table_name}:${r.privilege_type}`)).toEqual(
      ["cenas", "imagens_criaturas_reservas", "infos", "membros", "mensagens", "mesas", "perfis", "personagens"].map((t) => `authenticated:${t}:SELECT`),
    );
  });

  it("as policies cenas_editar_mestre e perfis_editar_proprio não existem mais (só o servidor grava)", async () => {
    const rows = await db.execute(sql`select 1 from pg_policies where policyname in ('cenas_editar_mestre', 'perfis_editar_proprio')`);
    expect(rows.length).toBe(0);
  });

  it("tabela nova criada pelas migrations não dá nada a anon nem a authenticated (privilégios padrão do postgres)", async () => {
    const rows = await db.execute<{ acl: string }>(sql`
      select defaclacl::text as acl from pg_default_acl
      where defaclnamespace = 'public'::regnamespace and pg_get_userbyid(defaclrole) = 'postgres' and defaclobjtype = 'r'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.acl).not.toMatch(/\b(anon|authenticated)=/);
  });
});

describe("índices e unicidade (0044)", () => {
  it("índices das buscas por dono e por personagem no mapa", async () => {
    const rows = await db.execute<{ name: string }>(sql`select indexname as name from pg_indexes where schemaname = 'public'`);
    const names = rows.map((r) => r.name);
    for (const idx of ["tokens_personagem_idx", "mesas_dono_idx", "personagens_dono_idx", "cenas_mesa_unique"]) expect(names, idx).toContain(idx);
  });

  it("uma cena por mesa: a segunda é recusada", async () => {
    const mesa = await newTable(other, `${TAG} cena única`); // createTable já cria a cena
    expect(await rejects(db.insert(scenes).values({ tableId: mesa }))).toBe(true);
  });
});

describe("CHECKs no banco", () => {
  const fails = (q: ReturnType<typeof sql>) => rejects(db.execute(q));

  it("apelido: 2 a 60 caracteres, sem espaço nas pontas, sem @", async () => {
    for (const bad of ["A", "x".repeat(61), " Ana", "Ana ", "ana@x"]) {
      expect(await fails(sql`update ${profiles} set nome = ${bad} where id = ${other}`), bad).toBe(true);
    }
    expect(await fails(sql`update ${profiles} set nome = ${"Bê"} where id = ${other}`)).toBe(false);
    await db.update(profiles).set({ displayName: `${TAG} Outro brechas` }).where(eq(profiles.id, other));
  });

  it("textos, xp, dinheiro, grid e tokens", async () => {
    const id = await newCharacter();
    expect(await fails(sql`update ${gameTables} set nome = ${"x".repeat(61)} where id = ${tableId}`)).toBe(true);
    expect(await fails(sql`update ${gameTables} set descricao = ${"x".repeat(301)} where id = ${tableId}`)).toBe(true);
    expect(await fails(sql`update ${characters} set nome = ${"x".repeat(81)} where id = ${id}`)).toBe(true);
    expect(await fails(sql`update ${scenes} set nome = ${"x".repeat(61)} where id = ${sceneId}`)).toBe(true);
    expect(await fails(sql`insert into ${chatMessages} (mesa_id, autor_id, autor_nome, texto) values (${tableId}, ${player}, 'x', ${"x".repeat(2001)})`)).toBe(true);
    expect(await fails(sql`insert into ${infos} (mesa_id, tipo, nome, criado_por) values (${tableId}, 'note', ${"x".repeat(61)}, ${player})`)).toBe(true);
    expect(await fails(sql`insert into ${infos} (mesa_id, tipo, nome, descricao, criado_por) values (${tableId}, 'note', 'n', ${"x".repeat(5001)}, ${player})`)).toBe(true);
    for (const xp of [-1, 1001]) expect(await fails(sql`update ${characters} set xp = ${xp} where id = ${id}`), `xp ${xp}`).toBe(true);
    expect(await fails(sql`update ${characters} set xp = 1000 where id = ${id}`)).toBe(false);
    for (const d of [-0.5, 1_000_000.5]) expect(await fails(sql`update ${characters} set dinheiro = ${d} where id = ${id}`), `dinheiro ${d}`).toBe(true);
    expect(await fails(sql`update ${characters} set dinheiro = 1000000 where id = ${id}`)).toBe(false);
    for (const g of [0, 50, 161]) expect(await fails(sql`update ${scenes} set tamanho_grid = ${g} where id = ${sceneId}`), `grid ${g}`).toBe(true);
    expect(await fails(sql`update ${scenes} set tamanho_grid = 45 where id = ${sceneId}`)).toBe(false);
    for (const [x, y] of [[-1, 0], [0, -1], [1001, 0], [0, 1001]]) {
      expect(await fails(sql`insert into ${tokens} (cena_id, personagem_id, x, y) values (${sceneId}, ${id}, ${x}, ${y})`), `token ${x},${y}`).toBe(true);
    }
    expect(await fails(sql`insert into ${tokens} (cena_id, personagem_id, x, y) values (${sceneId}, ${id}, 1000, 1000)`)).toBe(false);
    expect(await fails(sql`update ${scenes} set fundo_largura = 0, fundo_altura = 10 where id = ${sceneId}`)).toBe(true);
    await db.delete(characters).where(eq(characters.id, id));
  });

  it("jsonb: o maior caso real cabe; acima do teto, não", async () => {
    const id = await newCharacter();
    const notes = Array.from({ length: LIMITS.notesPerCharacter }, () => ({ id: U, title: big(80), content: big(5000) }));
    const equipment = (await db.execute<{ id: string }>(sql`select id from equipamentos`)).map((e) => ({ id: e.id, qty: 999999 }));
    const text = Array.from({ length: LIMITS.textItemsPerCharacter }, () => ({ custom: U, name: big(80), description: big(2000), qty: 9999, price: 1000000 }));
    const fullDetails = { name: big(80), age: big(40), nationality: big(80), filiation: big(160), organization: big(160), height: big(40), weight: big(40), crimes: big(700), appearance: big(1500) };
    await db.update(characters).set({ notes, inventory: [...equipment, ...text], details: fullDetails }).where(eq(characters.id, id));

    const tooMany = [...notes, { id: U, title: "a", content: "b" }];
    expect(await rejects(db.update(characters).set({ notes: tooMany }).where(eq(characters.id, id)))).toBe(true);
    const tooManyText = [...text, { custom: U, name: "a", description: "", qty: 1 }];
    expect(await rejects(db.update(characters).set({ inventory: tooManyText }).where(eq(characters.id, id)))).toBe(true);
    const tooBig = notes.map((n) => ({ ...n, content: big(6000) }));
    expect(await rejects(db.update(characters).set({ notes: tooBig }).where(eq(characters.id, id)))).toBe(true);
    expect(await rejects(db.update(characters).set({ details: { ...fullDetails, appearance: big(3000) } }).where(eq(characters.id, id)))).toBe(true);
    await db.delete(characters).where(eq(characters.id, id));
  });

  it("equipamento: começa vazio; o maior caso real (60 registros e balas soltas) cabe; acima de 16 KB, não", async () => {
    const id = await newCharacter();
    const [row] = await db.select({ equipment: characters.equipment }).from(characters).where(eq(characters.id, id));
    expect(row!.equipment).toEqual({});
    // Chaves são slugs do catálogo ou UUIDs (ASCII); o teto de 80 caracteres é do zod da engine.
    const key = "k".repeat(80);
    const items = Array.from({ length: 60 }, () => ({ key, hand: "main", loaded: 99 }));
    const loose = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`${i}${key}`.slice(0, 80), 99]));
    await db.update(characters).set({ equipment: { armor: key, items, loose } }).where(eq(characters.id, id));
    expect(await rejects(db.update(characters).set({ equipment: { armor: null, items: [...items, ...items, ...items], loose } }).where(eq(characters.id, id)))).toBe(true);
    await db.delete(characters).where(eq(characters.id, id));
  });
});

describe("tetos de quantidade", () => {
  it(`mesas criadas por usuário: ${LIMITS.tablesPerUser}, mesmo com dois cliques juntos`, async () => {
    const owner = await createTestUser(`${TAG} Dono de mesas`);
    for (let i = 0; i < LIMITS.tablesPerUser - 1; i++) await newTable(owner);
    const two = await Promise.allSettled([newTable(owner), newTable(owner)]);
    expect(two.filter((r) => r.status === "fulfilled").length).toBe(1);
    const failed = two.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(failed.reason?.cause?.message ?? failed.reason?.message)).toMatch(/Limite de 10 mesas/);
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int n from mesas where dono_id = ${owner}`);
    expect(row!.n).toBe(LIMITS.tablesPerUser);
  });

  it(`personagens por mesa: ${LIMITS.charactersPerTable}`, async () => {
    const mesa = await newTable(master, `${TAG} cheia`);
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: player });
    for (let i = 0; i < LIMITS.charactersPerTable; i++) await newCharacter(player, mesa);
    const r = await createCharacter(mesa, player, caster, { ...details, name: `${TAG} 31` });
    expect(errorOf(r)).toMatch(/Limite de 30 personagens/);
  });

  it(`notas (${LIMITS.notesPerCharacter}) e itens de texto (${LIMITS.textItemsPerCharacter}) por personagem`, async () => {
    const id = await newCharacter();
    const notes = Array.from({ length: LIMITS.notesPerCharacter }, (_, i) => ({ id: randomUUID(), title: `n${i}`, content: "x" }));
    const text = Array.from({ length: LIMITS.textItemsPerCharacter }, (_, i) => ({ custom: randomUUID(), name: `i${i}`, description: "", qty: 1 }));
    await db.update(characters).set({ notes, inventory: text }).where(eq(characters.id, id));
    expect(errorOf(await createCharacterNote(id, player, { title: "mais", content: "uma" }))).toMatch(/Limite de 30 notas/);
    expect(errorOf(await editInventory(id, player, { type: "add-custom", name: "mais", description: "", qty: 1 }))).toMatch(/Limite de 50 itens de texto/);
    expect((await editInventory(id, player, { type: "add-catalog", id: "corda-de-canhamo-6-metros", qty: 1 })).ok).toBe(true); // item da lista não conta
  });

  it(`infos por mesa: ${LIMITS.infosPerTable}`, async () => {
    const mesa = await newTable(master, `${TAG} infos`);
    await db.insert(infos).values(Array.from({ length: LIMITS.infosPerTable }, (_, i) => ({ tableId: mesa, kind: "note" as const, name: `n${i}`, createdBy: master })));
    const err = await createInfo(mesa, master, { kind: "note", name: "mais", description: "x", imageUrl: null }).catch((e) => e);
    expect(String(err?.cause?.message ?? err?.message)).toMatch(/Limite de 100 infos/);
  });
});

describe("Mestre: expulsar e trocar o código", () => {
  it("só o Mestre expulsa; não expulsa a si mesmo; o expulso não volta pelo código velho", async () => {
    const mesa = await newTable(master, `${TAG} expulsar`);
    const code = (await db.execute<{ code: string }>(sql`select codigo_convite code from mesas where id = ${mesa}`))[0]!.code;
    await joinTableByCode(player, code);
    await joinTableByCode(other, code);
    expect(await kickMember(mesa, other, player)).toBe(false); // jogador não expulsa
    expect(await kickMember(mesa, master, master)).toBe(false);
    expect(await kickMember(mesa, master, player)).toBe(true);
    const members = await db.select({ u: gameTableMembers.userId }).from(gameTableMembers).where(eq(gameTableMembers.tableId, mesa));
    expect(members.map((m) => m.u).sort()).toEqual([master, other].sort());

    expect(await regenerateInviteCode(mesa, other)).toBeNull();
    const fresh = await regenerateInviteCode(mesa, master);
    expect(fresh).toMatch(/^[A-Z0-9]{6,}$/);
    expect(fresh).not.toBe(code);
    expect(await joinTableByCode(player, code)).toBeNull();
    expect(await joinTableByCode(player, fresh!)).toBe(mesa);
  });
});

describe("ex-membro não age mais", () => {
  it("encerrar turno, token, ficha, notas, inventário, loja, magia, chat e infos são recusados", async () => {
    const mesa = await newTable(master, `${TAG} ex-membro`);
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: player });
    const cena = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, mesa)))[0]!.id;
    const id = await newCharacter(player, mesa);
    expect((await placeToken(cena, { kind: "personagem", id: id }, player, 1, 1)).ok).toBe(true);
    expect((await startCombat(cena, master)).ok).toBe(true); // a vez é do personagem do jogador
    const note = await createInfo(mesa, player, { kind: "note", name: "minha", description: "x", imageUrl: null });

    const viewed = seenTurn((await db.select({ s: combats.state }).from(combats).where(eq(combats.sceneId, cena)))[0]!.s)!;
    expect(await leaveTable(mesa, player)).toBe("left");
    expect((await endTurn(cena, player, viewed)).ok).toBe(false);
    expect((await placeToken(cena, { kind: "personagem", id: id }, player, 2, 2)).ok).toBe(false);
    expect((await removeToken(cena, { kind: "personagem", id: id }, player)).ok).toBe(false);
    expect((await updateCharacterState(id, player, { marks: [1, 0, 0, 0, 0, 0] })).ok).toBe(false);
    expect((await updateCharacterDetails(id, player, { ...details, name: `${TAG} outro` })).ok).toBe(false);
    expect((await createCharacterNote(id, player, { title: "a", content: "b" })).ok).toBe(false);
    expect((await editInventory(id, player, { type: "money", money: 999 })).ok).toBe(false);
    expect((await setMoney(id, player, 999)).ok).toBe(false);
    expect((await negotiate(id, player, "buy", "INT")).ok).toBe(false);
    expect((await castSpell(id, player, "acender-fogo", { magic: { focus: 3, fatigue: 0, exhausted: 0 }, actionsUsed: [] })).ok).toBe(false);
    expect((await createCharacter(mesa, player, caster, details)).ok).toBe(false);
    expect(await sendChatMessage(mesa, player, "oi")).toBeNull();
    expect(await createInfo(mesa, player, { kind: "note", name: "n", description: "x", imageUrl: null })).toBeNull();
    expect(await getEditableInfo(note!.id, player)).toBeNull();
    expect(await updateInfo(note!.id, player, { name: "mudou", description: "y" })).toBeNull();
    expect(await deleteInfo(note!.id, player)).toBeNull();
    // o personagem dele continua na mesa, e o Mestre continua mexendo
    expect((await placeToken(cena, { kind: "personagem", id: id }, master, 3, 3)).ok).toBe(true);
    expect((await endTurn(cena, master, viewed)).ok).toBe(true);
  });

  it("imagem do personagem: a policy do Storage recusa o ex-membro (cliente do próprio usuário)", async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const email = `teste-auto-${randomUUID().slice(0, 8)}@exemplo.test`;
    const password = `Ta1${randomUUID()}`; // só existe dentro do teste
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: `${TAG} Imagem` } });
    expect(error).toBeNull();
    const userId = data.user!.id;
    const mesa = await newTable(master, `${TAG} imagem`);
    await db.insert(gameTableMembers).values({ tableId: mesa, userId });
    const id = await newCharacter(userId, mesa);
    const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const path = `${mesa}/${id}/image`;
    const bucket = client.storage.from("character-images");
    expect((await bucket.upload(path, png, { upsert: true, contentType: "image/png" })).error).toBeNull(); // membro: pode
    await leaveTable(mesa, userId);
    expect((await bucket.upload(path, png, { upsert: true, contentType: "image/png" })).error).not.toBeNull(); // ex-membro: não
    await admin.storage.from("character-images").remove([path]);
  });
});

describe("Storage: imagem de info só com o nome exato de uma info de imagem que existe", () => {
  it("Mestre envia para a info dele; id inventado, nota ou nome com sufixo são recusados", async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const email = `teste-auto-${randomUUID().slice(0, 8)}@exemplo.test`;
    const password = `Ta1${randomUUID()}`; // só existe dentro do teste
    const { data } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: `${TAG} Mestre img` } });
    const owner = data.user!.id;
    const mesa = await newTable(owner, `${TAG} info img`);
    const image = await createInfo(mesa, owner, { kind: "image", name: "mapa", description: null, imageUrl: null });
    const note = await createInfo(mesa, owner, { kind: "note", name: "nota", description: "x", imageUrl: null });
    const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const bucket = client.storage.from("info-images");
    const put = async (name: string) => (await bucket.upload(name, png, { upsert: true, contentType: "image/png" })).error === null;
    expect(await put(`${mesa}/${image!.id}`)).toBe(true);
    expect(await put(`${mesa}/${randomUUID()}`)).toBe(false);
    expect(await put(`${mesa}/${note!.id}`)).toBe(false);
    expect(await put(`${mesa}/${image!.id}x`)).toBe(false);
    await admin.storage.from("info-images").remove([`${mesa}/${image!.id}`]);
  });
});

describe("conta apagada", () => {
  it("mensagem e info ficam na mesa sem autor; info sem autor é do Mestre (jogador comum não edita)", async () => {
    const gone = await createTestUser(`${TAG} Vai sair`);
    const mesa = await newTable(master, `${TAG} conta apagada`);
    await db.insert(gameTableMembers).values([
      { tableId: mesa, userId: gone },
      { tableId: mesa, userId: player },
    ]);
    const message = await sendChatMessage(mesa, gone, "estive aqui");
    const note = await createInfo(mesa, gone, { kind: "note", name: "nota dele", description: "x", imageUrl: null });
    const charId = await newCharacter(gone, mesa);

    await db.execute(sql`delete from auth.users where id = ${gone}`);

    expect(await db.select().from(profiles).where(eq(profiles.id, gone))).toHaveLength(0);
    expect(await db.select().from(gameTableMembers).where(and(eq(gameTableMembers.tableId, mesa), eq(gameTableMembers.userId, gone)))).toHaveLength(0);
    expect(await db.select().from(characters).where(eq(characters.id, charId))).toHaveLength(0);
    const [msg] = await db.select().from(chatMessages).where(eq(chatMessages.id, message!.id));
    expect([msg?.authorId, msg?.authorName]).toEqual([null, `${TAG} Vai sair`]);
    const [info] = await db.select().from(infos).where(eq(infos.id, note!.id));
    expect(info?.createdBy).toBeNull();

    expect(await getEditableInfo(note!.id, player)).toBeNull();
    expect(await updateInfo(note!.id, player, { name: "mudei", description: "y" })).toBeNull();
    expect(await deleteInfo(note!.id, player)).toBeNull();
    expect(await updateInfo(note!.id, master, { name: "do Mestre agora", description: "y" })).not.toBeNull();
  });

  it("apagar o Mestre apaga as mesas dele", async () => {
    const owner = await createTestUser(`${TAG} Mestre que sai`);
    const mesa = await newTable(owner, `${TAG} some`);
    await db.execute(sql`delete from auth.users where id = ${owner}`);
    expect(await db.select().from(gameTables).where(eq(gameTables.id, mesa))).toHaveLength(0);
  });
});

describe("Storage: imagem de criatura com nome aleatório, só o Mestre da mesa", () => {
  // O bucket é público: quem tem o nome exato lê o arquivo (é o mesmo que ter a URL). A proteção da criatura oculta é o
  // nome aleatório que ninguém lista nem adivinha; a URL só sai no sceneView depois de revelada (criaturas.db.test.ts).
  it("Mestre envia em <mesa>/criaturas/<uuid>; nome previsível, sufixo e jogador recusados; jogador não lista", async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const signedIn = async (name: string) => {
      const email = `teste-auto-${randomUUID().slice(0, 8)}@exemplo.test`;
      const password = `Ta1${randomUUID()}`; // só existe dentro do teste
      const { data } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: `${TAG} ${name}` } });
      const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
      expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
      return { id: data.user!.id, client };
    };
    const owner = await signedIn("Mestre img criatura");
    const member = await signedIn("Jogador img criatura");
    const mesa = await newTable(owner.id, `${TAG} img criatura`);
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: member.id });
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const put = async (who: typeof owner, name: string) =>
      (await who.client.storage.from("character-images").upload(name, png, { upsert: true, contentType: "image/png" })).error === null;
    const reserved = await reserveCreatureImage(mesa, owner.id);
    if (!reserved.ok) throw new Error(reserved.error);
    const file = reserved.path.split("/").pop()!;
    expect(await put(owner, reserved.path)).toBe(true);
    expect(await put(owner, `${mesa}/criaturas/${randomUUID()}`)).toBe(false); // nome sem reserva (0043)
    expect(await put(owner, `${mesa}/criaturas/thrullg`)).toBe(false); // nome previsível
    expect(await put(owner, `${reserved.path}x`)).toBe(false);
    expect(await put(member, reserved.path)).toBe(false); // jogador não envia, nem no caminho reservado
    expect((await reserveCreatureImage(mesa, member.id)).ok).toBe(false); // nem reserva
    const listed = await member.client.storage.from("character-images").list(`${mesa}/criaturas`);
    expect(listed.data ?? []).toEqual([]); // jogador não lista (nem a pasta da mesa)
    expect((await member.client.storage.from("character-images").list(mesa)).data ?? []).toEqual([]);
    expect((await admin.storage.from("character-images").list(`${mesa}/criaturas`)).data?.map((x) => x.name)).toEqual([file]); // o arquivo existe
    expect((await owner.client.storage.from("character-images").list(`${mesa}/criaturas`)).data?.map((x) => x.name)).toEqual([file]);
    // remover a imagem: o Mestre apaga o arquivo; o jogador não
    const second = await reserveCreatureImage(mesa, owner.id);
    if (!second.ok) throw new Error(second.error);
    const other = second.path;
    expect(await put(owner, other)).toBe(true);
    expect((await member.client.storage.from("character-images").remove([other])).data ?? []).toEqual([]);
    expect((await owner.client.storage.from("character-images").remove([other])).data).toHaveLength(1);
    expect((await admin.storage.from("character-images").list(`${mesa}/criaturas`)).data?.map((x) => x.name)).toEqual([file]);
    expect(await removeTableImages(owner.client, mesa)).toBe(true); // apagar a mesa leva junto (2E)
    expect((await admin.storage.from("character-images").list(`${mesa}/criaturas`)).data).toEqual([]);
  });
});

describe("Storage: reserva de imagem de criatura (teto por mesa, 0043)", () => {
  // A policy só aceita um nome reservado pelo servidor; a reserva tem teto por mesa. Sem ela, o Mestre enchia o
  // bucket chamando a API do Storage direto (a 0039 só conferia o formato do nome).
  it(`só o Mestre reserva; até ${LIMITS.creatureImagesPerTable} por mesa; liberar abre vaga`, async () => {
    const mesa = await newTable(master, `${TAG} reservas`);
    expect((await reserveCreatureImage(mesa, player)).ok).toBe(false);
    const paths: string[] = [];
    for (let i = 0; i < LIMITS.creatureImagesPerTable; i++) {
      const r = await reserveCreatureImage(mesa, master);
      if (!r.ok) throw new Error(r.error);
      expect(r.path).toMatch(new RegExp(`^${mesa}/criaturas/[0-9a-f-]{36}$`));
      paths.push(r.path);
    }
    const full = await reserveCreatureImage(mesa, master);
    expect(full.ok ? "" : full.error).toMatch(/Limite de \d+ imagens/);
    await releaseCreatureImagePath(mesa, paths[0]!);
    expect((await reserveCreatureImage(mesa, master)).ok).toBe(true);
  });

  it("pedidos juntos não passam do teto (o banco trava a mesa a cada reserva)", async () => {
    const mesa = await newTable(master, `${TAG} reservas juntas`);
    const results = await Promise.all(Array.from({ length: LIMITS.creatureImagesPerTable + 10 }, () => reserveCreatureImage(mesa, master)));
    expect(results.filter((r) => r.ok)).toHaveLength(LIMITS.creatureImagesPerTable);
    const [row] = await db.execute<{ n: number }>(sql`select count(*)::int as n from imagens_criaturas_reservas where mesa_id = ${mesa}`);
    expect(row?.n).toBe(LIMITS.creatureImagesPerTable);
  });

  it("a reserva só aceita caminho dentro da pasta criaturas da própria mesa (CHECK)", async () => {
    const mesa = await newTable(master, `${TAG} reserva fora`);
    await expect(db.insert(creatureImageReservations).values({ tableId: mesa, path: `${randomUUID()}/criaturas/${randomUUID()}` })).rejects.toThrow();
    await expect(db.insert(creatureImageReservations).values({ tableId: mesa, path: `${mesa}/${randomUUID()}/image` })).rejects.toThrow();
  });
});

describe("em combate, só o Mestre põe e tira token; o jogador move o seu e só gasta ações (A8)", () => {
  const pc = (id: string) => ({ kind: "personagem" as const, id });
  let boss = ""; // Mestre só deste bloco: o do arquivo já chegou ao limite de 10 mesas
  beforeAll(async () => {
    boss = await createTestUser(`${TAG} Mestre A8`);
  });
  async function battle(name: string) {
    const mesa = await newTable(boss, `${TAG} ${name}`);
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: player });
    const cena = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, mesa)))[0]!.id;
    const hero = await newCharacter(player, mesa);
    expect(await placeToken(cena, pc(hero), player, 1, 1)).toEqual({ ok: true });
    expect((await startCombat(cena, boss)).ok).toBe(true);
    return { mesa, cena, hero };
  }

  it("o jogador move o próprio token, mas não põe outro nem tira; o Mestre põe e tira", async () => {
    const { mesa, cena, hero } = await battle("A8 tokens");
    const spare = await newCharacter(player, mesa);
    expect(await placeToken(cena, pc(hero), player, 2, 1)).toEqual({ ok: true }); // mover o seu: livre até a fatia 2
    expect(await placeToken(cena, pc(spare), player, 3, 3)).toEqual({ ok: false, error: "Em combate, só o Mestre põe um token no mapa." });
    expect(await removeToken(cena, pc(hero), player)).toEqual({ ok: false, error: "Em combate, só o Mestre tira um token do mapa." });
    expect(await db.select().from(tokens).where(eq(tokens.sceneId, cena))).toHaveLength(1);
    expect(await placeToken(cena, pc(spare), boss, 3, 3)).toEqual({ ok: true });
    expect(await removeToken(cena, pc(spare), boss)).toEqual({ ok: true });
  });

  it("recusas dizem o motivo: fora do tabuleiro, criatura (só o Mestre) e personagem de outro", async () => {
    const mesa = await newTable(boss, `${TAG} A8 mensagens`);
    await db.insert(gameTableMembers).values({ tableId: mesa, userId: player });
    const cena = (await db.select({ id: scenes.id }).from(scenes).where(eq(scenes.tableId, mesa)))[0]!.id;
    const mine = await newCharacter(player, mesa);
    const others = await newCharacter(boss, mesa);
    expect(await placeToken(cena, pc(mine), player, 999, 0)).toEqual({ ok: false, error: "Essa casa fica fora do tabuleiro." });
    expect(await placeToken(cena, pc(others), player, 1, 1)).toEqual({ ok: false, error: "Só o dono do personagem ou o Mestre mexe neste token." });
    expect(await placeToken(cena, { kind: "criatura", id: randomUUID() }, player, 1, 1)).toEqual({ ok: false, error: "Só o Mestre mexe nas criaturas." });
    expect(await removeToken(cena, { kind: "criatura", id: randomUUID() }, player)).toEqual({ ok: false, error: "Só o Mestre mexe nas criaturas." });
  });

  it("o jogador gasta ações, mas só o Mestre devolve uma ação gasta; fora de combate, o jogador ajusta à vontade", async () => {
    const { mesa, hero } = await battle("A8 ações");
    expect((await updateCharacterState(hero, player, { actionsUsed: ["quick"] })).ok).toBe(true);
    expect(await updateCharacterState(hero, player, { actionsUsed: [] })).toEqual({ ok: false, errors: ["Em combate, só o Mestre devolve uma ação gasta."] });
    expect((await updateCharacterState(hero, player, { actionsUsed: ["quick", "quick"] })).ok).toBe(true);
    expect((await updateCharacterState(hero, boss, { actionsUsed: [] })).ok).toBe(true);
    const free = await newCharacter(player, mesa); // fora do combate (não está no mapa)
    expect((await updateCharacterState(free, player, { actionsUsed: ["quick"] })).ok).toBe(true);
    expect((await updateCharacterState(free, player, { actionsUsed: [] })).ok).toBe(true);
  });
});
