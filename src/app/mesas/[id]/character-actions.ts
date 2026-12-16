"use server";

import { seenStateSchema, type SeenState } from "@/lib/mesas/seen-state";
import { requireUser } from "@/lib/auth/session";
import { getCatalog, getCatalogForWizard } from "@/lib/catalog/db";
import { ATTRIBUTES, type Catalog } from "@/lib/catalog/schemas";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createCharacter,
  createCharacterNote,
  chooseAdvance,
  deleteCharacter,
  editInventory,
  deleteCharacterNote,
  getCharacter,
  getDossier,
  getManageableTable,
  isTableMember,
  listCharacters,
  rollSkill,
  rollCharacterInjury,
  rollSpell,
  castSpell,
  equipItem,
  magicNewRound,
  setCharacterImage,
  updateCharacterDetails,
  updateCharacterNote,
  updateCharacterState,
  type CharacterResult,
  type CharacterSummary,
  type CharacterView,
  type Dossier,
} from "@/lib/mesas/characters";
import { characterIdSchema } from "@/lib/mesas/character-schemas";
import { mesaIdSchema } from "@/lib/mesas/schemas";
import { IMAGE_KINDS } from "@/lib/mesas/images";
import { readImage, removeFolder, storagePath, uploadImage } from "@/lib/mesas/storage";

// O cliente só apresenta opções e envia escolhas; quem decide se são válidas, e quem pode ver ou alterar
// o quê, é o backend com o usuário da sessão (src/lib/mesas/characters.ts).

const INVALID: CharacterResult = { ok: false, errors: ["Pedido inválido."] };

/** Catálogo para o assistente de criação (só para quem participa da mesa). */
export async function getWizardCatalogAction(tableId: string): Promise<Catalog | null> {
  const user = await requireUser();
  const parsed = mesaIdSchema.safeParse(tableId);
  if (!parsed.success || !(await isTableMember(parsed.data, user.id))) return null;
  return getCatalogForWizard();
}

export async function createCharacterAction(tableId: string, choices: unknown, details: unknown): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = mesaIdSchema.safeParse(tableId);
  if (!parsed.success) return INVALID;
  return createCharacter(parsed.data, user.id, choices, details);
}

export async function listCharactersAction(tableId: string): Promise<CharacterSummary[] | null> {
  const user = await requireUser();
  const parsed = mesaIdSchema.safeParse(tableId);
  if (!parsed.success) return null;
  return listCharacters(parsed.data, user.id);
}

/** Dossiê (prévia): qualquer participante da mesa. */
export async function getDossierAction(characterId: string): Promise<Dossier | null> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? getDossier(parsed.data, user.id) : null;
}

/** Ficha completa: só o dono e o Mestre (senão, null). */
export async function getCharacterAction(characterId: string): Promise<CharacterView | null> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? getCharacter(parsed.data, user.id) : null;
}

export async function updateCharacterDetailsAction(characterId: string, details: unknown): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? updateCharacterDetails(parsed.data, user.id, details) : INVALID;
}

export async function updateCharacterStateAction(characterId: string, state: unknown): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? updateCharacterState(parsed.data, user.id, state) : INVALID;
}

export async function createCharacterNoteAction(characterId: string, note: unknown): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? createCharacterNote(parsed.data, user.id, note) : INVALID;
}

export async function updateCharacterNoteAction(characterId: string, noteId: string, note: unknown): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? updateCharacterNote(parsed.data, noteId, user.id, note) : INVALID;
}

export async function deleteCharacterNoteAction(characterId: string, noteId: string): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? deleteCharacterNote(parsed.data, noteId, user.id) : INVALID;
}

type ImageResult = { ok: true; imageUrl: string | null } | { ok: false; message: string };

/**
 * Envia a imagem como o próprio usuário (a policy de storage.objects, que só deixa o dono do personagem e
 * o Mestre escreverem, é a segunda trava). Caminho fixo: trocar sobrescreve, nunca acumula arquivos.
 */
export async function uploadCharacterImageAction(characterId: string, formData: FormData): Promise<ImageResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  if (!parsed.success) return { ok: false, message: "Escolha uma imagem." };
  const image = await readImage(formData.get("file"), "character");
  if (!image.ok) return { ok: false, message: image.message };
  const tableId = await getManageableTable(parsed.data, user.id);
  if (!tableId) return { ok: false, message: "Você não pode alterar este personagem." };

  const supabase = await createSupabaseServerClient();
  const imageUrl = await uploadImage(supabase, "character", storagePath.character(tableId, parsed.data), image);
  if (!imageUrl) return { ok: false, message: "Não foi possível enviar a imagem." };
  return (await setCharacterImage(parsed.data, user.id, imageUrl)) ? { ok: true, imageUrl } : { ok: false, message: "Não foi possível salvar." };
}

export async function removeCharacterImageAction(characterId: string): Promise<ImageResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  if (!parsed.success) return { ok: false, message: "Pedido inválido." };
  const tableId = await getManageableTable(parsed.data, user.id);
  if (!tableId) return { ok: false, message: "Você não pode alterar este personagem." };

  const supabase = await createSupabaseServerClient();
  await supabase.storage.from(IMAGE_KINDS.character.bucket).remove([storagePath.character(tableId, parsed.data)]);
  return (await setCharacterImage(parsed.data, user.id, null)) ? { ok: true, imageUrl: null } : { ok: false, message: "Não foi possível salvar." };
}

/** Exclui o personagem e a pasta dele no Storage. A pasta sai antes: a policy do Storage confere o personagem no banco. */
export async function deleteCharacterAction(characterId: string): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  if (!parsed.success) return INVALID;
  const tableId = await getManageableTable(parsed.data, user.id);
  if (!tableId) return { ok: false, errors: ["Você não pode excluir este personagem."] };
  const supabase = await createSupabaseServerClient();
  if (!(await removeFolder(supabase, "character", storagePath.characterFolder(tableId, parsed.data)))) {
    return { ok: false, errors: ["Não foi possível apagar a imagem do personagem. Tente de novo."] };
  }
  return deleteCharacter(parsed.data, user.id);
}

/** Inventário e dinheiro pela aba Equipamentos (dono ou Mestre). */
export async function editInventoryAction(characterId: string, op: unknown): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? editInventory(parsed.data, user.id, op) : INVALID;
}

export async function chooseAdvanceAction(characterId: string, advance: unknown): Promise<CharacterResult> {
  const user = await requireUser();
  const parsed = characterIdSchema.safeParse(characterId);
  return parsed.success ? chooseAdvance(parsed.data, user.id, advance) : INVALID;
}

/** Nomes da Lista de Preços para adicionar um item achado na aventura (só quem está logado). */
export async function listEquipmentNamesAction(): Promise<{ slug: string; name: string }[]> {
  await requireUser();
  return (await getCatalog()).equipment.map((e) => ({ slug: e.slug, name: e.name }));
}

/** Rola uma perícia do personagem (clicar no nome, aba Perícias); o resultado vai para o chat. */
export async function rollSkillAction(characterId: string, pick: unknown) {
  const user = await requireUser();
  const id = characterIdSchema.safeParse(characterId);
  const p = z
    .object({ skill: z.string().max(80), specialty: z.string().max(80).nullable(), attribute: z.enum(ATTRIBUTES).nullable() })
    .safeParse(pick);
  if (!id.success || !p.success) return { ok: false as const, error: "Pedido inválido." };
  return rollSkill(id.data, user.id, p.data);
}

/** Personagem debilitado rola na Tabela de Lesões; o resultado vai para o chat. */
export async function rollInjuryAction(characterId: string) {
  const user = await requireUser();
  const id = characterIdSchema.safeParse(characterId);
  return id.success ? rollCharacterInjury(id.data, user.id) : { ok: false as const, error: "Pedido inválido." };
}

/** Ataque mágico ou dano de uma magia ofensiva conhecida; o resultado vai para o chat. */
/** `seen`: foco, fadiga e ações como a ficha mostrava (só conta ao ampliar, que gasta 1). */
export async function rollSpellAction(characterId: string, slug: string, kind: "attack" | "damage", boosted = false, seen: SeenState = {}) {
  const user = await requireUser();
  const p = z
    .object({ id: characterIdSchema, slug: z.string().max(80), kind: z.enum(["attack", "damage"]), boosted: z.boolean(), seen: seenStateSchema })
    .safeParse({ id: characterId, slug, kind, boosted, seen });
  return p.success ? rollSpell(p.data.id, user.id, p.data.slug, p.data.kind, p.data.boosted, p.data.seen) : { ok: false as const, error: "Pedido inválido." };
}

/** Conjura uma magia (dentro ou fora do combate), gastando foco/fadiga e, em combate, a ação rápida. */
export async function castSpellAction(characterId: string, slug: string, seen: SeenState) {
  const user = await requireUser();
  const p = z.object({ id: characterIdSchema, slug: z.string().max(80), seen: seenStateSchema }).safeParse({ id: characterId, slug, seen });
  return p.success ? castSpell(p.data.id, user.id, p.data.slug, p.data.seen) : { ok: false as const, error: "Pedido inválido." };
}

/** Fora do combate: passa a rodada de magia (foco = ARC, fadiga − ARC). */
export async function magicNewRoundAction(characterId: string, seen: SeenState) {
  const user = await requireUser();
  const p = z.object({ id: characterIdSchema, seen: seenStateSchema }).safeParse({ id: characterId, seen });
  return p.success ? magicNewRound(p.data.id, user.id, p.data.seen) : { ok: false as const, error: "Pedido inválido." };
}

/** Equipar, vestir, sacar, guardar e recarregar; em combate, gasta a ação do turno (regras no servidor). */
export async function equipItemAction(characterId: string, op: unknown, seen: SeenState) {
  const user = await requireUser();
  const p = z.object({ id: characterIdSchema, seen: seenStateSchema }).safeParse({ id: characterId, seen });
  return p.success ? equipItem(p.data.id, user.id, op, p.data.seen) : { ok: false as const, error: "Pedido inválido." };
}
