import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { creatureImageReservations, creatureImages, creatureInstances, gameTables } from "@/lib/db/schema";
import { getCatalog, getCreatures } from "@/lib/catalog/db";
import type { CreatureEntry, CreatureVitality } from "@/lib/catalog/schemas";
import { CHANGED_MEANWHILE } from "@/lib/db/guarded";
import { creatureDamage, creatureLabel, type CreatureState } from "@/lib/engine/creature";
import { LIMITS, limitMessage } from "./limits";
import { storagePath } from "./images";

// Criaturas do Bestiário na mesa (fatia 1b). Tudo só para o Mestre: o jogador não lista, não vê a ficha, não revela,
// não ajusta e não apaga. Nada daqui vai para o chat (revelaria uma criatura oculta).

type Result = { ok: true } | { ok: false; error: string };
// Mesma resposta para criatura apagada e para quem não é o Mestre (não diz se o id existe).
const MASTER_ONLY = { ok: false as const, error: "Essa criatura não existe mais, ou só o Mestre mexe nela." };
const OUT_OF_CATALOG = { ok: false as const, error: "Esta criatura não está mais no Bestiário." };

/** `vitality` do livro (null se a criatura saiu do Bestiário), para a lista mostrar quanto resta; `imageUrl` do tipo na mesa. */
export type CreatureListItem = {
  id: string;
  creatureId: string;
  label: string;
  hidden: boolean;
  state: CreatureState;
  vitality: CreatureVitality | null;
  imageUrl: string | null;
};

const isMasterOf = async (tableId: string, userId: string) =>
  (await db.select({ id: gameTables.id }).from(gameTables).where(and(eq(gameTables.id, tableId), eq(gameTables.ownerId, userId))).limit(1)).length > 0;

/** A instância, se o usuário é o Mestre da mesa dela; senão null (inexistente e alheia dão o mesmo). */
async function ownInstance(id: string, userId: string) {
  const [row] = await db
    .select({
      id: creatureInstances.id,
      tableId: creatureInstances.tableId,
      creatureId: creatureInstances.creatureId,
      number: creatureInstances.number,
      hidden: creatureInstances.hidden,
      state: creatureInstances.state,
    })
    .from(creatureInstances)
    .innerJoin(gameTables, eq(gameTables.id, creatureInstances.tableId))
    .where(and(eq(creatureInstances.id, id), eq(gameTables.ownerId, userId)))
    .limit(1);
  return row ?? null;
}

/** As imagens dos tipos de criatura desta mesa (slug → URL). */
async function imagesOf(tableId: string) {
  const rows = await db.select({ slug: creatureImages.creatureId, url: creatureImages.imageUrl }).from(creatureImages).where(eq(creatureImages.tableId, tableId));
  return new Map(rows.map((r) => [r.slug, r.url]));
}

const labelOf = (catalog: Map<string, CreatureEntry>, creatureId: string, n: number) =>
  creatureLabel(catalog.get(creatureId)?.name ?? `${creatureId} (fora do Bestiário)`, n);

/**
 * Coloca `qty` (1 a 10) instâncias da criatura na mesa, ocultas, numeradas depois da maior que já existe dessa criatura
 * ("Thrullg #3" depois de apagar o #1 continua #3: o número nunca repete o de outra). Teto por mesa no banco.
 */
export async function addCreatures(tableId: string, userId: string, slug: string, qty: number): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) return { ok: false, error: "Adicione de 1 a 10 de cada vez." };
  if (!(await isMasterOf(tableId, userId))) return MASTER_ONLY;
  if (!(await getCreatures()).has(slug)) return { ok: false, error: "Criatura fora do Bestiário." };
  try {
    const rows = await db.execute<{ id: string }>(sql`
      insert into ${creatureInstances} (mesa_id, criatura_id, numero)
      select ${tableId}, ${slug}, coalesce((select max(numero) from ${creatureInstances} where mesa_id = ${tableId} and criatura_id = ${slug}), 0) + g
      from generate_series(1, ${qty}::int) g
      returning id`);
    return { ok: true, ids: rows.map((r) => r.id) };
  } catch (error) {
    const limit = limitMessage(error);
    if (limit) return { ok: false, error: limit };
    if (codeOf(error) === "23505") return { ok: false, error: CHANGED_MEANWHILE }; // dois "Adicionar" juntos
    throw error;
  }
}

function codeOf(error: unknown) {
  for (let e = error as { code?: string; cause?: unknown } | null; e; e = e.cause as typeof e) if (e.code) return e.code;
  return null;
}

/** As criaturas da mesa, para o Mestre (null para qualquer outro). */
export async function listCreatures(tableId: string, userId: string): Promise<CreatureListItem[] | null> {
  if (!(await isMasterOf(tableId, userId))) return null;
  const [rows, catalog, images] = await Promise.all([
    db
      .select({ id: creatureInstances.id, creatureId: creatureInstances.creatureId, number: creatureInstances.number, hidden: creatureInstances.hidden, state: creatureInstances.state })
      .from(creatureInstances)
      .where(eq(creatureInstances.tableId, tableId))
      .orderBy(asc(creatureInstances.createdAt), asc(creatureInstances.number)),
    getCreatures(),
    imagesOf(tableId),
  ]);
  return rows.map((r) => ({
    id: r.id,
    creatureId: r.creatureId,
    label: labelOf(catalog, r.creatureId, r.number),
    hidden: r.hidden,
    state: r.state,
    vitality: catalog.get(r.creatureId)?.vitality ?? null,
    imageUrl: images.get(r.creatureId) ?? null,
  }));
}

/** Magias da criatura com nome e texto do catálogo de magias; custo, alcance e área como o bloco da criatura imprime. */
const spellsOf = (creature: CreatureEntry, spells: { slug: string; name: string; text: string }[]) =>
  creature.spells.map((s) => {
    const spell = spells.find((x) => x.slug === s.spell);
    return { ...s, name: spell?.name ?? s.spell, text: spell?.text ?? "" };
  });

/**
 * O Bestiário para o Mestre escolher o que pôr na mesa, com a ficha completa de cada criatura (a prévia não pede
 * nada ao servidor). null para qualquer outro.
 */
export async function bestiary(tableId: string, userId: string) {
  if (!(await isMasterOf(tableId, userId))) return null;
  const [creatures, catalog, images] = await Promise.all([getCreatures(), getCatalog(), imagesOf(tableId)]);
  return [...creatures.values()].map((creature) => ({ creature, spells: spellsOf(creature, catalog.spells), imageUrl: images.get(creature.slug) ?? null }));
}

export type BestiaryEntry = NonNullable<Awaited<ReturnType<typeof bestiary>>>[number];

/** Ficha completa (catálogo + estado da instância), só para o Mestre. */
export async function creatureSheet(id: string, userId: string) {
  const row = await ownInstance(id, userId);
  if (!row) return null;
  const [creatures, catalog, images] = await Promise.all([getCreatures(), getCatalog(), imagesOf(row.tableId)]);
  const creature = creatures.get(row.creatureId);
  if (!creature) return null;
  return {
    id: row.id,
    tableId: row.tableId,
    label: creatureLabel(creature.name, row.number),
    hidden: row.hidden,
    state: row.state,
    creature,
    spells: spellsOf(creature, catalog.spells),
    imageUrl: images.get(creature.slug) ?? null,
  };
}

/** Ficha da janela separada (/mesas/<mesa>/criaturas/<id>): só o Mestre, e só se a criatura é da mesa do endereço. */
export async function creatureWindowSheet(tableId: string, id: string, userId: string) {
  const sheet = await creatureSheet(id, userId);
  return sheet?.tableId === tableId ? sheet : null;
}

export type CreatureSheet = NonNullable<Awaited<ReturnType<typeof creatureSheet>>>;

/**
 * Reserva o caminho de um arquivo novo de imagem de criatura (nome aleatório, na pasta da mesa), antes do envio ao
 * Storage: a policy só aceita nome reservado (0043). Só o Mestre. O teto por mesa é do banco (trigger
 * teto_de_quantidade, que trava a mesa: pedidos juntos não passam dele).
 */
export async function reserveCreatureImage(tableId: string, userId: string): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const path = storagePath.creature(tableId.toLowerCase(), randomUUID()); // o CHECK compara com mesa_id::text (minúsculo)
  try {
    const [row] = await db.execute<{ path: string }>(sql`
      insert into ${creatureImageReservations} (caminho, mesa_id)
      select ${path}, ${tableId} where exists (select 1 from ${gameTables} where id = ${tableId} and dono_id = ${userId})
      returning caminho as path`);
    return row ? { ok: true, path: row.path } : MASTER_ONLY;
  } catch (error) {
    const limit = limitMessage(error);
    if (limit) return { ok: false, error: `${limit} Tire a imagem de algum tipo antes.` };
    throw error;
  }
}

/** Libera a reserva de um caminho cujo arquivo foi apagado (ou nunca chegou): abre vaga no teto da mesa. */
export async function releaseCreatureImagePath(tableId: string, path: string) {
  await db.delete(creatureImageReservations).where(and(eq(creatureImageReservations.tableId, tableId), eq(creatureImageReservations.path, path)));
}

/**
 * Imagem do tipo de criatura na mesa (o arquivo já foi enviado ao Storage como o Mestre). Só o Mestre, só criatura do
 * Bestiário. Devolve o caminho do arquivo anterior (para apagar), no mesmo comando que grava o novo.
 */
export async function setCreatureImage(
  tableId: string,
  userId: string,
  slug: string,
  imageUrl: string,
  path: string,
): Promise<{ ok: true; oldPath: string | null } | { ok: false; error: string }> {
  if (!(await isMasterOf(tableId, userId))) return MASTER_ONLY;
  if (!(await getCreatures()).has(slug)) return { ok: false, error: "Criatura fora do Bestiário." };
  const [row] = await db.execute<{ old: string | null }>(sql`
    with old as (select caminho from ${creatureImages} where mesa_id = ${tableId} and criatura_id = ${slug})
    insert into ${creatureImages} (mesa_id, criatura_id, caminho, imagem_url) values (${tableId}, ${slug}, ${path}, ${imageUrl})
    on conflict (mesa_id, criatura_id) do update set caminho = excluded.caminho, imagem_url = excluded.imagem_url, atualizado_em = now()
    returning (select caminho from old) as old`);
  return { ok: true, oldPath: row?.old ?? null };
}

/**
 * Tira a imagem do tipo de criatura da mesa (os tokens voltam ao disco com a inicial). Só o Mestre. Devolve o caminho
 * do arquivo para apagar (null se não havia imagem: não é erro). No mesmo comando sobe a versão das cenas com token
 * REVELADO desse tipo (como a trigger da 0039 faz ao gravar; aqui sem migration: só o servidor apaga a linha).
 */
export async function removeCreatureImage(tableId: string, userId: string, slug: string): Promise<{ ok: true; oldPath: string | null } | { ok: false; error: string }> {
  if (!(await isMasterOf(tableId, userId))) return MASTER_ONLY;
  const [row] = await db.execute<{ old: string | null }>(sql`
    with gone as (delete from ${creatureImages} where mesa_id = ${tableId} and criatura_id = ${slug} returning caminho),
    bump as (
      update cenas set versao = versao + 1 where exists (select 1 from gone) and id in (
        select t.cena_id from tokens t join ${creatureInstances} i on i.id = t.instancia_id
        where i.mesa_id = ${tableId} and i.criatura_id = ${slug} and not i.oculta))
    select (select caminho from gone) as old`);
  return { ok: true, oldPath: row?.old ?? null };
}

/** Revelar (todos da mesa passam a ver o token) ou ocultar de novo. */
export async function setCreatureHidden(id: string, userId: string, hidden: boolean): Promise<Result> {
  if (!(await ownInstance(id, userId))) return MASTER_ONLY;
  await db.update(creatureInstances).set({ hidden }).where(eq(creatureInstances.id, id));
  return { ok: true };
}

/**
 * Dano marcado pelo Mestre (valor absoluto: vale o último), limitado pela vitalidade do livro. Grava só a parte de
 * dano no mesmo comando (`estado` - dano || novo): as ações do turno não são tocadas.
 */
export async function setCreatureDamage(id: string, userId: string, input: { damage?: number; marks?: number[] }): Promise<Result> {
  const row = await ownInstance(id, userId);
  if (!row) return MASTER_ONLY;
  const creature = (await getCreatures()).get(row.creatureId);
  if (!creature) return OUT_OF_CATALOG;
  const { state } = creatureDamage(creature.vitality, input);
  await db
    .update(creatureInstances)
    .set({ state: sql`(${creatureInstances.state} - 'damage' - 'marks') || ${JSON.stringify(state)}::jsonb` })
    .where(eq(creatureInstances.id, id));
  return { ok: true };
}

export type BulkAction = "apagar" | "revelar" | "ocultar";

/**
 * Apagar, revelar ou ocultar várias criaturas da mesa (seleção na aba Mestre), num comando SQL só. Só o Mestre; de 1 até
 * o teto da mesa; id repetido conta uma vez. Se algum id não for desta mesa, nada muda (o pedido inteiro é recusado).
 * O mapa recebe UM aviso: apagar tira os tokens num passo só antes das instâncias (a cascata, por instância, já não
 * acha token); revelar/ocultar avisam pela trigger por comando (0040).
 */
export async function bulkCreatures(tableId: string, userId: string, ids: string[], action: BulkAction): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  if (ids.length === 0 || ids.length > LIMITS.creaturesPerTable) return { ok: false, error: "Selecione as criaturas." };
  if (!(await isMasterOf(tableId, userId))) return MASTER_ONLY;
  const unique = [...new Set(ids)];
  const list = sql.join(unique.map((id) => sql`${id}::uuid`), sql`, `);
  const change =
    action === "apagar"
      ? sql`tk as (delete from tokens where instancia_id in (select id from alvo) and (select ok from conf)),
             feito as (delete from ${creatureInstances} where id in (select id from alvo) and (select ok from conf) returning id)`
      : sql`feito as (update ${creatureInstances} set oculta = ${action === "ocultar"} where id in (select id from alvo) and (select ok from conf) returning id)`;
  const [row] = await db.execute<{ ok: boolean; n: number }>(sql`
    with alvo as (select id from ${creatureInstances} where mesa_id = ${tableId} and id in (${list})),
    conf as (select count(*) = ${unique.length} as ok from alvo),
    ${change}
    select (select ok from conf) as ok, (select count(*)::int from feito) as n`);
  return row?.ok ? { ok: true, count: row.n } : { ok: false, error: "Alguma criatura não é desta mesa." };
}

/** Tira a criatura da mesa (e do mapa, pela cascata). */
export async function removeCreature(id: string, userId: string): Promise<Result> {
  if (!(await ownInstance(id, userId))) return MASTER_ONLY;
  await db.delete(creatureInstances).where(eq(creatureInstances.id, id));
  return { ok: true };
}
