import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "./index";

/**
 * Gravação condicional ("compare-and-set"): só grava se cada coluna ainda tiver o valor que foi LIDO antes.
 * Duas chamadas ao mesmo tempo leem o mesmo valor; a primeira grava, a segunda encontra o valor já mudado e
 * não grava nada (devolve false). Sem transação: o driver roda sem pipelining (src/lib/db/index.ts), então a
 * comparação e a escrita acontecem juntas no mesmo UPDATE.
 *
 * jsonb é comparado como jsonb (a ordem das chaves não importa); `null` casa com NULL (IS NOT DISTINCT FROM).
 */
export async function updateIfUnchanged(
  table: PgTable,
  id: { column: PgColumn; value: string },
  seen: [column: PgColumn, value: unknown][],
  set: Record<string, unknown>,
): Promise<boolean> {
  const checks: SQL[] = seen.map(([column, value]) =>
    column.getSQLType() === "jsonb"
      ? sql`${column} IS NOT DISTINCT FROM ${value === null || value === undefined ? null : JSON.stringify(value)}::jsonb`
      : sql`${column} IS NOT DISTINCT FROM ${value ?? null}`,
  );
  const updated = await db
    .update(table)
    .set(set)
    .where(and(eq(id.column, id.value), ...checks))
    .returning({ id: id.column });
  return updated.length > 0;
}

/** Mensagem padrão quando a gravação perdeu a corrida (outra mudança chegou antes). */
export const CHANGED_MEANWHILE = "Mudou ao mesmo tempo (outra ação chegou antes). Tente de novo.";
