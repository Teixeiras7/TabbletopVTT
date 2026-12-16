import "server-only";
import { LIMITS, limitMessage } from "./limits";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { characters, gameTableMembers, gameTables, profiles, combats, scenes, tokens, type CharacterNote, type InventoryItem, type Negotiation } from "@/lib/db/schema";
import { getCatalog, getCatalogIndex } from "@/lib/catalog/db";
import type { Equipment } from "@/lib/catalog/schemas";
import {
  actionRows,
  canSpend,
  clampMarks,
  extraLeft,
  evaluateCharacter,
  nextAdvance,
  pendingAdvances,
  spiralBranches,
  spiralStatus,
  validActionsUsed,
  type TurnSpend,
  type ActionRow,
  type CharacterDetails,
  type CharacterSheet,
} from "@/lib/engine/character";
import { isTurnOf } from "@/lib/engine/combat";
import { applyEquipOp, applyEquipment, armorEffects, equipKind, equipOpSchema, readEquipment, shieldBonus, weaponLines, weaponOps, type Equipment as EquipState, type EquipCost, type WeaponLine, type WeaponOps } from "@/lib/engine/equipment";
import { rollDice } from "@/lib/engine/dice";
import { rollInjury } from "@/lib/engine/injury";
import type { Attribute } from "@/lib/catalog/schemas";
import { logManualChange, sendChatMessage, sendChatRolls } from "./chat";
import { CHANGED_MEANWHILE, updateIfUnchanged } from "@/lib/db/guarded";
import { isArcaneShot, newRound, spendMagic, type MagicState, type Tradition } from "@/lib/engine/magic";
import { addItem, isCatalogItem, itemKey, startingInventory } from "@/lib/engine/inventory";
import { advanceSchema, characterStateSchema, inventoryOpSchema, choicesSchema, detailsSchema, mergeState, noteSchema } from "./character-schemas";
import { matchesSeen, type SeenPart, type SeenState } from "./seen-state";

// Mesma regra do resto de mesas/: o backend usa a conexão privilegiada (ignora RLS), então
// "participa?", "é o dono?" e "é o Mestre?" são checados aqui.
//   - Dossiê (nome, imagem, dados pessoais): todo participante da mesa.
//   - Ficha completa, notas, estado de jogo e edição: só o dono do personagem e o Mestre.

export type CharacterSummary = {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  imageUrl: string | null;
  race: string;
  archetype: string;
  careers: string[];
};

/** `state`: o estado gravado (marcas e ações), devolvido para o cliente seguir dele (fila de gravações). */
/** `savedAt` (ms, relógio do servidor): fim da gravação da espiral/ações; a ficha compara com o `readAt` das buscas. */
export type CharacterResult = { ok: true; id: string; state?: { marks?: number[]; actionsUsed?: TurnSpend[] }; savedAt?: number } | { ok: false; errors: string[] };

const CHANGED: CharacterResult = { ok: false, errors: [CHANGED_MEANWHILE] };
const byId = (characterId: string) => ({ column: characters.id, value: characterId });
/** Edição manual feita pelo jogador (não pelo Mestre): vai para o chat. */
const isPlayerEdit = (a: Access) => a.isOwner && !a.isMaster;

export async function isTableMember(tableId: string, userId: string) {
  const [row] = await db
    .select({ userId: gameTableMembers.userId })
    .from(gameTableMembers)
    .where(and(eq(gameTableMembers.tableId, tableId), eq(gameTableMembers.userId, userId)))
    .limit(1);
  return !!row;
}

export type Access = {
  id: string;
  tableId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  imageUrl: string | null;
  choices: unknown;
  details: unknown;
  state: unknown;
  notes: CharacterNote[];
  xp: number;
  money: number;
  inventory: InventoryItem[];
  /** Equipamento gravado, cru (lido com readEquipment, que corta o que saiu do inventário). */
  equipment: unknown;
  negotiation: Negotiation | null;
  isOwner: boolean;
  isMaster: boolean;
};

/** Personagem + o papel do usuário nele. Null se não existe ou o usuário não participa da mesa. */
export async function loadAccess(characterId: string, userId: string): Promise<Access | null> {
  const [row] = await db
    .select({
      id: characters.id,
      tableId: characters.tableId,
      ownerId: characters.ownerId,
      ownerName: profiles.displayName,
      name: characters.name,
      imageUrl: characters.imageUrl,
      choices: characters.choices,
      details: characters.details,
      state: characters.state,
      notes: characters.notes,
      xp: characters.xp,
      money: characters.money,
      inventory: characters.inventory,
      equipment: characters.equipment,
      negotiation: characters.negotiation,
      tableOwnerId: gameTables.ownerId,
    })
    .from(characters)
    .innerJoin(gameTables, eq(characters.tableId, gameTables.id))
    .innerJoin(profiles, eq(characters.ownerId, profiles.id))
    .innerJoin(gameTableMembers, and(eq(gameTableMembers.tableId, characters.tableId), eq(gameTableMembers.userId, userId)))
    .where(eq(characters.id, characterId))
    .limit(1);
  if (!row) return null;
  const { tableOwnerId, ...rest } = row;
  return { ...rest, isOwner: row.ownerId === userId, isMaster: tableOwnerId === userId };
}

export const canManage = (a: Access) => a.isOwner || a.isMaster;

/** Lista leve (nome, dono, raça, arquétipo, carreiras). Null se não participa da mesa. */
export async function listCharacters(tableId: string, userId: string): Promise<CharacterSummary[] | null> {
  if (!(await isTableMember(tableId, userId))) return null;
  const [rows, idx] = await Promise.all([
    db
      .select({ id: characters.id, name: characters.name, ownerId: characters.ownerId, ownerName: profiles.displayName, imageUrl: characters.imageUrl, choices: characters.choices })
      .from(characters)
      .innerJoin(profiles, eq(characters.ownerId, profiles.id))
      .where(eq(characters.tableId, tableId))
      .orderBy(asc(characters.createdAt)),
    getCatalogIndex(),
  ]);
  return rows.map((r) => {
    const c = choicesSchema.safeParse(r.choices);
    return {
      id: r.id,
      name: r.name,
      ownerId: r.ownerId,
      ownerName: r.ownerName,
      imageUrl: r.imageUrl,
      race: c.success ? (idx.races.get(c.data.race)?.name ?? "?") : "?",
      archetype: c.success ? (idx.archetypes.get(c.data.archetype)?.name ?? "?") : "?",
      careers: c.success ? c.data.careers.map((p) => idx.careers.get(p.career)?.name ?? "?") : [],
    };
  });
}

// ---------- dossiê (público na mesa) ----------

export type Dossier = {
  id: string;
  tableId: string;
  name: string;
  imageUrl: string | null;
  ownerName: string;
  /** Só o dono e o Mestre abrem a ficha; os outros veem apenas o dossiê. */
  canOpenSheet: boolean;
  personal: Pick<CharacterDetails, "age" | "nationality" | "filiation" | "organization" | "height" | "weight" | "crimes">;
};

export async function getDossier(characterId: string, userId: string): Promise<Dossier | null> {
  const a = await loadAccess(characterId, userId);
  if (!a) return null;
  const d = detailsSchema.safeParse(a.details);
  const p = d.success ? d.data : detailsSchema.parse({});
  return {
    id: a.id,
    tableId: a.tableId,
    name: a.name,
    imageUrl: a.imageUrl,
    ownerName: a.ownerName,
    canOpenSheet: canManage(a),
    personal: { age: p.age, nationality: p.nationality, filiation: p.filiation, organization: p.organization, height: p.height, weight: p.weight, crimes: p.crimes },
  };
}

// ---------- ficha (dono e Mestre) ----------

export type CharacterView = {
  id: string;
  tableId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  imageUrl: string | null;
  /** O Mestre abrindo a ficha de um jogador (ele também edita). */
  isMaster: boolean;
  /** Null se o catálogo mudou e as escolhas guardadas deixaram de ser válidas. */
  sheet: CharacterSheet | null;
  /** Dano marcado em cada ramo da espiral vital (6 números). */
  marks: number[];
  actionsUsed: TurnSpend[];
  /** Início desta leitura (ms, relógio do servidor): busca começada antes do fim de uma gravação pode estar velha. */
  readAt: number;
  /** Foco/fadiga atuais (só para quem conjura). */
  magic: (MagicState & { tradition: Tradition; arc: number }) | null;
  /** Ações do livro com o custo que valem para este personagem (habilidades que dão ação extra específica). */
  actions: ActionRow[];
  notes: CharacterNote[];
  /** Próxima progressão de XP a escolher (null = nenhuma pendente). */
  advance: ReturnType<typeof nextAdvance>;
  money: number;
  /** Inventário já com nome e o que o livro diz de cada item (os de texto têm nome e descrição editáveis). */
  equipment: EquipmentRow[];
  /** O que está vestido, carregado e na mão (já corrigido pelo inventário). */
  equipped: EquipState;
  /** Armadura vestida com os modificadores que valem (Suportar Carga incluída); já somados em `sheet`. */
  armor: ReturnType<typeof armorEffects>;
  /** Armas e escudos equipados, com ACO/ADI, POD e munição, e o custo de cada botão (sacar, guardar, recarregar). */
  weapons: (WeaponLine & { ops: WeaponOps })[];
  /** +ARM contra ataques de frente, com um escudo na mão (p. 248); 0 sem escudo. */
  shield: number;
  /** Em combate? É a vez dele? (a tela diz o motivo de um botão indisponível; quem decide é o servidor). */
  combat: { inCombat: boolean; myTurn: boolean };
};

export type EquipmentRow = {
  key: string;
  qty: number;
  /** Veste (armadura), equipa (arma, escudo, acessório) ou nada. */
  equip: "armor" | "item" | null;
  custom: boolean;
  name: string;
  description: string;
  category: Equipment["category"] | null;
  details: Equipment["details"];
  sourcePage: number | null;
  /** Valor de venda do item de texto (CO), se o dono ou o Mestre definiu. */
  price: number | null;
};

/** Ficha montada na hora (nada calculado é gravado). Null se não existe, não participa da mesa, ou não é o dono nem o Mestre. */
export async function getCharacter(characterId: string, userId: string): Promise<CharacterView | null> {
  const readAt = Date.now(); // antes de ler o banco
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return null;

  const [idx, catalog] = await Promise.all([getCatalogIndex(), getCatalog()]);
  const items = new Map(catalog.equipment.map((e) => [e.slug, e]));
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  const base = choices.success && details.success ? evaluateCharacter(idx, choices.data, details.data, a).sheet : null;
  const equipped = readEquipment(a.equipment, a.inventory, items);
  const sheet = base && applyEquipment(base, equipped, items);
  const state = characterStateSchema.safeParse(a.state);
  const marks = sheet ? clampMarks(state.success ? state.data.marks : undefined, spiralBranches(sheet.vitality)) : [0, 0, 0, 0, 0, 0];
  const used = state.success ? (state.data.actionsUsed ?? []) : [];
  const rows = sheet ? actionRows(idx, { abilities: sheet.abilities.map((x) => x.slug), benefits: sheet.benefits.map((x) => x.slug) }) : [];
  return {
    id: a.id,
    tableId: a.tableId,
    ownerId: a.ownerId,
    ownerName: a.ownerName,
    name: a.name,
    imageUrl: a.imageUrl,
    isMaster: a.isMaster,
    sheet,
    marks,
    actionsUsed: validActionsUsed(used, rows) ? used : [],
    readAt,
    magic: sheet?.tradition ? { ...magicOf(a.state, sheet.attributes.ARC ?? 0), tradition: sheet.tradition, arc: sheet.attributes.ARC ?? 0 } : null,
    actions: rows,
    notes: a.notes,
    advance: choices.success && details.success ? nextAdvance(idx, choices.data, details.data, a) : null,
    money: a.money,
    equipment: a.inventory.map((i): EquipmentRow => {
      const item = isCatalogItem(i) ? items.get(i.id) : undefined;
      return isCatalogItem(i)
        ? { key: i.id, qty: i.qty, equip: equipKind(items, i.id), custom: false, name: item?.name ?? i.id, description: "", category: item?.category ?? null, details: item?.details ?? null, sourcePage: item?.sourcePage ?? null, price: null }
        : { key: i.custom, qty: i.qty, equip: null, custom: true, name: i.name, description: i.description, category: null, details: null, sourcePage: null, price: i.price ?? null };
    }),
    equipped,
    armor: armorEffects(equipped, items, !!sheet?.abilities.some((x) => x.slug === "suportar-carga")),
    weapons: sheet ? weaponLines(equipped, a.inventory, items, sheet).map((w) => ({ ...w, ops: weaponOps(equipped, a.inventory, items, w.index) })) : [],
    shield: sheet ? shieldBonus(equipped, items, Math.max(0, ...sheet.skills.filter((x) => x.slug === "escudo").map((x) => x.level))) : 0,
    combat: await combatStatus(characterId),
  };
}

/** Cria o personagem depois de o engine revalidar cada escolha contra o catálogo. */
export async function createCharacter(tableId: string, userId: string, rawChoices: unknown, rawDetails: unknown): Promise<CharacterResult> {
  if (!(await isTableMember(tableId, userId))) return { ok: false, errors: ["Você não participa desta mesa."] };
  const choices = choicesSchema.safeParse(rawChoices);
  const details = detailsSchema.safeParse(rawDetails);
  if (!choices.success || !details.success) return { ok: false, errors: ["Dados inválidos."] };

  const idx = await getCatalogIndex();
  const { errors, sheet } = evaluateCharacter(idx, choices.data, details.data);
  if (!sheet) return { ok: false, errors: errors.map((e) => e.message) };
  // Bens iniciais das carreiras (com as opções escolhidas) vão direto para o inventário.
  const gear = startingInventory(idx.careers, choices.data.careers, () => crypto.randomUUID());
  if (gear.errors.length) return { ok: false, errors: gear.errors };

  try {
    const [row] = await db
      .insert(characters)
      .values({ tableId, ownerId: userId, name: sheet.details.name, choices: choices.data, details: sheet.details, money: sheet.gold, inventory: gear.inventory })
      .returning({ id: characters.id });
    return row ? { ok: true, id: row.id } : { ok: false, errors: ["Não foi possível salvar."] };
  } catch (error) {
    const message = limitMessage(error); // teto de personagens por mesa (trigger no banco)
    if (!message) throw error;
    return { ok: false, errors: [message] };
  }
}

/**
 * Grava o que aparece no token (nome, foto) e, no mesmo comando, sobe a versão das cenas onde o personagem tem token:
 * o mapa de todos da mesa busca de novo pelo aviso do Realtime. Travas na mesma ordem das outras mudanças de cena
 * (a linha mexida primeiro, a cena depois, como a trigger de tokens e a de revelar criatura).
 */
const saveShown = (characterId: string, set: SQL) =>
  db.execute(sql`
    with changed as (
      update ${characters} set ${set}, ${sql.identifier(characters.updatedAt.name)} = now()
      where ${characters.id} = ${characterId} returning ${characters.id})
    update ${scenes} set ${sql.identifier(scenes.version.name)} = ${scenes.version} + 1
    where ${scenes.id} in (select ${tokens.sceneId} from ${tokens} where ${tokens.characterId} in (select id from changed))`);

const FORBIDDEN: CharacterResult = { ok: false, errors: ["Você não pode alterar este personagem."] };

/** Dono e Mestre alteram os detalhes (nome, idade, nacionalidade…). As escolhas da criação não mudam aqui. */
export async function updateCharacterDetails(characterId: string, userId: string, rawDetails: unknown): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return FORBIDDEN;
  const details = detailsSchema.safeParse(rawDetails);
  const choices = choicesSchema.safeParse(a.choices);
  if (!details.success || !choices.success) return { ok: false, errors: ["Dados inválidos."] };

  const { errors, sheet } = evaluateCharacter(await getCatalogIndex(), choices.data, details.data, a);
  if (!sheet) return { ok: false, errors: errors.map((e) => e.message) };
  await saveShown(characterId, sql`${sql.identifier(characters.name.name)} = ${sheet.details.name}, ${sql.identifier(characters.details.name)} = ${JSON.stringify(sheet.details)}::jsonb`);
  return { ok: true, id: characterId };
}

/** Mesa do personagem, se o usuário pode alterá-lo (para montar o caminho da imagem no Storage). */
export async function getManageableTable(characterId: string, userId: string): Promise<string | null> {
  const a = await loadAccess(characterId, userId);
  return a && canManage(a) ? a.tableId : null;
}

export async function setCharacterImage(characterId: string, userId: string, imageUrl: string | null): Promise<boolean> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return false;
  await saveShown(characterId, sql`${sql.identifier(characters.imageUrl.name)} = ${imageUrl}`);
  return true;
}

/** Dano marcado e ações gastas no turno. O dano é limitado ao que cada ramo comporta; as ações precisam formar um turno válido. */
export async function updateCharacterState(characterId: string, userId: string, rawState: unknown): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return FORBIDDEN;
  const next = characterStateSchema.safeParse(rawState);
  const choices = choicesSchema.safeParse(a.choices);
  if (!next.success || !choices.success) return { ok: false, errors: ["Dados inválidos."] };
  const details = detailsSchema.parse(a.details);
  const idx = await getCatalogIndex();
  const { sheet } = evaluateCharacter(idx, choices.data, details, a);
  if (!sheet) return { ok: false, errors: ["Ficha indisponível."] };
  const rows = actionRows(idx, { abilities: sheet.abilities.map((x) => x.slug), benefits: sheet.benefits.map((x) => x.slug) });
  if (next.data.actionsUsed && !validActionsUsed(next.data.actionsUsed, rows)) return { ok: false, errors: ["Combinação de ações inválida."] };
  // Em combate, o jogador só gasta ações: devolver uma já gasta é com o Mestre (A8; o servidor zera no início do turno).
  if (next.data.actionsUsed && !a.isMaster) {
    const spent = characterStateSchema.shape.actionsUsed.safeParse((a.state as { actionsUsed?: unknown } | null)?.actionsUsed);
    const givesBack = !spent.success || (!!spent.data && !keepsAll(next.data.actionsUsed, spent.data)); // gravado inválido: não arrisca
    if (givesBack && (await combatStatus(characterId)).inCombat) {
      return { ok: false, errors: ["Em combate, só o Mestre devolve uma ação gasta."] };
    }
  }
  // Só dano e ações vêm do cliente (foco/fadiga, só o servidor muda); o resto do estado gravado fica.
  const merged = mergeState(a.state, {
    ...(next.data.marks && { marks: clampMarks(next.data.marks, spiralBranches(sheet.vitality)) }),
    ...(next.data.actionsUsed && { actionsUsed: next.data.actionsUsed }),
  }) as { marks?: number[]; actionsUsed?: TurnSpend[] };
  if (!(await updateIfUnchanged(characters, byId(characterId), [[characters.state, a.state]], { state: merged }))) return CHANGED;
  const savedAt = Date.now(); // depois de gravar
  // Marcar dano na espiral é edição manual; gastar ação pelos botões do combate não vai para o chat.
  const total = (m: number[] | undefined) => (m ?? []).reduce((n, x) => n + x, 0);
  // Marcas gravadas validadas sozinhas: outro campo inválido no estado não faz o log dizer "de 0".
  const gravadas = characterStateSchema.shape.marks.safeParse((a.state as { marks?: unknown } | null)?.marks);
  const before = total(gravadas.success ? gravadas.data : undefined);
  if (next.data.marks && isPlayerEdit(a) && total(merged.marks) !== before) {
    await logManualChange(a.tableId, userId, { characterId, characterName: a.name, field: "marcas", label: "marcas de dano", from: String(before), to: String(total(merged.marks)) });
  }
  return { ok: true, id: characterId, state: { marks: merged.marks, actionsUsed: merged.actionsUsed }, savedAt };
}

// ---------- notas (lista dentro do próprio personagem) ----------

async function editNotes(characterId: string, userId: string, change: (notes: CharacterNote[]) => CharacterNote[] | string): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return FORBIDDEN;
  const next = change(a.notes);
  if (typeof next === "string") return { ok: false, errors: [next] };
  if (!(await updateIfUnchanged(characters, byId(characterId), [[characters.notes, a.notes]], { notes: next }))) return CHANGED;
  return { ok: true, id: characterId };
}

export async function createCharacterNote(characterId: string, userId: string, raw: unknown): Promise<CharacterResult> {
  const note = noteSchema.safeParse(raw);
  if (!note.success) return { ok: false, errors: note.error.issues.map((i) => i.message) };
  const id = crypto.randomUUID();
  const result = await editNotes(characterId, userId, (notes) =>
    notes.length >= LIMITS.notesPerCharacter ? `Limite de ${LIMITS.notesPerCharacter} notas por personagem.` : [{ id, ...note.data }, ...notes],
  );
  return result.ok ? { ok: true, id } : result;
}

export async function updateCharacterNote(characterId: string, noteId: string, userId: string, raw: unknown): Promise<CharacterResult> {
  const note = noteSchema.safeParse(raw);
  if (!note.success) return { ok: false, errors: note.error.issues.map((i) => i.message) };
  return editNotes(characterId, userId, (notes) =>
    notes.some((n) => n.id === noteId) ? notes.map((n) => (n.id === noteId ? { id: noteId, ...note.data } : n)) : "Nota não encontrada.",
  );
}

export async function deleteCharacterNote(characterId: string, noteId: string, userId: string): Promise<CharacterResult> {
  return editNotes(characterId, userId, (notes) => notes.filter((n) => n.id !== noteId));
}

/** Exclui o personagem (dono ou Mestre). As notas, o dinheiro e o inventário estão na própria linha e vão junto. */
export async function deleteCharacter(characterId: string, userId: string): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return FORBIDDEN;
  await db.delete(characters).where(eq(characters.id, characterId));
  return { ok: true, id: a.tableId };
}

// ---------- inventário e dinheiro (aba Equipamentos) ----------

/**
 * Dono e Mestre mexem no inventário e no dinheiro direto da ficha (o que se acha na aventura, o que se gasta fora
 * da Loja). Itens da Lista de Preços pelo id; itens de texto com nome e descrição livres.
 */
/** Valor em CO com meia coroa (uma casa); vazio = sem valor. */
const priceOf = (price: number | null | undefined) => (price == null ? null : Math.round(price * 10) / 10);

export async function editInventory(characterId: string, userId: string, raw: unknown): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return FORBIDDEN;
  const op = inventoryOpSchema.safeParse(raw);
  if (!op.success) return { ok: false, errors: op.error.issues.map((i) => i.message) };
  const o = op.data;
  const log = (field: string, label: string, from: string, to: string) =>
    isPlayerEdit(a) ? logManualChange(a.tableId, userId, { characterId, characterName: a.name, field, label, from, to }) : undefined;
  if (o.type === "money") {
    const money = Math.round(o.money * 10) / 10;
    if (!(await updateIfUnchanged(characters, byId(characterId), [[characters.money, a.money]], { money }))) return CHANGED;
    await log("dinheiro", "dinheiro", `${coinText(a.money)} CO`, `${coinText(money)} CO`);
    return { ok: true, id: characterId };
  }
  const changes: [field: string, label: string, from: string, to: string][] = [];
  const qtyText = (n: number) => (n > 0 ? `×${n}` : "removido");
  let inventory = a.inventory;
  const names = new Map((await getCatalog()).equipment.map((e) => [e.slug, e.name]));
  const nameOf = (i: InventoryItem) => (isCatalogItem(i) ? (names.get(i.id) ?? i.id) : i.name);
  if (o.type === "add-catalog") {
    if (!names.has(o.id)) return { ok: false, errors: ["Item não encontrado na Lista de Preços."] };
    const had = inventory.find((i) => isCatalogItem(i) && i.id === o.id)?.qty ?? 0;
    inventory = addItem(inventory, o.id, o.qty);
    changes.push([`item:${o.id}`, names.get(o.id)!, qtyText(had), qtyText(had + o.qty)]);
  } else if (o.type === "add-custom") {
    if (inventory.filter((i) => !isCatalogItem(i)).length >= LIMITS.textItemsPerCharacter) {
      return { ok: false, errors: [`Limite de ${LIMITS.textItemsPerCharacter} itens de texto por personagem.`] };
    }
    const key = crypto.randomUUID();
    inventory = [...inventory, { custom: key, name: o.name, description: o.description, qty: o.qty, price: priceOf(o.price) }];
    changes.push([`item:${key}`, o.name, qtyText(0), qtyText(o.qty)]);
    if (priceOf(o.price) !== null) changes.push([`preco:${key}`, `valor de ${o.name}`, "sem valor", priceText(priceOf(o.price))]);
  } else {
    const item = inventory.find((i) => itemKey(i) === o.key);
    if (!item) return { ok: false, errors: ["Item não encontrado."] };
    if (o.type === "qty") {
      inventory = inventory.map((i) => (itemKey(i) === o.key ? { ...i, qty: o.qty } : i)).filter((i) => i.qty > 0);
      changes.push([`item:${o.key}`, nameOf(item), qtyText(item.qty), qtyText(o.qty)]);
    } else {
      if (isCatalogItem(item)) return { ok: false, errors: ["Só itens de texto podem ser editados."] };
      const price = priceOf(o.price);
      inventory = inventory.map((i) => (!isCatalogItem(i) && i.custom === o.key ? { ...i, name: o.name, description: o.description, price } : i));
      if (item.name !== o.name) changes.push([`nome:${o.key}`, "nome do item", item.name, o.name]);
      if ((item.price ?? null) !== price) changes.push([`preco:${o.key}`, `valor de ${o.name}`, priceText(item.price ?? null), priceText(price)]);
      if (item.description !== o.description) changes.push([`desc:${o.key}`, `descrição de ${o.name}:`, "antiga", "nova"]);
    }
  }
  if (!(await updateIfUnchanged(characters, byId(characterId), [[characters.inventory, a.inventory]], { inventory }))) return CHANGED;
  for (const [field, label, from, to] of changes) await log(field, label, from, to);
  return { ok: true, id: characterId };
}

const coinText = (n: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n);
const priceText = (price: number | null) => (price === null ? "sem valor" : `${coinText(price)} CO`);

// ---------- progressão por XP ----------

/** Dono ou Mestre escolhe a próxima progressão liberada pelo XP. O motor confere as regras antes de gravar. */
export async function chooseAdvance(characterId: string, userId: string, raw: unknown): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return FORBIDDEN;
  const advance = advanceSchema.safeParse(raw);
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  if (!advance.success || !choices.success || !details.success) return { ok: false, errors: ["Dados inválidos."] };
  const idx = await getCatalogIndex();
  // Na ordem da tabela: só a próxima pendente.
  if (pendingAdvances(idx, choices.data, a)[0]?.xp !== advance.data.xp) return { ok: false, errors: ["Escolha a próxima progressão da tabela."] };
  const next = { ...choices.data, advances: [...(choices.data.advances ?? []), advance.data] };
  const { errors } = evaluateCharacter(idx, next, details.data, a);
  if (errors.length) return { ok: false, errors: errors.map((e) => e.message) };
  if (!(await updateIfUnchanged(characters, byId(characterId), [[characters.choices, a.choices]], { choices: next, updatedAt: new Date() }))) return CHANGED;
  return { ok: true, id: characterId };
}

// ---------- rolagem de perícia (clicar no nome, aba Perícias) ----------

/**
 * Teste de perícia: 2d6 + atributo + nível (p. 194). O total sai da ficha calculada aqui no servidor; a tela só diz qual
 * perícia e, nas sociais, qual atributo. Sem treino: só o atributo; as que exigem treino não rolam. Vai para o chat.
 */
export async function rollSkill(characterId: string, userId: string, pick: { skill: string; specialty: string | null; attribute: Attribute | null }) {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return { ok: false as const, error: "Só o dono ou o Mestre rolam por este personagem." };
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  const sheet = choices.success && details.success ? evaluateCharacter(await getCatalogIndex(), choices.data, details.data, a).sheet : null;
  if (!sheet) return { ok: false as const, error: "Ficha inválida." };

  const owned = sheet.skills.find((s) => s.slug === pick.skill && s.specialty === pick.specialty);
  const other = owned ? null : sheet.otherSkills.find((s) => s.slug === pick.skill);
  if (!owned && !other) return { ok: false as const, error: "Perícia não encontrada." };
  if (other?.needsTraining) return { ok: false as const, error: `${other.name} exige treino.` };

  const social = (owned?.attribute ?? other!.attribute).toUpperCase().startsWith("SOCIAL");
  let attrLabel: string;
  let attrValue: number;
  if (social) {
    if (!pick.attribute || sheet.attributes[pick.attribute] == null) return { ok: false as const, error: "Escolha o atributo da perícia social." };
    attrLabel = pick.attribute;
    attrValue = sheet.attributes[pick.attribute]!;
  } else if (owned) {
    attrLabel = owned.attribute;
    attrValue = (owned.total ?? owned.level) - owned.level;
  } else {
    attrLabel = other!.attributeText;
    attrValue = other!.base ?? 0;
  }
  const level = owned?.level ?? 0;
  const dice = rollDice({ sides: 6, count: 2 });
  const total = dice.total + attrValue + level;
  const name = (owned?.name ?? other!.name) + (pick.specialty ? ` (${pick.specialty})` : "");
  const detail = `2d6 (${dice.rolls.join(" + ")}) + ${attrLabel} ${attrValue}${level ? ` + nível ${level}` : " (sem treino)"} = ${total}`;
  await sendChatRolls(a.tableId, userId, [{ title: name, total, label: a.name, detail, dice: dice.rolls }]);
  return { ok: true as const };
}

// ---------- lesão (Tabela de Lesões, pp. 212-213) ----------

/** Personagem debilitado (sem PV em nenhum aspecto) rola 3d6 na Tabela de Lesões; o resultado vai para o chat. */
export async function rollCharacterInjury(characterId: string, userId: string) {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return { ok: false as const, error: "Só o dono ou o Mestre rolam por este personagem." };
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  const sheet = choices.success && details.success ? evaluateCharacter(await getCatalogIndex(), choices.data, details.data, a).sheet : null;
  const state = characterStateSchema.safeParse(a.state ?? {});
  if (!sheet) return { ok: false as const, error: "Ficha inválida." };
  const marks = clampMarks(state.success ? state.data.marks : undefined, spiralBranches(sheet.vitality));
  if (!spiralStatus(spiralBranches(sheet.vitality), marks).debilitated) return { ok: false as const, error: "Só rola lesão quem está debilitado." };
  const r = rollInjury();
  const name = r.side ? `${r.injury.name} (${r.side})` : r.injury.name;
  await sendChatRolls(a.tableId, userId, [{ title: "Lesão", total: r.total, label: a.name, detail: `3d6 (${r.rolls.join(" + ")}) = ${r.total}: ${name}` }]);
  return { ok: true as const };
}

// ---------- magias (aba Magias) ----------

/**
 * Magia ofensiva: ataque mágico 2d6 + ARC (p. 208; Conjurador de Combate rola 1 dado a mais e descarta o menor) ou
 * dano 2d6 + POD. Ampliada: +1 dado e custa 1 foco/fadiga, cobrado só depois de tudo validado. Só magias que o
 * personagem conhece; o total é calculado aqui e vai para o chat.
 */
export async function rollSpell(characterId: string, userId: string, slug: string, kind: "attack" | "damage", boosted = false, seen: SeenState = {}) {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return { ok: false as const, error: "Só o dono ou o Mestre rolam por este personagem." };
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  const sheet = choices.success && details.success ? evaluateCharacter(await getCatalogIndex(), choices.data, details.data, a).sheet : null;
  const known = sheet?.spells.find((s) => s.slug === slug)?.spell;
  if (!sheet || !known) return { ok: false as const, error: "O personagem não conhece essa magia." };
  if (known.offensiveText === "N") return { ok: false as const, error: `${known.name} não é ofensiva.` };
  if (kind === "damage" && typeof known.pod !== "number") return { ok: false as const, error: `${known.name} não tem POD para rolar dano.` };
  if (boosted) {
    const paid = await spendBoost(characterId, userId, seen); // ampliar custa 1 foco/fadiga
    if (!paid.ok) return paid;
  }

  if (kind === "damage" && typeof known.pod === "number") {
    const n = boosted ? 3 : 2;
    const d = rollDice({ sides: 6, count: n });
    const total = d.total + known.pod;
    await sendChatRolls(a.tableId, userId, [
      { title: `Dano · ${known.name}`, total, label: a.name, detail: `${n}d6${boosted ? " ampliado" : ""} (${d.rolls.join(" + ")}) + POD ${known.pod} = ${total}`, dice: d.rolls },
    ]);
    return { ok: true as const };
  }
  const arc = sheet.attributes.ARC ?? 0;
  const combat = sheet.benefits.some((b) => b.slug === "conjurador-de-combate");
  const keep = boosted ? 3 : 2;
  const d = rollDice({ sides: 6, count: keep + (combat ? 1 : 0) });
  const kept = combat ? [...d.rolls].sort((x, y) => y - x).slice(0, keep) : d.rolls;
  const sum = kept.reduce((n, x) => n + x, 0);
  const total = sum + arc;
  const tag = boosted ? " ampliado" : "";
  const dice = combat ? `${d.rolls.length}d6${tag} (${d.rolls.join(", ")}; sem o menor: ${kept.join(" + ")})` : `${keep}d6${tag} (${d.rolls.join(" + ")})`;
  await sendChatRolls(a.tableId, userId, [
    { title: `Ataque mágico · ${known.name}`, total, label: a.name, detail: `${dice} + ARC ${arc} = ${total}`, dice: kept },
  ]);
  return { ok: true as const };
}

// ---------- conjurar e recursos de magia (foco / fadiga) ----------

/** Foco e fadiga atuais (sem registro: foco cheio = ARC, sem fadiga). */
function magicOf(state: unknown, arc: number): MagicState {
  const s = characterStateSchema.safeParse(state ?? {});
  return (s.success && s.data.magic) || { focus: arc, fatigue: 0, exhausted: 0 };
}

/** Grava o estado só se ele ainda for o que foi lido (`state`); false = outra mudança chegou antes. */
async function saveState(characterId: string, state: unknown, patch: Record<string, unknown>) {
  return updateIfUnchanged(characters, byId(characterId), [[characters.state, state]], { state: mergeState(state, patch) });
}

/** `next` tem tudo o que `before` tinha (cada gasto contado com repetição)? */
function keepsAll(next: readonly string[], before: readonly string[]) {
  const left = [...next];
  return before.every((x) => {
    const at = left.indexOf(x);
    return at !== -1 && left.splice(at, 1).length === 1;
  });
}

/** O personagem está num combate em andamento? E é a vez dele? (conjurar em combate só na própria vez). */
async function combatStatus(characterId: string) {
  const rows = await db
    .select({ combat: combats.state })
    .from(tokens)
    .innerJoin(combats, eq(tokens.sceneId, combats.sceneId))
    .where(eq(tokens.characterId, characterId));
  const combat = rows.map((r) => r.combat).find((c) => c?.order.some((i) => i.tipo === "personagem" && i.id === characterId));
  return { inCombat: !!combat, myTurn: !!combat && isTurnOf(combat, { tipo: "personagem", id: characterId }) };
}

async function casterOf(characterId: string, userId: string) {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return { error: "Só o dono ou o Mestre usam este personagem." } as const;
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  const sheet = choices.success && details.success ? evaluateCharacter(await getCatalogIndex(), choices.data, details.data, a).sheet : null;
  if (!sheet?.tradition) return { error: "O personagem não conjura magias." } as const;
  const arc = sheet.attributes.ARC ?? 0;
  return { a, sheet, tradition: sheet.tradition, arc, magic: magicOf(a.state, arc) } as const;
}

const CHANGED_ERROR = { ok: false as const, error: CHANGED_MEANWHILE };

/**
 * A ficha ainda está como o usuário via (`seen`), nas partes de que a ação depende? Senão a ação é recusada: um segundo
 * clique antes de a tela atualizar não gasta duas vezes (ver seen-state.ts). Ações de combate futuras usam o mesmo.
 */
function isSeen(state: unknown, arc: number, seen: SeenState, parts: Exclude<SeenPart, "equipment">[]) {
  const s = characterStateSchema.safeParse(state ?? {});
  return matchesSeen({ magic: magicOf(state, arc), actionsUsed: (s.success && s.data.actionsUsed) || [] }, seen, parts);
}

const fatigueCard = (name: string, t: { rolls: number[]; total: number; fatigue: number; passed: boolean }) => ({
  title: "Teste de fadiga",
  total: t.total,
  label: name,
  detail: `2d6 (${t.rolls.join(" + ")}) = ${t.total} contra fadiga ${t.fatigue}: ${t.passed ? "aguentou" : "EXAUSTO (turno acaba; não conjura na próxima rodada)"}`,
  dice: t.rolls,
});

const resourceText = (tradition: Tradition, m: MagicState, arc: number) =>
  tradition === "focalizador" ? `foco ${m.focus}/${arc}` : `fadiga ${m.fatigue}/${2 * arc}`;

/**
 * Conjura uma magia conhecida, dentro ou fora do combate: gasta o custo em foco/fadiga (p. 224-226). Em combate,
 * gasta também a ação rápida do turno, exceto tiro arcano (p. 226). Avisa no chat.
 */
export async function castSpell(characterId: string, userId: string, slug: string, seen: SeenState) {
  const c = await casterOf(characterId, userId);
  if ("error" in c) return { ok: false as const, error: c.error };
  const known = c.sheet.spells.find((s) => s.slug === slug)?.spell;
  if (!known) return { ok: false as const, error: "O personagem não conhece essa magia." };

  const prev = characterStateSchema.safeParse(c.a.state ?? {});
  const used = (prev.success && prev.data.actionsUsed) || [];
  const { inCombat, myTurn } = await combatStatus(characterId);
  // Em combate só na própria vez (tiro arcano também: é conjurado no turno em que terá efeito, p. 226).
  if (inCombat && !myTurn) return { ok: false as const, error: "Em combate, só dá para conjurar na vez do personagem." };
  const needsAction = inCombat && !isArcaneShot(slug);
  if (needsAction && !canSpend(used, "quick")) return { ok: false as const, error: "Sem ação rápida neste turno para conjurar." };
  if (!isSeen(c.a.state, c.arc, seen, needsAction ? ["magic", "actionsUsed"] : ["magic"])) return CHANGED_ERROR;

  const r = spendMagic(c.tradition, c.arc, c.magic, known.cost);
  if (!r.ok) return r;
  if (!(await saveState(characterId, c.a.state, { magic: r.state, ...(needsAction ? { actionsUsed: [...used, "quick"] } : {}) }))) {
    return { ok: false as const, error: CHANGED_MEANWHILE };
  }
  await sendChatMessage(
    c.a.tableId,
    userId,
    `${c.a.name} conjurou ${known.name} (custo ${known.cost}${known.costVariable ? "+" : ""}; ${resourceText(c.tradition, r.state, c.arc)}${needsAction ? "; ação rápida" : ""}).`,
  );
  if (r.test) await sendChatRolls(c.a.tableId, userId, [fatigueCard(c.a.name, r.test)]);
  return { ok: true as const };
}

/** Ampliar uma jogada mágica custa 1 foco/fadiga (p. 224-225). Chamado antes de rolar ampliado. */
export async function spendBoost(characterId: string, userId: string, seen: SeenState) {
  const c = await casterOf(characterId, userId);
  if ("error" in c) return { ok: false as const, error: c.error };
  if (!isSeen(c.a.state, c.arc, seen, ["magic"])) return CHANGED_ERROR;
  const r = spendMagic(c.tradition, c.arc, c.magic, 1);
  if (!r.ok) return r;
  if (!(await saveState(characterId, c.a.state, { magic: r.state }))) return { ok: false as const, error: CHANGED_MEANWHILE };
  if (r.test) await sendChatRolls(c.a.tableId, userId, [fatigueCard(c.a.name, r.test)]);
  return { ok: true as const };
}

/** Nova rodada (fora do combate, pelo botão; no combate, no início do turno): foco = ARC, fadiga − ARC. */
export async function magicNewRound(characterId: string, userId: string, seen: SeenState) {
  const c = await casterOf(characterId, userId);
  if ("error" in c) return { ok: false as const, error: c.error };
  // No combate a rodada de magia passa sozinha no início do turno; o botão é só para fora do combate.
  if ((await combatStatus(characterId)).inCombat) return { ok: false as const, error: "Em combate, foco e fadiga se renovam no início do turno." };
  if (!isSeen(c.a.state, c.arc, seen, ["magic"])) return CHANGED_ERROR;
  if (!(await saveState(characterId, c.a.state, { magic: newRound(c.magic, c.arc) }))) return { ok: false as const, error: CHANGED_MEANWHILE };
  return { ok: true as const };
}

/**
 * Estado de início de turno no combate: ações zeradas e rodada de magia (foco = ARC, fadiga − ARC). Devolve o estado
 * lido (`seen`, para a gravação condicional) e o novo; quem grava é o combate (junto com a vez) ou startTurnState.
 */
export async function turnStartState(characterId: string) {
  const [row] = await db.select({ state: characters.state, choices: characters.choices, details: characters.details, xp: characters.xp }).from(characters).where(eq(characters.id, characterId)).limit(1);
  if (!row) return null;
  const choices = choicesSchema.safeParse(row.choices);
  const details = detailsSchema.safeParse(row.details);
  const sheet = choices.success && details.success ? evaluateCharacter(await getCatalogIndex(), choices.data, details.data, row).sheet : null;
  const arc = sheet?.attributes.ARC ?? 0;
  const patch = { actionsUsed: [], ...(sheet?.tradition ? { magic: newRound(magicOf(row.state, arc), arc) } : {}) };
  return { seen: row.state, state: mergeState(row.state, patch) };
}

/** Início do turno gravado sozinho (sem checar dono: chamado pelo servidor do combate). */
export async function startTurnState(characterId: string) {
  // Tenta de novo se o jogador gravou o estado no meio (ex.: marcou dano): o início do turno sempre precisa valer.
  for (let attempt = 0; attempt < 3; attempt++) {
    const start = await turnStartState(characterId);
    if (!start) return;
    if (await updateIfUnchanged(characters, byId(characterId), [[characters.state, start.seen]], { state: start.state })) return;
  }
}

// ---------- equipamento (fatia 1c) ----------

export type EquipItemResult = { ok: true; cost: EquipCost; spent: TurnSpend[] } | { ok: false; error: string };

/**
 * Equipar, vestir, sacar, guardar, trocar e recarregar (regras em engine/equipment.ts). Dono ou Mestre. Fora de combate
 * é livre. Em combate: o jogador só na vez do personagem, sem vestir ou tirar armadura e sem equipar ou tirar item; o custo em ações sai do turno
 * (com as ações extras de habilidade, ex.: Recarga Rápida). O Mestre ajusta a qualquer hora; fora da vez, sem gastar
 * ação de ninguém. Equipamento, munição (inventário) e ações são gravados juntos, só se nada mudou desde a leitura, e
 * só se a tela mostrava o mesmo equipamento (e as mesmas ações, quando gasta): um segundo clique não vale duas vezes.
 */
export async function equipItem(characterId: string, userId: string, rawOp: unknown, seen: SeenState): Promise<EquipItemResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return { ok: false, error: "Só o dono ou o Mestre usam este personagem." };
  const op = equipOpSchema.safeParse(rawOp);
  if (!op.success) return { ok: false, error: "Pedido inválido." };
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  const [idx, catalog] = await Promise.all([getCatalogIndex(), getCatalog()]);
  const sheet = choices.success && details.success ? evaluateCharacter(idx, choices.data, details.data, a).sheet : null;
  if (!sheet) return { ok: false, error: "Ficha indisponível." };
  const items = new Map(catalog.equipment.map((e) => [e.slug, e]));
  const equipment = readEquipment(a.equipment, a.inventory, items);

  const { inCombat, myTurn } = await combatStatus(characterId);
  if (inCombat && !a.isMaster) {
    if (op.data.type === "wear" || op.data.type === "unwear") return { ok: false, error: "Em combate, só o Mestre veste ou tira armadura." };
    // Equipar ou tirar do corpo também (senão: coldre de pulso posto no meio da luta e saque grátis; arma tirada e posta de volta carregada).
    if (op.data.type === "equip" || op.data.type === "unequip") return { ok: false, error: "Em combate, só o Mestre equipa ou tira um item; o jogador saca e guarda." };
    if (!myTurn) return { ok: false, error: "Em combate, só na vez do personagem." };
  }
  const r = applyEquipOp({ equipment, inventory: a.inventory, items, sheet }, op.data);
  if (!r.ok) return r;

  const prev = characterStateSchema.safeParse(a.state ?? {});
  const used = (prev.success && prev.data.actionsUsed) || [];
  const charge = inCombat && myTurn && r.cost.actions.length > 0;
  if (!matchesSeen({ equipment, actionsUsed: used }, seen, charge ? ["equipment", "actionsUsed"] : ["equipment"])) return { ok: false, error: CHANGED_MEANWHILE };
  const spent: TurnSpend[] = [...used];
  if (charge) {
    const rows = actionRows(idx, { abilities: sheet.abilities.map((x) => x.slug), benefits: sheet.benefits.map((x) => x.slug) });
    for (const slug of r.cost.actions) {
      const row = rows.find((x) => x.slug === slug);
      if (!row) return { ok: false, error: "Ação fora do catálogo." };
      spent.push(extraLeft(spent, row) > 0 ? `extra:${slug}` : row.effectiveCost);
    }
    if (!validActionsUsed(spent, rows)) return { ok: false, error: "Sem ação sobrando neste turno para isso." };
  }

  const set: Record<string, unknown> = { equipment: r.equipment };
  if (r.inventory !== a.inventory) set.inventory = r.inventory;
  if (charge) set.state = mergeState(a.state, { actionsUsed: spent });
  const read = [
    [characters.state, a.state],
    [characters.equipment, a.equipment],
    [characters.inventory, a.inventory],
  ] satisfies [PgColumn, unknown][];
  if (!(await updateIfUnchanged(characters, byId(characterId), read, set))) return { ok: false, error: CHANGED_MEANWHILE };
  return { ok: true, cost: r.cost, spent: spent.slice(used.length) };
}
