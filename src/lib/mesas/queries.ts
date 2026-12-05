import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { combats, gameTableMembers, gameTables, profiles, scenes, tokens } from "@/lib/db/schema";
import { boardCells, relocate, type BoardImage } from "./map";
import { generateInviteCode } from "./invite-code";
import { roleOf, type MesaRole } from "./roles";

export type MesaMember = { userId: string; displayName: string; joinedAt: Date; role: MesaRole };

// O backend acessa o banco com a conexão privilegiada (ignora RLS), então
// toda checagem de "quem pode o quê" acontece aqui, nunca só na interface.

function isUniqueViolation(error: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | null)?.code;
  return code(error) === "23505" || code((error as { cause?: unknown } | null)?.cause) === "23505";
}

export async function listMyTables(userId: string) {
  const rows = await db
    .select({
      id: gameTables.id,
      name: gameTables.name,
      description: gameTables.description,
      ownerId: gameTables.ownerId,
      inviteCode: gameTables.inviteCode,
    })
    .from(gameTableMembers)
    .innerJoin(gameTables, eq(gameTableMembers.tableId, gameTables.id))
    .where(eq(gameTableMembers.userId, userId))
    .orderBy(desc(gameTables.createdAt));

  return rows.map((row) => ({ ...row, role: roleOf(row.ownerId, userId) }));
}

/** Só o Mestre (criador) edita. Retorna null se a mesa não existe ou o usuário não é o Mestre. */
export async function updateTable(
  tableId: string,
  userId: string,
  input: { name: string; description: string | null },
) {
  const [table] = await db
    .update(gameTables)
    .set(input)
    .where(and(eq(gameTables.id, tableId), eq(gameTables.ownerId, userId)))
    .returning();
  return table ?? null;
}

/** Retorna null quando a mesa não existe OU o usuário não participa — quem não é membro não descobre que ela existe. */
export async function getTableForMember(tableId: string, userId: string) {
  // As duas em paralelo (cada ida ao banco custa ~170 ms); a lista de membros só sai se ele participa.
  const [[row], members] = await Promise.all([
    db
      .select({ table: gameTables })
      .from(gameTables)
      .innerJoin(gameTableMembers, and(eq(gameTableMembers.tableId, gameTables.id), eq(gameTableMembers.userId, userId)))
      .where(eq(gameTables.id, tableId))
      .limit(1),
    db
      .select({ userId: gameTableMembers.userId, displayName: profiles.displayName, joinedAt: gameTableMembers.joinedAt })
      .from(gameTableMembers)
      .innerJoin(profiles, eq(gameTableMembers.userId, profiles.id))
      .where(eq(gameTableMembers.tableId, tableId))
      .orderBy(asc(gameTableMembers.joinedAt)),
  ]);
  if (!row) return null;

  return {
    table: row.table,
    role: roleOf(row.table.ownerId, userId),
    members: members.map((m) => ({ ...m, role: roleOf(row.table.ownerId, m.userId) })),
  };
}

export async function createTable(
  userId: string,
  input: { name: string; description: string | null },
) {
  // Colisão de código é improvável (~10^12 combinações), mas a coluna é
  // UNIQUE: em vez de checar antes (corrida), tenta e repete se colidir.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      // Um comando só (mesa + Mestre como membro + cena): atômico sem transação e uma ida ao banco.
      // Transação não dá: o cliente roda sem pipelining (src/lib/db/index.ts), que o sql.begin exige.
      const rows = await db.execute<{ id: string }>(sql`
        with mesa as (
          insert into ${gameTables} (nome, descricao, dono_id, codigo_convite)
          values (${input.name}, ${input.description}, ${userId}, ${generateInviteCode()})
          returning id
        ),
        membro as (insert into ${gameTableMembers} (mesa_id, usuario_id) select id, ${userId} from mesa),
        cena as (insert into ${scenes} (mesa_id) select id from mesa)
        select id from mesa`);
      const table = rows[0];
      if (!table) throw new Error("Falha ao criar a mesa.");
      return table;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new Error("Não foi possível gerar um código de convite único.");
}

/** Idempotente: quem já participa continua participando. Retorna null se o código não existe. */
export async function joinTableByCode(userId: string, inviteCode: string) {
  const [table] = await db
    .select({ id: gameTables.id })
    .from(gameTables)
    .where(eq(gameTables.inviteCode, inviteCode))
    .limit(1);
  if (!table) return null;

  await db
    .insert(gameTableMembers)
    .values({ tableId: table.id, userId })
    .onConflictDoNothing();
  return table.id;
}

export type LeaveResult = "left" | "not_member" | "is_master";

/** O Mestre não sai da própria mesa: só pode excluí-la. */
export async function leaveTable(tableId: string, userId: string): Promise<LeaveResult> {
  const [table] = await db
    .select({ ownerId: gameTables.ownerId })
    .from(gameTables)
    .where(eq(gameTables.id, tableId))
    .limit(1);
  if (!table) return "not_member";
  if (table.ownerId === userId) return "is_master";

  const removed = await db
    .delete(gameTableMembers)
    .where(and(eq(gameTableMembers.tableId, tableId), eq(gameTableMembers.userId, userId)))
    .returning({ userId: gameTableMembers.userId });
  return removed.length > 0 ? "left" : "not_member";
}

/** Só o Mestre (criador) exclui. Retorna false se a mesa não existe ou o usuário não é o Mestre. */
export async function deleteTable(tableId: string, userId: string): Promise<boolean> {
  const deleted = await db
    .delete(gameTables)
    .where(and(eq(gameTables.id, tableId), eq(gameTables.ownerId, userId)))
    .returning({ id: gameTables.id });
  return deleted.length > 0;
}

/** Retorna null quando a mesa não existe OU o usuário não participa dela. */
export async function getSceneForMember(tableId: string, userId: string) {
  const [row] = await db
    // Colunas listadas (nunca a linha inteira): a coluna antiga `combate` pode sair do banco sem quebrar isto.
    .select({
      scene: { id: scenes.id, gridSize: scenes.gridSize, backgroundUrl: scenes.backgroundUrl, combat: combats.state },
      ownerId: gameTables.ownerId,
    })
    .from(scenes)
    .innerJoin(gameTables, eq(scenes.tableId, gameTables.id))
    .leftJoin(combats, eq(combats.sceneId, scenes.id))
    .innerJoin(
      gameTableMembers,
      and(eq(gameTableMembers.tableId, gameTables.id), eq(gameTableMembers.userId, userId)),
    )
    .where(eq(scenes.tableId, tableId))
    .limit(1);
  if (!row) return null;
  return { scene: row.scene, role: roleOf(row.ownerId, userId) };
}

/** Mesa da cena, se o usuário é o Mestre dela (null senão). O caminho do fundo no Storage sai daqui, não do navegador. */
export async function masterSceneTable(sceneId: string, userId: string) {
  const [row] = await db
    .select({ tableId: scenes.tableId, ownerId: gameTables.ownerId })
    .from(scenes)
    .innerJoin(gameTables, eq(scenes.tableId, gameTables.id))
    .where(eq(scenes.id, sceneId))
    .limit(1);
  return row?.ownerId === userId ? row.tableId : null;
}

/** Tabuleiro da cena (grid e tamanho da imagem de fundo): define as casas válidas dos tokens. */
export async function sceneBoard(sceneId: string) {
  const [row] = await db
    .select({ tableId: scenes.tableId, ownerId: gameTables.ownerId, gridSize: scenes.gridSize, url: scenes.backgroundUrl, width: scenes.backgroundWidth, height: scenes.backgroundHeight })
    .from(scenes)
    .innerJoin(gameTables, eq(scenes.tableId, gameTables.id))
    .where(eq(scenes.id, sceneId))
    .limit(1);
  if (!row) return null;
  // Fundo sem tamanho guardado (antigo): a área padrão, mais folgada, até o tamanho ser preenchido.
  const image: BoardImage = row.url && row.width && row.height ? { width: row.width, height: row.height } : null;
  return { ...row, image, cells: boardCells(image, row.gridSize) };
}

type BoardChange = { gridSize: number } | { background: { url: string; width: number; height: number } | null };

/**
 * Muda o grid ou o fundo (só o Mestre) e recoloca os tokens no novo tabuleiro: cada um fica sob o mesmo ponto do
 * mapa, ou vai para a casa válida mais próxima. Cena e tokens num comando SQL só (sem transação: o driver roda sem
 * pipelining): grava só se o grid e o fundo ainda forem os lidos, e cada token só se ainda estiver na casa lida.
 */
async function changeBoard(sceneId: string, userId: string, change: BoardChange) {
  const board = await sceneBoard(sceneId);
  if (!board || board.ownerId !== userId) return false;
  const set =
    "gridSize" in change
      ? { gridSize: change.gridSize }
      : { backgroundUrl: change.background?.url ?? null, backgroundWidth: change.background?.width ?? null, backgroundHeight: change.background?.height ?? null };
  const gridSize = set.gridSize ?? board.gridSize;
  const image = "background" in change ? change.background : board.image;
  const cells = boardCells(image, gridSize);
  const list = await db.select({ id: tokens.id, x: tokens.x, y: tokens.y }).from(tokens).where(eq(tokens.sceneId, sceneId));
  const moves = list.map((t) => ({ ...t, to: relocate(t, board.gridSize, gridSize, cells) })).filter((t) => t.to.x !== t.x || t.to.y !== t.y);

  const col = (c: { name: string }) => sql.identifier(c.name);
  const assignments = sql.join(
    Object.entries(set).map(([key, value]) => sql`${col(scenes[key as keyof typeof set])} = ${value}`),
    sql`, `,
  );
  const sceneUpdate = sql`update ${scenes} set ${assignments}
    where ${scenes.id} = ${sceneId} and ${scenes.gridSize} = ${board.gridSize} and ${scenes.backgroundUrl} is not distinct from ${board.url}
    returning 1`;
  if (moves.length === 0) return (await db.execute(sceneUpdate)).length > 0;
  const values = sql.join(moves.map((m) => sql`(${m.id}::uuid, ${m.x}::int, ${m.y}::int, ${m.to.x}::int, ${m.to.y}::int)`), sql`, `);
  const [row] = await db.execute<{ scene: number }>(sql`
    with scene as (${sceneUpdate}), moved as (
      update ${tokens} set x = v.nx, y = v.ny from (values ${values}) as v(id, ox, oy, nx, ny)
      where ${tokens.id} = v.id and ${tokens.x} = v.ox and ${tokens.y} = v.oy and exists (select 1 from scene)
      returning 1
    )
    select (select count(*) from scene)::int as scene`);
  return !!row?.scene;
}

/** Só o Mestre da mesa muda o tamanho da célula do grid (os tokens são recolocados). */
export function updateSceneGridSize(sceneId: string, userId: string, gridSize: number) {
  return changeBoard(sceneId, userId, { gridSize });
}

/** Só o Mestre da mesa troca a imagem de fundo, com o tamanho lido do arquivo (ou remove, passando null). */
export function updateSceneBackground(sceneId: string, userId: string, background: { url: string; width: number; height: number } | null) {
  return changeBoard(sceneId, userId, { background });
}

/** O Mestre tira um jogador da mesa (nunca a si mesmo). Os personagens dele ficam; o Mestre continua mexendo neles. */
export async function kickMember(tableId: string, masterId: string, userId: string): Promise<boolean> {
  if (userId === masterId) return false;
  const removed = await db
    .delete(gameTableMembers)
    .where(
      and(
        eq(gameTableMembers.tableId, tableId),
        eq(gameTableMembers.userId, userId),
        sql`exists (select 1 from ${gameTables} where ${gameTables.id} = ${tableId} and ${gameTables.ownerId} = ${masterId})`,
      ),
    )
    .returning({ userId: gameTableMembers.userId });
  return removed.length > 0;
}

/** Código de convite novo (o antigo para de valer). Só o Mestre. Null se não é o Mestre. */
export async function regenerateInviteCode(tableId: string, masterId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const [row] = await db
        .update(gameTables)
        .set({ inviteCode: generateInviteCode() })
        .where(and(eq(gameTables.id, tableId), eq(gameTables.ownerId, masterId)))
        .returning({ code: gameTables.inviteCode });
      return row?.code ?? null;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new Error("Não foi possível gerar um código de convite único.");
}
