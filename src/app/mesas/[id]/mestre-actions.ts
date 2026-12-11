"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { mesaIdSchema } from "@/lib/mesas/schemas";
import { IMAGE_KINDS } from "@/lib/mesas/images";
import { LIMITS } from "@/lib/mesas/limits";
import { readImage, storagePath, uploadImage } from "@/lib/mesas/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { giveXp, listXp, type XpCharacter } from "@/lib/mesas/xp";
import {
  addCreatures,
  bestiary,
  creatureSheet,
  listCreatures,
  removeCreature,
  removeCreatureImage,
  bulkCreatures,
  type BulkAction,
  setCreatureDamage,
  setCreatureHidden,
  setCreatureImage,
  releaseCreatureImagePath,
  reserveCreatureImage,
  type CreatureListItem,
  type CreatureSheet,
} from "@/lib/mesas/creatures";

export async function listXpAction(tableId: string): Promise<XpCharacter[] | null> {
  const user = await requireUser();
  const parsed = mesaIdSchema.safeParse(tableId);
  return parsed.success ? listXp(parsed.data, user.id) : null;
}

const awardsSchema = z
  .array(z.object({ characterId: z.uuid(), amount: z.number().int().min(1).max(50) }))
  .min(1, "Escolha ao menos um personagem.");

export async function giveXpAction(tableId: string, awards: unknown): Promise<{ ok: boolean; message?: string }> {
  const user = await requireUser();
  const table = mesaIdSchema.safeParse(tableId);
  const parsed = awardsSchema.safeParse(awards);
  if (!table.success || !parsed.success) return { ok: false, message: parsed.error?.issues[0]?.message ?? "Pedido inválido." };
  return (await giveXp(table.data, user.id, parsed.data)) ? { ok: true } : { ok: false, message: "Só o Mestre dá XP." };
}


// ---------- criaturas (Bestiário): tudo só do Mestre; o servidor confere de novo em src/lib/mesas/creatures.ts ----------

const instanceIdSchema = z.uuid();
const creatureSlugSchema = z.string().regex(/^[a-z0-9-]{1,80}$/);
const invalid = { ok: false as const, error: "Pedido inválido." };

export async function bestiaryAction(tableId: string) {
  const user = await requireUser();
  const parsed = mesaIdSchema.safeParse(tableId);
  return parsed.success ? bestiary(parsed.data, user.id) : null;
}

export async function listCreaturesAction(tableId: string): Promise<CreatureListItem[] | null> {
  const user = await requireUser();
  const parsed = mesaIdSchema.safeParse(tableId);
  return parsed.success ? listCreatures(parsed.data, user.id) : null;
}

export async function addCreaturesAction(tableId: string, slug: string, qty: number) {
  const user = await requireUser();
  const p = z.object({ tableId: mesaIdSchema, slug: creatureSlugSchema, qty: z.number().int().min(1).max(10) }).safeParse({ tableId, slug, qty });
  if (!p.success) return invalid;
  const r = await addCreatures(p.data.tableId, user.id, p.data.slug, p.data.qty);
  return r.ok ? { ok: true as const } : r;
}

export async function creatureSheetAction(instanceId: string): Promise<CreatureSheet | null> {
  const user = await requireUser();
  const parsed = instanceIdSchema.safeParse(instanceId);
  return parsed.success ? creatureSheet(parsed.data, user.id) : null;
}

export async function setCreatureHiddenAction(instanceId: string, hidden: boolean) {
  const user = await requireUser();
  const p = z.object({ id: instanceIdSchema, hidden: z.boolean() }).safeParse({ id: instanceId, hidden });
  return p.success ? setCreatureHidden(p.data.id, user.id, p.data.hidden) : invalid;
}

/** Dano marcado pelo Mestre: `damage` (vitalidade simples) ou `marks` (espiral); valor absoluto. */
export async function setCreatureDamageAction(instanceId: string, input: { damage?: number; marks?: number[] }) {
  const user = await requireUser();
  const p = z
    .object({
      id: instanceIdSchema,
      input: z.object({ damage: z.number().int().min(0).max(100).optional(), marks: z.array(z.number().int().min(0).max(10)).length(6).optional() }),
    })
    .safeParse({ id: instanceId, input });
  return p.success ? setCreatureDamage(p.data.id, user.id, p.data.input) : invalid;
}

export async function removeCreatureAction(instanceId: string) {
  const user = await requireUser();
  const parsed = instanceIdSchema.safeParse(instanceId);
  return parsed.success ? removeCreature(parsed.data, user.id) : invalid;
}

/**
 * Imagem do tipo de criatura na mesa, enviada pelo Mestre na ficha. O arquivo vai como o próprio usuário (a policy do
 * Storage só deixa o Mestre da mesa escrever em <mesa>/criaturas/<uuid>), com nome novo a cada envio; depois grava a
 * linha e apaga o arquivo anterior. Se a linha não for gravada, o arquivo novo é apagado (não fica órfão).
 */
export async function uploadCreatureImageAction(tableId: string, slug: string, formData: FormData): Promise<{ ok: true; imageUrl: string } | { ok: false; error: string }> {
  const user = await requireUser();
  const p = z.object({ tableId: mesaIdSchema, slug: creatureSlugSchema }).safeParse({ tableId, slug });
  if (!p.success) return invalid;
  const image = await readImage(formData.get("file"), "character");
  if (!image.ok) return { ok: false, error: image.message };
  const reserved = await reserveCreatureImage(p.data.tableId, user.id); // a policy do Storage só aceita nome reservado
  if (!reserved.ok) return reserved;
  const { path } = reserved;
  const supabase = await createSupabaseServerClient();
  const bucket = supabase.storage.from(IMAGE_KINDS.character.bucket);
  // Apaga o arquivo e, só se apagou de fato, libera a reserva (arquivo que ficou continua contando no teto da mesa).
  const discard = async (file: string) => {
    if ((await bucket.remove([file])).data?.length) await releaseCreatureImagePath(p.data.tableId, file);
  };
  const imageUrl = await uploadImage(supabase, "character", path, image);
  if (!imageUrl) {
    await releaseCreatureImagePath(p.data.tableId, path); // o Storage recusou: o arquivo não chegou a existir
    return { ok: false, error: "Não foi possível enviar a imagem." };
  }
  const saved = await setCreatureImage(p.data.tableId, user.id, p.data.slug, imageUrl, path);
  if (!saved.ok) {
    await discard(path);
    return saved;
  }
  if (saved.oldPath) await discard(saved.oldPath); // falhando, sobra na pasta da mesa e sai ao apagar a mesa
  return { ok: true, imageUrl };
}

/** Tira a imagem do tipo de criatura da mesa: apaga a linha (só o Mestre) e depois o arquivo, como o próprio Mestre. */
export async function removeCreatureImageAction(tableId: string, slug: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const p = z.object({ tableId: mesaIdSchema, slug: creatureSlugSchema }).safeParse({ tableId, slug });
  if (!p.success) return invalid;
  const r = await removeCreatureImage(p.data.tableId, user.id, p.data.slug);
  if (!r.ok) return r;
  // falhando, o arquivo sobra na pasta da mesa (nome que ninguém conhece) e sai ao apagar a mesa
  if (r.oldPath && (await (await createSupabaseServerClient()).storage.from(IMAGE_KINDS.character.bucket).remove([r.oldPath])).data?.length) {
    await releaseCreatureImagePath(p.data.tableId, r.oldPath);
  }
  return { ok: true };
}

/** Apagar, revelar ou ocultar as criaturas selecionadas, num pedido só (o servidor confere tudo de novo). */
export async function bulkCreaturesAction(tableId: string, ids: string[], action: BulkAction) {
  const user = await requireUser();
  const p = z
    .object({ tableId: mesaIdSchema, ids: z.array(instanceIdSchema).min(1).max(LIMITS.creaturesPerTable), action: z.enum(["apagar", "revelar", "ocultar"]) })
    .safeParse({ tableId, ids, action });
  return p.success ? bulkCreatures(p.data.tableId, user.id, p.data.ids, p.data.action) : invalid;
}
