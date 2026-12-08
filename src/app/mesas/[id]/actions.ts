"use server";

import { notFound } from "next/navigation";
import { z } from "zod";
import { placeCreatureToken, placeToken, removeCreatureToken, removeToken, sceneView } from "@/lib/mesas/tokens";
import { detected, endCombat, endTurn, setInitiativeTotal, startCombat } from "@/lib/mesas/combat";
import type { AmbushSide, SeenTurn } from "@/lib/engine/combat";
import { requireUser } from "@/lib/auth/session";
import { IMAGE_KINDS, imageSize } from "@/lib/mesas/images";
import { readImage, storagePath, uploadImage } from "@/lib/mesas/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { clearAllChat, clearMyChat, sendChatMessage } from "@/lib/mesas/chat";
import { kickMember, masterSceneTable, regenerateInviteCode, updateSceneBackground, updateSceneGridSize } from "@/lib/mesas/queries";
import {
  chatMessageSchema,
  gridSizeSchema,
  mesaIdSchema,
} from "@/lib/mesas/schemas";

// Chamadas diretamente pelo Canvas (cliente), não por <form>: a permissão
// (só o Mestre) é sempre checada de novo no backend antes de qualquer
// escrita, nunca só pela interface (CLAUDE.md §17).

export async function updateGridSizeAction(sceneId: string, gridSize: number) {
  const user = await requireUser();
  const parsedScene = mesaIdSchema.safeParse(sceneId);
  const parsedSize = gridSizeSchema.safeParse(gridSize);
  if (!parsedScene.success || !parsedSize.success) return { ok: false as const };

  const ok = await updateSceneGridSize(parsedScene.data, user.id, parsedSize.data);
  return { ok };
}

export async function sendChatMessageAction(tableId: string, content: string) {
  const user = await requireUser();
  const parsedTable = mesaIdSchema.safeParse(tableId);
  const parsedContent = chatMessageSchema.safeParse(content);
  if (!parsedTable.success || !parsedContent.success) return { ok: false as const };

  const message = await sendChatMessage(parsedTable.data, user.id, parsedContent.data);
  return message ? { ok: true as const, message } : { ok: false as const };
}

export async function clearMyChatAction(tableId: string) {
  const user = await requireUser();
  const parsedTable = mesaIdSchema.safeParse(tableId);
  if (!parsedTable.success) return { ok: false as const };

  const clearedAt = await clearMyChat(parsedTable.data, user.id);
  return clearedAt ? { ok: true as const, clearedAt } : { ok: false as const };
}

export async function clearAllChatAction(tableId: string) {
  const user = await requireUser();
  const parsedTable = mesaIdSchema.safeParse(tableId);
  if (!parsedTable.success) return { ok: false as const };

  return { ok: await clearAllChat(parsedTable.data, user.id) };
}

/**
 * Envia como o próprio usuário (não com uma chave privilegiada): quem pode
 * escrever no bucket é decidido pelas policies de storage.objects (só o
 * Mestre da mesa, ver migration 0004), não por este código.
 */
export async function uploadSceneBackgroundAction(
  sceneId: string,
  formData: FormData,
): Promise<{ ok: boolean; url?: string; message?: string }> {
  const user = await requireUser();
  const parsedScene = mesaIdSchema.safeParse(sceneId);
  if (!parsedScene.success) return { ok: false, message: "Arquivo inválido." };
  // A mesa vem da própria cena (e só se o usuário é o Mestre), nunca do navegador.
  const tableId = await masterSceneTable(parsedScene.data, user.id);
  if (!tableId) return { ok: false, message: "Só o Mestre troca o fundo." };
  const image = await readImage(formData.get("file"), "background");
  if (!image.ok) return { ok: false, message: image.message };
  // Cabeçalho ilegível: recusa antes de enviar (o caminho é fixo; enviar sobrescreveria o fundo atual).
  if (!imageSize(image.bytes)) return { ok: false, message: "Não foi possível ler o tamanho da imagem." };

  // Caminho fixo por mesa: cada envio sobrescreve o anterior, nunca acumula ("um ou nenhum" fundo por cena).
  const supabase = await createSupabaseServerClient();
  const url = await uploadImage(supabase, "background", storagePath.background(tableId), image);
  if (!url) return { ok: false, message: "Não foi possível enviar a imagem." };

  // O tamanho do tabuleiro sai do arquivo que ficou no Storage (baixado como o próprio Mestre, pela policy de
  // leitura dele), nunca de largura/altura mandadas pelo navegador.
  const { data: stored } = await supabase.storage.from(IMAGE_KINDS.background.bucket).download(storagePath.background(tableId));
  const size = stored && imageSize(new Uint8Array(await stored.arrayBuffer()));
  if (!size) return { ok: false, message: "Não foi possível ler o tamanho da imagem." };

  const ok = await updateSceneBackground(parsedScene.data, user.id, { url, ...size });
  return ok ? { ok: true, url } : { ok: false, message: "Não foi possível salvar." };
}

/** Remove o fundo: apaga o arquivo do Storage (policy: só o Mestre) e volta o mapa ao grid normal. */
export async function removeSceneBackgroundAction(sceneId: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const parsedScene = mesaIdSchema.safeParse(sceneId);
  if (!parsedScene.success) return { ok: false };
  const tableId = await masterSceneTable(parsedScene.data, user.id);
  if (!tableId || !(await updateSceneBackground(parsedScene.data, user.id, null))) return { ok: false };
  const supabase = await createSupabaseServerClient();
  await supabase.storage.from(IMAGE_KINDS.background.bucket).remove([storagePath.background(tableId)]);
  return { ok: true };
}

const cellSchema = z.number().int().min(0).max(200);

/** O mapa como o usuário o vê (grid, fundo, tokens, combate e versão); null se não é da mesa. */
export async function sceneViewAction(sceneId: string) {
  const user = await requireUser();
  const parsed = mesaIdSchema.safeParse(sceneId);
  return parsed.success ? sceneView(parsed.data, user.id) : null;
}

/** Coloca/move o personagem numa casa do mapa (dono ou Mestre). */
export async function placeTokenAction(sceneId: string, characterId: string, x: number, y: number) {
  const user = await requireUser();
  const ids = z.object({ sceneId: z.uuid(), characterId: z.uuid(), x: cellSchema, y: cellSchema }).safeParse({ sceneId, characterId, x, y });
  return ids.success ? placeToken(ids.data.sceneId, ids.data.characterId, user.id, ids.data.x, ids.data.y) : false;
}

export async function removeTokenAction(sceneId: string, characterId: string) {
  const user = await requireUser();
  const ids = z.object({ sceneId: z.uuid(), characterId: z.uuid() }).safeParse({ sceneId, characterId });
  return ids.success ? removeToken(ids.data.sceneId, ids.data.characterId, user.id) : false;
}

/** Coloca/move a criatura numa casa do mapa (só o Mestre). */
export async function placeCreatureTokenAction(sceneId: string, instanceId: string, x: number, y: number) {
  const user = await requireUser();
  const ids = z.object({ sceneId: z.uuid(), instanceId: z.uuid(), x: cellSchema, y: cellSchema }).safeParse({ sceneId, instanceId, x, y });
  return ids.success ? placeCreatureToken(ids.data.sceneId, ids.data.instanceId, user.id, ids.data.x, ids.data.y) : false;
}

export async function removeCreatureTokenAction(sceneId: string, instanceId: string) {
  const user = await requireUser();
  const ids = z.object({ sceneId: z.uuid(), instanceId: z.uuid() }).safeParse({ sceneId, instanceId });
  return ids.success ? removeCreatureToken(ids.data.sceneId, ids.data.instanceId, user.id) : false;
}

/** Combate da cena (iniciar e encerrar: Mestre; encerrar turno: dono do personagem da vez ou Mestre). */
/** A vez que o usuário via na tela (rodada e entrada da iniciativa): encerrar turno ou combate só vale para ela. */
const seenTurnSchema = z.object({
  round: z.number().int().min(1),
  entry: z.object({ tipo: z.enum(["personagem", "criatura"]), id: z.uuid() }),
});

/** Iniciar (com `ambush`: emboscada, p. 197), encerrar turno, encerrar combate ou "Detectados" (fim da surpresa). */
export async function combatAction(sceneId: string, action: "start" | "end-turn" | "end" | "detected", seen?: SeenTurn, ambush?: AmbushSide) {
  const user = await requireUser();
  const parsed = z.uuid().safeParse(sceneId);
  const invalid = { ok: false as const, error: "Pedido inválido." };
  if (!parsed.success) return invalid;
  if (action === "start") {
    const side = z.enum(["personagens", "criaturas"]).optional().safeParse(ambush);
    return side.success ? startCombat(parsed.data, user.id, side.data) : invalid;
  }
  const turn = seenTurnSchema.safeParse(seen);
  if (!turn.success) return invalid;
  if (action === "end-turn") return endTurn(parsed.data, user.id, turn.data);
  if (action === "end") return endCombat(parsed.data, user.id, turn.data);
  if (action === "detected") return detected(parsed.data, user.id, turn.data);
  return invalid;
}

/** Mestre corrige o total de iniciativa de uma entrada (a ordem é refeita; a vez continua com quem a tinha). */
export async function setInitiativeTotalAction(sceneId: string, seen: SeenTurn, entry: { tipo: "personagem" | "criatura"; id: string }, total: number) {
  const user = await requireUser();
  const parsed = z
    .object({ sceneId: z.uuid(), seen: seenTurnSchema, entry: seenTurnSchema.shape.entry, total: z.number().int().min(0).max(99) })
    .safeParse({ sceneId, seen, entry, total });
  if (!parsed.success) return { ok: false as const, error: "Total inválido (de 0 a 99)." };
  const d = parsed.data;
  return setInitiativeTotal(d.sceneId, user.id, d.seen, `${d.entry.tipo}:${d.entry.id}`, d.total);
}

/** Mestre tira um jogador da mesa. O servidor confere que quem pede é o Mestre e que não é ele mesmo. */
export async function kickMemberAction(tableId: string, userId: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const parsedTable = mesaIdSchema.safeParse(tableId);
  const parsedUser = mesaIdSchema.safeParse(userId);
  if (!parsedTable.success || !parsedUser.success) return { ok: false };
  return { ok: await kickMember(parsedTable.data, user.id, parsedUser.data) };
}

/** Mestre gera um código de convite novo; o antigo para de valer. */
export async function regenerateInviteCodeAction(tableId: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const parsedTable = mesaIdSchema.safeParse(tableId);
  if (!parsedTable.success) return { ok: false };
  return { ok: (await regenerateInviteCode(parsedTable.data, user.id)) !== null };
}
