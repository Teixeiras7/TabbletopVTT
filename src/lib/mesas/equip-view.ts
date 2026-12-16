// Botões de equipamento nas abas Equipamentos e Combate: o que aparece, o custo escrito e, quando indisponível, o
// motivo (escrito na tela, não só no title). Puro (sem servidor): a decisão final é do servidor (equipItem), que
// aplica as mesmas regras; aqui é só para a tela não oferecer o que vai ser recusado.
import { extraLeft, validActionsUsed, type ActionRow, type TurnSpend } from "@/lib/engine/character";
import type { EquipCost, EquipOp, Equipment, Hand, WeaponLine, WeaponOps } from "@/lib/engine/equipment";

export type EquipCtx = { inCombat: boolean; myTurn: boolean; isMaster: boolean; actionsUsed: TurnSpend[]; actions: ActionRow[] };
/** `cost`: texto curto do custo (null = não gasta ação, ex.: equipar). `unavailable`: motivo, quando não dá. */
export type EquipButton = { label: string; cost: string | null; op: EquipOp; unavailable: string | null };
export type WeaponCard = Pick<WeaponLine, "index" | "name" | "inHand" | "ammo"> & { ops: WeaponOps };

export const ARMOR_IN_COMBAT = "Em combate, só o Mestre veste ou tira armadura.";
export const ITEM_IN_COMBAT = "Em combate, só o Mestre equipa ou tira um item; o jogador saca e guarda.";
const NOT_YOUR_TURN = "Em combate, só na vez do personagem.";
const NO_ACTION = "Sem ação sobrando neste turno para isso.";
const HANDS_FULL = "Mãos ocupadas: guarde algo antes.";

/** O que o custo gasta do turno, como o servidor: primeiro a ação extra da habilidade, senão a ação do turno. */
function spendsOf(cost: EquipCost, ctx: EquipCtx): { added: TurnSpend[]; rows: ActionRow[] } | null {
  const spent = [...ctx.actionsUsed];
  const rows: ActionRow[] = [];
  for (const slug of cost.actions) {
    const row = ctx.actions.find((r) => r.slug === slug);
    if (!row) return null;
    rows.push(row);
    spent.push(extraLeft(spent, row) > 0 ? `extra:${slug}` : row.effectiveCost);
  }
  return { added: spent.slice(ctx.actionsUsed.length), rows };
}

export function costText(cost: EquipCost, ctx: EquipCtx): string {
  if (!ctx.inCombat) return "fora de combate, sem ação";
  if (!ctx.myTurn && ctx.isMaster) return "fora da vez, sem gastar ação";
  const why = cost.reason ? ` (${cost.reason})` : "";
  const s = spendsOf(cost, ctx);
  if (!s || s.added.length === 0) return `sem ação${why}`;
  const quick = s.added.filter((x) => x === "quick").length;
  const parts = [
    ...(s.added.includes("full") ? ["ação completa"] : []),
    ...(quick ? [quick === 1 ? "1 ação rápida" : `${quick} ações rápidas`] : []),
    ...s.added.flatMap((x, i) => (x.startsWith("extra:") ? [`ação extra de ${s.rows[i]!.name}`] : [])),
  ];
  return parts.join(" + ") + why;
}

/** Motivo de o botão que gasta ação não estar disponível agora (null = pode). */
export function spendGate(cost: EquipCost, ctx: EquipCtx): string | null {
  if (!ctx.inCombat) return null;
  if (!ctx.myTurn) return ctx.isMaster ? null : NOT_YOUR_TURN;
  if (cost.actions.length === 0) return null;
  const s = spendsOf(cost, ctx);
  return s && validActionsUsed([...ctx.actionsUsed, ...s.added], ctx.actions) ? null : NO_ACTION;
}

type InventoryRow = { key: string; qty: number; equip: "armor" | "item" | null };

/** Selo ("Equipado", "1 de 3 equipados", "Vestida") e botões de um item do inventário. */
export function inventoryControls(row: InventoryRow, e: Equipment, ctx: EquipCtx): { badge: string | null; buttons: EquipButton[] } {
  const blocked = ctx.inCombat && !ctx.isMaster;
  if (row.equip === "armor") {
    if (e.armor === row.key) return { badge: "Vestida", buttons: [{ label: "Tirar", cost: null, op: { type: "unwear" }, unavailable: blocked ? ARMOR_IN_COMBAT : null }] };
    const why = blocked ? ARMOR_IN_COMBAT : e.armor ? "Tire a armadura vestida antes." : null;
    return { badge: null, buttons: [{ label: "Vestir", cost: null, op: { type: "wear", key: row.key }, unavailable: why }] };
  }
  if (row.equip !== "item") return { badge: null, buttons: [] };
  const copies = e.items.flatMap((it, i) => (it.key === row.key ? [i] : []));
  const n = copies.length;
  const badge = n === 0 ? null : row.qty > 1 ? `${n} de ${row.qty} equipados` : "Equipado";
  const buttons: EquipButton[] = [
    { label: "Equipar", cost: null, op: { type: "equip", key: row.key }, unavailable: blocked ? ITEM_IN_COMBAT : n >= row.qty ? "Todas as cópias já estão equipadas." : null },
  ];
  if (n > 0) {
    const stowed = copies.filter((i) => !e.items[i]!.hand);
    buttons.push({ label: "Desequipar", cost: null, op: { type: "unequip", index: (stowed.length ? stowed : copies).at(-1)! }, unavailable: blocked ? ITEM_IN_COMBAT : null });
  }
  return { badge, buttons };
}

const taken = (e: Equipment, side: "main" | "off") => e.items.some((it) => it.hand === side || it.hand === "both");

export function handsText(e: Equipment) {
  const free = (taken(e, "main") ? 0 : 1) + (taken(e, "off") ? 0 : 1);
  return `Mãos livres: ${free} de 2`;
}

/** Botões da arma na aba Combate: Sacar (e Sacar as duas, com cinto), Guardar, Recarregar (um por munição, se houver mais de uma). */
export function weaponControls(w: WeaponCard, e: Equipment, ctx: EquipCtx): EquipButton[] {
  const button = (label: string, cost: EquipCost, op: EquipOp, why: string | null = null): EquipButton => ({ label, cost: costText(cost, ctx), op, unavailable: why ?? spendGate(cost, ctx) });
  const out: EquipButton[] = [];
  if (w.inHand) out.push(button("Guardar", w.ops.stow, { type: "stow", index: w.index }));
  else {
    const mainFree = !taken(e, "main");
    const offFree = !taken(e, "off");
    let hand: Hand = mainFree ? "main" : "off";
    let why: string | null = mainFree || offFree ? null : HANDS_FULL;
    if (w.ops.hands === 2) {
      hand = "both";
      if (!why && !(mainFree && offFree)) why = "Precisa das duas mãos livres.";
    }
    out.push(button("Sacar", w.ops.draw, { type: "draw", index: w.index, hand }, why));
    if (w.ops.pairWith !== null && mainFree && offFree) {
      out.push(button("Sacar as duas", { actions: ["pegar-item"], reason: "cinto para arma" }, { type: "draw-pair", indexes: [w.index, w.ops.pairWith] }));
    }
  }
  const reload = w.ops.reload;
  if (reload && w.ammo && w.ammo.loaded < w.ammo.capacity) {
    const ammo = w.ops.ammo;
    if (ammo.length === 0) out.push(button("Recarregar", reload, { type: "reload", index: w.index }, "Sem munição que sirva no inventário."));
    else if (ammo.length === 1) out.push(button("Recarregar", reload, { type: "reload", index: w.index }));
    else for (const a of ammo) out.push(button(`Recarregar com ${a.name} (${a.rounds})`, reload, { type: "reload", index: w.index, ammo: a.key }));
  }
  return out;
}
