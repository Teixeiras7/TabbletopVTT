import "server-only";
import { asc, eq } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { CHANGED_MEANWHILE, updateIfUnchanged } from "@/lib/db/guarded";
import { db } from "@/lib/db";
import { characters, gameTables, type InventoryItem, type Negotiation } from "@/lib/db/schema";
import { getCatalog, getCatalogIndex } from "@/lib/catalog/db";
import type { Attribute, Equipment } from "@/lib/catalog/schemas";
import { evaluateCharacter } from "@/lib/engine/character";
import { rollDice } from "@/lib/engine/dice";
import { DEFAULT_RATES, negotiationRates, priceWith } from "@/lib/engine/shop";
import { addItem, isCatalogItem, removeOne, type CatalogItem } from "@/lib/engine/inventory";
import { canManage, isTableMember, loadAccess, type Access, type CharacterResult } from "./characters";
import { choicesSchema, detailsSchema } from "./character-schemas";
import { sendChatRolls } from "./chat";

// Compra e venda: o backend decide preço, saldo e se o personagem pode negociar. Dono e Mestre
// mexem no personagem; dar item e ajustar dinheiro é só do Mestre.

export type ShopCharacter = {
  id: string;
  name: string;
  money: number;
  /** Só o que a Loja compra: itens da Lista de Preços (os de texto ficam na aba Equipamentos da ficha). */
  /** O que dá para vender: itens da Lista de Preços e itens de texto com valor (`id` = chave do item). */
  inventory: { id: string; qty: number; name: string; price: number }[];
  /** % da compra e da venda agora (tabela, ou o resultado da Negociação rolada nesta Loja). */
  rates: { buy: number; sell: number };
  negotiated: { buy: boolean; sell: boolean };
  /** Atributos que podem acompanhar a Negociação (perícia social: o jogador escolhe). Vazio = não tem a perícia. */
  negotiationAttributes: Attribute[];
};

export type ShopView = { isMaster: boolean; items: Equipment[]; characters: ShopCharacter[] };

type Sheet = NonNullable<ReturnType<typeof evaluateCharacter>["sheet"]>;

function sheetOf(idx: Awaited<ReturnType<typeof getCatalogIndex>>, a: Pick<Access, "choices" | "details" | "xp">): Sheet | null {
  const choices = choicesSchema.safeParse(a.choices);
  const details = detailsSchema.safeParse(a.details);
  return choices.success && details.success ? evaluateCharacter(idx, choices.data, details.data, a).sheet : null;
}

const negotiationLevel = (sheet: Sheet) => sheet.skills.find((s) => s.slug === "negociacao")?.level ?? 0;

/** Loja de uma mesa: catálogo + os personagens que este usuário pode usar (os seus; o Mestre, todos). */
export async function getShop(tableId: string, userId: string): Promise<ShopView | null> {
  if (!(await isTableMember(tableId, userId))) return null;
  const [catalog, idx, [table], rows] = await Promise.all([
    getCatalog(),
    getCatalogIndex(),
    db.select({ ownerId: gameTables.ownerId }).from(gameTables).where(eq(gameTables.id, tableId)),
    db.select().from(characters).where(eq(characters.tableId, tableId)).orderBy(asc(characters.createdAt)),
  ]);
  const isMaster = table?.ownerId === userId;
  const names = new Map(catalog.equipment.map((e) => [e.slug, e.name]));
  const prices = new Map(catalog.equipment.map((e) => [e.slug, e.price]));
  return {
    isMaster,
    items: catalog.equipment,
    characters: rows
      .filter((c) => isMaster || c.ownerId === userId)
      .map((c) => {
        const sheet = sheetOf(idx, c);
        // Negociação pode ser usada sem treino (só o atributo): todo personagem com ficha pode negociar.
        const attrs = sheet ? (Object.keys(sheet.attributes) as Attribute[]).filter((k) => sheet.attributes[k] !== null) : [];
        return {
          id: c.id,
          name: c.name,
          money: c.money,
          inventory: c.inventory.flatMap((i) =>
            isCatalogItem(i)
              ? [{ id: i.id, qty: i.qty, name: names.get(i.id) ?? i.id, price: prices.get(i.id) ?? 0 }]
              : i.price != null
                ? [{ id: i.custom, qty: i.qty, name: i.name, price: i.price }]
                : [],
          ),
          rates: { buy: c.negotiation?.buy ?? DEFAULT_RATES.buy, sell: c.negotiation?.sell ?? DEFAULT_RATES.sell },
          negotiated: { buy: c.negotiation?.buy !== undefined, sell: c.negotiation?.sell !== undefined },
          negotiationAttributes: attrs,
        };
      }),
  };
}

const FORBIDDEN: CharacterResult = { ok: false, errors: ["Você não pode usar este personagem."] };
const ok = (id: string): CharacterResult => ({ ok: true, id });
const fail = (message: string): CharacterResult => ({ ok: false, errors: [message] });

/**
 * Grava a mudança só se as colunas que ela mexe ainda forem as lidas em `a` (gravação condicional,
 * src/lib/db/guarded.ts): cliques rápidos rodam ao mesmo tempo e, sem isso, cada um somava o dinheiro de um item
 * que só existia uma vez, ou rolava a Negociação duas vezes.
 */
async function save(
  a: Pick<Access, "id" | "money" | "inventory" | "negotiation">,
  change: Partial<{ money: number; inventory: InventoryItem[]; negotiation: Negotiation | null }>,
) {
  const seen: [PgColumn, unknown][] = [];
  if ("money" in change) seen.push([characters.money, a.money]);
  if ("inventory" in change) seen.push([characters.inventory, a.inventory]);
  if ("negotiation" in change) seen.push([characters.negotiation, a.negotiation]);
  const saved = await updateIfUnchanged(characters, { column: characters.id, value: a.id }, seen, change);
  return saved ? ok(a.id) : fail(CHANGED_MEANWHILE);
}


async function itemById(itemId: string) {
  return (await getCatalog()).equipment.find((e) => e.slug === itemId) ?? null;
}

/** Rola 2d6 + atributo escolhido + Negociação (pp. 182-183), guarda a % e mostra no chat. Uma rolagem para compra e outra para venda. */
export async function negotiate(characterId: string, userId: string, kind: "buy" | "sell", attribute: Attribute): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a || !canManage(a)) return FORBIDDEN;
  const sheet = sheetOf(await getCatalogIndex(), a);
  const level = sheet ? negotiationLevel(sheet) : 0;
  const value = sheet?.attributes[attribute];
  if (!sheet) return fail("Ficha inválida.");
  if (value === null || value === undefined) return fail("Atributo inválido.");
  if (a.negotiation?.[kind] !== undefined) return fail("Já negociou nesta Loja (o livro não permite repetir o teste).");

  const roll = rollDice({ sides: 6, count: 2 });
  const total = roll.total + value + level;
  const percent = negotiationRates(total)[kind];
  // Grava antes de mostrar: dois cliques juntos não rolam duas vezes (só o primeiro grava e vai para o chat).
  const saved = await save(a, { negotiation: { ...a.negotiation, [kind]: percent } });
  if (!saved.ok) return saved;
  const result = kind === "buy" ? `paga ${percent}% do preço` : `recebe ${percent}% do preço`;
  const bonus = level ? `${attribute} ${value} + Negociação ${level}` : `${attribute} ${value} (sem treino)`;
  await sendChatRolls(a.tableId, userId, [
    {
      title: `Negociação · ${kind === "buy" ? "compra" : "venda"}`,
      total,
      label: a.name,
      detail: `2d6 (${roll.rolls.join(" + ")}) + ${bonus} = ${total}: ${result}`,
      dice: roll.rolls,
    },
  ]);
  return saved;
}

/** Só o Mestre libera uma nova Negociação (zera a anterior); o jogador não pode rolar de novo até tirar outra %. */
export async function endNegotiation(characterId: string, userId: string): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a?.isMaster) return fail("Só o Mestre libera uma nova Negociação.");
  return a.negotiation ? save(a, { negotiation: null }) : ok(characterId);
}

export async function buy(characterId: string, userId: string, itemId: string): Promise<CharacterResult> {
  const [a, item] = await Promise.all([loadAccess(characterId, userId), itemById(itemId)]);
  if (!a || !canManage(a)) return FORBIDDEN;
  if (!item) return fail("Item não encontrado.");
  const cost = priceWith(item.price, 1, a.negotiation?.buy ?? DEFAULT_RATES.buy);
  if (cost > a.money) return fail(`Dinheiro insuficiente (custa ${cost} CO).`);
  return save(a, { money: Math.round((a.money - cost) * 10) / 10, inventory: addItem(a.inventory, item.slug, 1) });
}

export async function sell(characterId: string, userId: string, itemId: string): Promise<CharacterResult> {
  const [a, item] = await Promise.all([loadAccess(characterId, userId), itemById(itemId)]);
  if (!a || !canManage(a)) return FORBIDDEN;
  // Item da Lista de Preços pelo id, ou item de texto com valor (definido pelo dono ou pelo Mestre) pela chave.
  const owned = a.inventory.find((i) => (isCatalogItem(i) ? i.id === itemId && item : i.custom === itemId && i.price != null));
  if (!owned) return fail("O personagem não tem este item (ou o item de texto está sem valor).");
  const base = isCatalogItem(owned) ? item!.price : owned.price!;
  const gain = priceWith(base, 1, a.negotiation?.sell ?? DEFAULT_RATES.sell);
  return save(a, { money: Math.round((a.money + gain) * 10) / 10, inventory: removeOne(a.inventory, itemId) });
}

/** Mestre: dar um item de graça. */
export async function giveItem(characterId: string, userId: string, itemId: string): Promise<CharacterResult> {
  const [a, item] = await Promise.all([loadAccess(characterId, userId), itemById(itemId)]);
  if (!a?.isMaster) return fail("Só o Mestre dá itens.");
  if (!item) return fail("Item não encontrado.");
  return save(a, { inventory: addItem(a.inventory, item.slug, 1) });
}

/** Mestre: tirar um item (sem pagar nada). */
export async function takeItem(characterId: string, userId: string, itemId: string): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a?.isMaster) return fail("Só o Mestre tira itens.");
  return save(a, { inventory: removeOne(a.inventory, itemId) });
}

/** Mestre: definir o dinheiro do personagem. */
export async function setMoney(characterId: string, userId: string, money: number): Promise<CharacterResult> {
  const a = await loadAccess(characterId, userId);
  if (!a?.isMaster) return fail("Só o Mestre altera o dinheiro.");
  if (!Number.isFinite(money) || money < 0 || money > 1_000_000) return fail("Valor inválido.");
  return save(a, { money: Math.round(money * 10) / 10 });
}
