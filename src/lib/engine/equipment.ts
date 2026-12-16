// Equipamento do personagem: o que está vestido, carregado e na mão, e as ações de sacar, guardar e recarregar.
// Funções puras: o servidor lê o estado gravado (`personagens.equipamento`), aplica a operação aqui e grava o
// resultado. Custos em ações só valem em combate (o servidor decide); fora de combate tudo é livre, mas valida igual.
// Livro: ações rápidas e recarga (p. 201), armaduras (pp. 245-246), armas (pp. 247-263), acessórios (pp. 264-265).
import { z } from "zod";
import type { Attribute, Equipment as CatalogItem, WeaponMode } from "@/lib/catalog/schemas";
import type { InventoryItem } from "@/lib/db/schema";
import type { CharacterSheet, DerivedKey } from "./character";
import { isCatalogItem } from "./inventory";

export type Hand = "main" | "off" | "both";
const handSchema = z.enum(["main", "off", "both"]);
export const equipmentStateSchema = z
  .object({
    armor: z.string().max(80).nullable().default(null),
    /** Um registro por cópia física: duas pistolas iguais são dois registros, cada uma com sua mão e sua carga. */
    items: z.array(z.object({ key: z.string().max(80), hand: handSchema.optional(), loaded: z.number().int().min(0).max(99).optional() }).strict()).max(60).default([]),
    /** Tiros soltos de um pacote de munição aberto, por item de munição. */
    loose: z
      .record(z.string().max(80), z.number().int().min(1).max(99))
      .refine((o) => Object.keys(o).length <= 20, "Munição solta demais.")
      .default({}),
  })
  .strict();
export type Equipment = z.infer<typeof equipmentStateSchema>;
export type EquipEntry = Equipment["items"][number];
export const EMPTY_EQUIPMENT: Equipment = { armor: null, items: [], loose: {} };

type Items = Map<string, CatalogItem>;
const statsOf = (items: Items, key: string) => items.get(key)?.stats ?? null;
const nameOf = (items: Items, key: string) => items.get(key)?.name ?? key;
const owned = (inventory: InventoryItem[], key: string) => inventory.find((i) => isCatalogItem(i) && i.id === key)?.qty ?? 0;
/** Pode ser equipado: arma, escudo, acessório de combate ou item com regra de uso (avental). Armadura vai em `armor`. */
const equipable = (items: Items, key: string) => {
  const s = statsOf(items, key);
  return !!s && !!(s.weapon || s.shield || s.gear || s.noArmor);
};
/** Como o item entra no equipamento: armadura (veste), item (equipa) ou nada. */
export const equipKind = (items: Items, key: string): "armor" | "item" | null => (statsOf(items, key)?.armor ? "armor" : equipable(items, key) ? "item" : null);
const handsUsed = (h: Hand | undefined) => (h === "both" ? 2 : h ? 1 : 0);

/**
 * Lê o equipamento gravado e corta o que não vale mais: item que saiu do inventário (venda, quantidade), cópias além da
 * quantidade possuída, armadura que não está no inventário. Assim a Loja e a edição do inventário não precisam mexer aqui.
 * Corrige registro por registro (um campo estragado não apaga o resto): carga acima da capacidade vira a capacidade,
 * mão inválida ou repetida volta a "guardado", avental junto com armadura sai. Só a FOR mínima fica para a validação.
 */
export function readEquipment(raw: unknown, inventory: InventoryItem[], items: Items): Equipment {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // Na leitura a carga vem sem teto (é cortada pela capacidade abaixo); o schema de gravação mantém o teto.
  const entrySchema = equipmentStateSchema.shape.items.unwrap().element.extend({ loaded: z.number().int().min(0).optional() });
  const armorKey = typeof obj.armor === "string" ? obj.armor : null;
  const armor = armorKey && statsOf(items, armorKey)?.armor && owned(inventory, armorKey) > 0 ? armorKey : null;
  const count = new Map<string, number>();
  const sides = new Set<"main" | "off">();
  const kept: EquipEntry[] = [];
  for (const rawEntry of Array.isArray(obj.items) ? obj.items.slice(0, 60) : []) {
    const parsed = entrySchema.safeParse(rawEntry);
    if (!parsed.success) continue;
    const it = { ...parsed.data };
    const s = statsOf(items, it.key);
    const n = (count.get(it.key) ?? 0) + 1;
    count.set(it.key, n);
    if (!equipable(items, it.key) || n > owned(inventory, it.key) || (armor && s?.noArmor)) continue;
    const cap = s?.weapon?.find((m) => m.ammo)?.ammo?.capacity;
    if (it.loaded !== undefined) {
      if (cap === undefined) delete it.loaded;
      else it.loaded = Math.min(it.loaded, cap);
    }
    if (it.hand) {
      const hands = s?.weapon?.[0]?.hands ?? (s?.shield ? 1 : null);
      const need: ("main" | "off")[] = it.hand === "both" ? ["main", "off"] : [it.hand];
      const fits = hands !== null && (it.hand === "both" ? hands !== 1 : hands !== 2) && need.every((h) => !sides.has(h));
      if (fits) need.forEach((h) => sides.add(h));
      else delete it.hand;
    }
    kept.push(it);
  }
  const looseRaw = obj.loose && typeof obj.loose === "object" ? (obj.loose as Record<string, unknown>) : {};
  const loose = Object.fromEntries(
    Object.entries(looseRaw).filter(
      (pair): pair is [string, number] => Number.isInteger(pair[1]) && (pair[1] as number) > 0 && (pair[1] as number) <= (statsOf(items, pair[0])?.ammo?.rounds ?? 0),
    ),
  );
  return { armor, items: kept, loose };
}

/** Confere as regras do equipamento; devolve o motivo da recusa (ou null). */
export function validateEquipment(e: Equipment, inventory: InventoryItem[], items: Items, sheet: CharacterSheet): string | null {
  if (e.armor) {
    if (!statsOf(items, e.armor)?.armor) return `${nameOf(items, e.armor)} não é uma armadura.`;
    if (owned(inventory, e.armor) < 1) return `Você não tem ${nameOf(items, e.armor)}.`;
    const apron = e.items.find((it) => statsOf(items, it.key)?.noArmor);
    if (apron) return `${nameOf(items, apron.key)} não pode ser usado com armadura.`;
  }
  const count = new Map<string, number>();
  for (const it of e.items) {
    const name = nameOf(items, it.key);
    if (!equipable(items, it.key)) return `Não dá para equipar ${name}.`;
    const n = (count.get(it.key) ?? 0) + 1;
    count.set(it.key, n);
    if (n > owned(inventory, it.key)) return `Você não tem outro ${name}.`;
  }
  const inHand = e.items.filter((it) => it.hand);
  if (inHand.reduce((n, it) => n + handsUsed(it.hand), 0) > 2) return "Mãos ocupadas: guarde algo antes.";
  for (const side of ["main", "off"] as const) {
    if (inHand.filter((it) => it.hand === side || it.hand === "both").length > 1) return "Já há algo nessa mão.";
  }
  const FOR = sheet.attributes.FOR ?? 0;
  for (const it of inHand) {
    const s = statsOf(items, it.key)!;
    const name = nameOf(items, it.key);
    if (!s.weapon && !s.shield) return `${name} não vai na mão.`;
    const w = s.weapon?.[0];
    if (!w) continue;
    if (w.hands === 2 && it.hand !== "both") return `${name} exige as duas mãos.`;
    if (w.hands === 1 && it.hand === "both") return `${name} se usa com uma mão.`;
    if (w.strengthMin && FOR < w.strengthMin) return `${name} exige FOR ${w.strengthMin}.`;
    if (w.strengthMinOneHand && it.hand !== "both" && FOR < w.strengthMinOneHand) return `${name} com uma mão exige FOR ${w.strengthMinOneHand}.`;
  }
  for (const it of e.items) {
    const cap = statsOf(items, it.key)?.weapon?.find((m) => m.ammo)?.ammo?.capacity;
    if (it.loaded !== undefined && (cap === undefined || it.loaded > cap)) return `${nameOf(items, it.key)}: munição demais.`;
  }
  return null;
}

// ---------- números da ficha ----------

/** Modificadores da armadura vestida. Suportar Carga reduz as penalidades de VEL e DEF em 1, até 0 (p. 164, qualquer armadura). */
export function armorEffects(e: Equipment, items: Items, sturdy: boolean) {
  const a = e.armor ? statsOf(items, e.armor)?.armor : null;
  if (!a || !e.armor) return null;
  const ease = (v: number) => (sturdy && v < 0 ? Math.min(0, v + 1) : v);
  return { name: nameOf(items, e.armor), vel: ease(a.vel), def: ease(a.def), arm: a.arm };
}

/**
 * Leitura literal (a confirmar): o modificador de VEL da armadura muda o atributo VEL (p. 245), então a DEF e a
 * Iniciativa, que somam VEL (p. 103), acompanham. Trocar a leitura = mudar só esta lista.
 */
const ARMOR_VEL_AFFECTS: DerivedKey[] = ["speed", "defense", "initiative"];

/** Ficha com a armadura somada (ARM, DEF, VEL e o que soma VEL). O escudo fica à parte (`shieldBonus`). */
export function applyEquipment(sheet: CharacterSheet, e: Equipment, items: Items): CharacterSheet {
  const a = armorEffects(e, items, sheet.abilities.some((x) => x.slug === "suportar-carga"));
  if (!a) return sheet;
  const parts = Object.fromEntries(Object.entries(sheet.derivedParts).map(([k, p]) => [k, [...p]])) as CharacterSheet["derivedParts"];
  if (a.vel) for (const k of ARMOR_VEL_AFFECTS) parts[k].push({ label: `${a.name} (VEL)`, value: a.vel });
  if (a.def) parts.defense.push({ label: a.name, value: a.def });
  parts.armor.push({ label: a.name, value: a.arm });
  const derived = Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.reduce((n, x) => n + x.value, 0)])) as CharacterSheet["derived"];
  return { ...sheet, derivedParts: parts, derived };
}

/** +1 ARM por nível de Escudo contra ataques do arco frontal, com um escudo na mão; não acumula com outro (p. 248). */
export function shieldBonus(e: Equipment, items: Items, shieldLevel: number) {
  return e.items.some((it) => it.hand && statsOf(items, it.key)?.shield) ? shieldLevel : 0;
}

// ---------- armas na aba Combate ----------

export type WeaponLine = {
  index: number;
  key: string;
  name: string;
  inHand: Hand | null;
  shield: boolean;
  grenade: boolean;
  modes: {
    label: string | null;
    kind: "ACO" | "ADI";
    attack: number;
    pod: number | null;
    /** Jogada de dano: POD + FOR no corpo-a-corpo (P+F) e no arremesso que soma FOR; senão o POD. */
    damage: number | null;
    reach: boolean;
    range: WeaponMode["range"] | null;
    spray: number | null;
    aoe: number | null;
  }[];
  ammo: { loaded: number; capacity: number; type: string; magazine: string | null } | null;
};

const skillLevel = (sheet: CharacterSheet, skill: string) => Math.max(0, ...sheet.skills.filter((s) => s.slug === skill).map((s) => s.level));
const pick = <T,>(v: T | [T, T], twoHands: boolean): T => (Array.isArray(v) ? v[twoHands ? 1 : 0] : v);

/** ACO = MAE + perícia + mod.; ADI = DES + perícia + mod. (arremesso: MAE), p. 104. */
export function weaponLines(e: Equipment, inventory: InventoryItem[], items: Items, sheet: CharacterSheet): WeaponLine[] {
  const attr = (a: Attribute) => sheet.attributes[a] ?? 0;
  return e.items.flatMap((it, index): WeaponLine[] => {
    const s = statsOf(items, it.key);
    if (!s?.weapon) return [];
    const twoHands = (m: WeaponMode) => m.hands === 2 || it.hand === "both";
    const ammoMode = s.weapon.find((m) => m.ammo)?.ammo;
    return [
      {
        index,
        key: it.key,
        name: nameOf(items, it.key),
        inHand: it.hand ?? null,
        shield: !!s.shield,
        grenade: !!s.grenade,
        modes: s.weapon.map((m) => {
          const two = twoHands(m);
          const pod = m.pod === null ? null : pick(m.pod, two);
          const addFor = m.mode === "melee" || m.addStrength;
          return {
            label: m.label ?? null,
            kind: m.mode === "melee" ? ("ACO" as const) : ("ADI" as const),
            attack: attr(m.mode === "ranged" ? "DES" : "MAE") + skillLevel(sheet, m.skill) + pick(m.attackMod, two),
            pod,
            damage: pod === null ? null : pod + (addFor ? attr("FOR") : 0),
            reach: m.reach === true || (m.reach === "twoHands" && it.hand === "both"),
            range: m.range ?? null,
            spray: m.spray ?? null,
            aoe: m.aoe ?? null,
          };
        }),
        // Regra da casa: arma nova (sem carga gravada) começa carregada.
        ammo: ammoMode ? { loaded: it.loaded ?? ammoMode.capacity, capacity: ammoMode.capacity, type: ammoMode.type, magazine: ammoMode.magazine ?? null } : null,
      },
    ];
  });
}

// ---------- munição ----------

/** Munição compatível: tiros = pacotes × tiros por pacote + soltos do pacote aberto. */
export function ammoFor(type: string, inventory: InventoryItem[], loose: Equipment["loose"], items: Items) {
  const keys = new Set([...inventory.filter(isCatalogItem).map((i) => i.id), ...Object.keys(loose)]);
  return [...keys].flatMap((key) => {
    const a = statsOf(items, key)?.ammo;
    if (!a || !(a.types as string[]).includes(type)) return [];
    const rounds = owned(inventory, key) * a.rounds + (loose[key] ?? 0);
    return rounds > 0 ? [{ key, name: nameOf(items, key), rounds }] : [];
  });
}

/** Tira um tiro: primeiro dos soltos; sem soltos, abre um pacote (quantidade − 1, soltos = resto do pacote). */
function takeRound(inventory: InventoryItem[], loose: Equipment["loose"], key: string, items: Items) {
  const rounds = statsOf(items, key)!.ammo!.rounds;
  const nextLoose = { ...loose };
  let nextInv = inventory;
  if ((loose[key] ?? 0) > 0) nextLoose[key] = loose[key]! - 1;
  else {
    nextInv = inventory.map((i) => (isCatalogItem(i) && i.id === key ? { ...i, qty: i.qty - 1 } : i)).filter((i) => i.qty > 0);
    nextLoose[key] = rounds - 1;
  }
  if (!nextLoose[key]) delete nextLoose[key];
  return { inventory: nextInv, loose: nextLoose };
}

// ---------- operações ----------

export type EquipOp =
  | { type: "equip"; key: string }
  | { type: "unequip"; index: number }
  | { type: "wear"; key: string }
  | { type: "unwear" }
  | { type: "draw"; index: number; hand: Hand }
  | { type: "draw-pair"; indexes: [number, number] }
  | { type: "stow"; index: number }
  | { type: "swap"; stow: number; draw: number }
  | { type: "reload"; index: number; ammo?: string };

export const equipOpSchema: z.ZodType<EquipOp> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("equip"), key: z.string().max(80) }).strict(),
  z.object({ type: z.literal("unequip"), index: z.number().int().min(0).max(59) }).strict(),
  z.object({ type: z.literal("wear"), key: z.string().max(80) }).strict(),
  z.object({ type: z.literal("unwear") }).strict(),
  z.object({ type: z.literal("draw"), index: z.number().int().min(0).max(59), hand: handSchema }).strict(),
  z.object({ type: z.literal("draw-pair"), indexes: z.tuple([z.number().int().min(0).max(59), z.number().int().min(0).max(59)]) }).strict(),
  z.object({ type: z.literal("stow"), index: z.number().int().min(0).max(59) }).strict(),
  z.object({ type: z.literal("swap"), stow: z.number().int().min(0).max(59), draw: z.number().int().min(0).max(59) }).strict(),
  z.object({ type: z.literal("reload"), index: z.number().int().min(0).max(59), ammo: z.string().max(80).optional() }).strict(),
]);

/**
 * Custo da operação em ações do catálogo (`actions.json`), na ordem em que são gastas; `[]` = sem ação. O servidor só
 * cobra em combate. `reason` = o que tirou o custo (para o cartão: "Sacar granada · 0 ações (bandoleira de granadeiro)").
 */
export type EquipCost = { actions: string[]; reason: string | null };
type Ctx = { equipment: Equipment; inventory: InventoryItem[]; items: Items; sheet: CharacterSheet };
export type EquipResult = { ok: true; equipment: Equipment; inventory: InventoryItem[]; cost: EquipCost } | { ok: false; error: string };

const FREE: EquipCost = { actions: [], reason: null };
const QUICK_DRAW: EquipCost = { actions: ["pegar-item"], reason: null };
const FIREARM_AMMO = ["leve", "pesada", "carga", "escopeta", "bala-runica"];
const QUIVER_AMMO = ["flecha", "flecha-grande", "virote"];

function hasGear(e: Equipment, items: Items, gear: string) {
  return e.items.some((it) => statsOf(items, it.key)?.gear === gear);
}
const isPistol = (items: Items, key: string) => statsOf(items, key)?.weapon?.some((m) => m.skill === "pistola") ?? false;

/** Sacar sem ação: granada na bandoleira de granadeiro, lâmina retrátil, item que cabe no coldre de pulso (p. 264). */
function drawCost(e: Equipment, items: Items, key: string): EquipCost {
  const s = statsOf(items, key);
  if (s?.grenade && hasGear(e, items, "bandoleira-de-granadeiro")) return { actions: [], reason: "bandoleira de granadeiro" };
  if (s?.drawFree) return { actions: [], reason: nameOf(items, key) };
  const holster = e.items.find((it) => statsOf(items, it.key)?.gear === "coldre-de-pulso");
  if (holster && statsOf(items, holster.key)?.fits?.includes(key)) return { actions: [], reason: "coldre de pulso" };
  return QUICK_DRAW;
}

/** Recarregar: pegar a munição é uma rápida separada, salvo aljava (flecha/virote) ou bandoleira de munição (arma de fogo), p. 201 e 264. */
function reloadCost(e: Equipment, items: Items, ammo: NonNullable<WeaponMode["ammo"]>): EquipCost {
  if (ammo.reload === "full") return { actions: ["recarregar-besta"], reason: null };
  if (FIREARM_AMMO.includes(ammo.type) && hasGear(e, items, "bandoleira-de-municao")) return { actions: ["recarregar"], reason: "bandoleira de munição" };
  if (QUIVER_AMMO.includes(ammo.type) && hasGear(e, items, "aljava")) return { actions: ["recarregar"], reason: "aljava" };
  return { actions: ["pegar-item", "recarregar"], reason: null };
}

/** O que a aba Combate mostra em cada botão da arma antes do clique: custo de sacar, guardar e recarregar, munições e o par do cinto. */
export type WeaponOps = {
  hands: WeaponMode["hands"];
  draw: EquipCost;
  stow: EquipCost;
  /** Null: a arma não usa munição. */
  reload: EquipCost | null;
  /** Munições do inventário que servem (o jogador escolhe quando houver mais de uma). */
  ammo: { key: string; name: string; rounds: number }[];
  /** Com cinto para arma: a outra pistola guardada, para sacar as duas com uma ação rápida. */
  pairWith: number | null;
};

export function weaponOps(e: Equipment, inventory: InventoryItem[], items: Items, index: number): WeaponOps {
  const it = e.items[index]!;
  const mode = statsOf(items, it.key)?.weapon?.[0];
  const ammo = statsOf(items, it.key)?.weapon?.find((m) => m.ammo)?.ammo;
  const pair = !it.hand && hasGear(e, items, "cinto-para-arma") && isPistol(items, it.key) ? e.items.findIndex((x, i) => i !== index && !x.hand && isPistol(items, x.key)) : -1;
  return {
    hands: mode?.hands ?? 1,
    draw: drawCost(e, items, it.key),
    stow: { actions: ["guardar-item"], reason: null },
    reload: ammo ? reloadCost(e, items, ammo) : null,
    ammo: ammo ? ammoFor(ammo.type, inventory, e.loose, items) : [],
    pairWith: pair === -1 ? null : pair,
  };
}

/** Aplica uma operação: devolve o estado novo (validado) e o custo, ou o motivo da recusa. */
export function applyEquipOp(ctx: Ctx, op: EquipOp): EquipResult {
  const { equipment: e, inventory, items, sheet } = ctx;
  const entry = (i: number) => e.items[i];
  const setItems = (list: EquipEntry[]) => ({ ...e, items: list });
  const done = (next: Equipment, cost: EquipCost, inv = inventory): EquipResult => {
    const error = validateEquipment(next, inv, items, sheet);
    return error ? { ok: false, error } : { ok: true, equipment: next, inventory: inv, cost };
  };
  const missing: EquipResult = { ok: false, error: "Item não está equipado." };

  switch (op.type) {
    case "equip":
      return done(setItems([...e.items, { key: op.key }]), FREE);
    case "unequip":
      return entry(op.index) ? done(setItems(e.items.filter((_, i) => i !== op.index)), FREE) : missing;
    case "wear":
      if (e.armor) return { ok: false, error: "Tire a armadura vestida antes." };
      return done({ ...e, armor: op.key }, FREE);
    case "unwear":
      return e.armor ? done({ ...e, armor: null }, FREE) : { ok: false, error: "Nenhuma armadura vestida." };
    case "draw": {
      const it = entry(op.index);
      if (!it) return missing;
      if (it.hand) return { ok: false, error: "Já está na mão." };
      return done(setItems(e.items.map((x, i) => (i === op.index ? { ...x, hand: op.hand } : x))), drawCost(e, items, it.key));
    }
    case "draw-pair": {
      const [a, b] = op.indexes;
      const pair = [entry(a), entry(b)];
      if (a === b || pair.some((x) => !x || x.hand)) return missing;
      if (!hasGear(e, items, "cinto-para-arma") || !pair.every((x) => isPistol(items, x!.key))) {
        return { ok: false, error: "Sacar duas armas de uma vez só com duas pistolas e um cinto para arma." };
      }
      return done(setItems(e.items.map((x, i) => (i === a ? { ...x, hand: "main" } : i === b ? { ...x, hand: "off" } : x))), { actions: ["pegar-item"], reason: "cinto para arma" });
    }
    case "stow": {
      const it = entry(op.index);
      if (!it?.hand) return { ok: false, error: "Não está na mão." };
      return done(setItems(e.items.map((x, i) => (i === op.index ? { key: x.key, ...(x.loaded !== undefined ? { loaded: x.loaded } : {}) } : x))), {
        actions: ["guardar-item"],
        reason: null,
      });
    }
    case "swap": {
      const out = entry(op.stow);
      const into = entry(op.draw);
      if (!out?.hand || !into || into.hand) return missing;
      if (!hasGear(e, items, "cinto-para-arma") || !isPistol(items, out.key) || !isPistol(items, into.key)) {
        return { ok: false, error: "Trocar de arma sem ação só de pistola para pistola, com um cinto para arma." };
      }
      const hand = out.hand;
      return done(
        setItems(e.items.map((x, i) => (i === op.stow ? { key: x.key, ...(x.loaded !== undefined ? { loaded: x.loaded } : {}) } : i === op.draw ? { ...x, hand } : x))),
        { actions: [], reason: "cinto para arma" },
      );
    }
    case "reload": {
      const it = entry(op.index);
      if (!it) return missing;
      const ammo = statsOf(items, it.key)?.weapon?.find((m) => m.ammo)?.ammo;
      const name = nameOf(items, it.key);
      if (!ammo) return { ok: false, error: `${name} não usa munição.` };
      const loaded = it.loaded ?? ammo.capacity;
      if (loaded >= ammo.capacity) return { ok: false, error: `${name} já está carregada.` };
      const options = ammoFor(ammo.type, inventory, e.loose, items);
      if (options.length === 0) return { ok: false, error: `Sem munição para ${name}.` };
      const chosen = op.ammo ? options.find((o) => o.key === op.ammo) : options.length === 1 ? options[0] : undefined;
      if (!chosen) return { ok: false, error: op.ammo ? "Essa munição não serve nesta arma." : "Escolha a munição." };
      const taken = takeRound(inventory, e.loose, chosen.key, items);
      const next = { ...e, loose: taken.loose, items: e.items.map((x, i) => (i === op.index ? { ...x, loaded: loaded + 1 } : x)) };
      return done(next, reloadCost(e, items, ammo), taken.inventory);
    }
  }
}
