import { describe, expect, it } from "vitest";
import type { ActionRow } from "@/lib/engine/character";
import { EMPTY_EQUIPMENT, type Equipment, type WeaponOps } from "@/lib/engine/equipment";
import { costText, handsText, inventoryControls, spendGate, weaponControls, type EquipCtx, type WeaponCard } from "./equip-view";

const row = (slug: string, cost: ActionRow["cost"], extra = 0): ActionRow => ({ slug, name: slug, cost, effectiveCost: cost, extra, note: null, reason: null });
const ROWS = [row("pegar-item", "quick"), row("guardar-item", "quick"), row("recarregar", "quick"), row("recarregar-besta", "full")];
const out: EquipCtx = { inCombat: false, myTurn: false, isMaster: false, actionsUsed: [], actions: ROWS };
const turn: EquipCtx = { ...out, inCombat: true, myTurn: true };
const waiting: EquipCtx = { ...out, inCombat: true, myTurn: false };
const eq = (p: Partial<Equipment>): Equipment => ({ ...EMPTY_EQUIPMENT, ...p });
const DRAW = { actions: ["pegar-item"], reason: null };

describe("custo escrito no botão", () => {
  it("fora de combate não gasta ação; em combate conta as rápidas e diz o motivo do desconto", () => {
    expect(costText(DRAW, out)).toBe("fora de combate, sem ação");
    expect(costText(DRAW, turn)).toBe("1 ação rápida");
    expect(costText({ actions: ["pegar-item", "recarregar"], reason: null }, turn)).toBe("2 ações rápidas");
    expect(costText({ actions: ["recarregar"], reason: "aljava" }, turn)).toBe("1 ação rápida (aljava)");
    expect(costText({ actions: ["recarregar-besta"], reason: null }, turn)).toBe("ação completa");
    expect(costText({ actions: [], reason: "coldre de pulso" }, turn)).toBe("sem ação (coldre de pulso)");
  });

  it("ação extra de habilidade aparece como extra; o Mestre fora da vez não gasta ação", () => {
    const quickReload = { ...turn, actions: [...ROWS.filter((r) => r.slug !== "recarregar"), { ...row("recarregar", "quick", 1), name: "Recarregar arma" }] };
    expect(costText({ actions: ["recarregar"], reason: null }, quickReload)).toBe("ação extra de Recarregar arma");
    expect(costText(DRAW, { ...waiting, isMaster: true })).toBe("fora da vez, sem gastar ação");
  });
});

describe("motivo do botão indisponível", () => {
  it("jogador fora da vez; sem ação sobrando; Mestre sempre pode", () => {
    expect(spendGate(DRAW, waiting)).toBe("Em combate, só na vez do personagem.");
    expect(spendGate(DRAW, { ...turn, actionsUsed: ["quick", "quick"] })).toBe("Sem ação sobrando neste turno para isso.");
    expect(spendGate({ actions: [], reason: "lâmina" }, { ...turn, actionsUsed: ["full"] })).toBeNull();
    expect(spendGate(DRAW, { ...waiting, isMaster: true })).toBeNull();
    expect(spendGate(DRAW, out)).toBeNull();
  });
});

describe("aba Equipamentos: selo e botões por item", () => {
  it("item equipável: Equipar; equipado mostra o selo; várias cópias mostram quantas", () => {
    expect(inventoryControls({ key: "pistola", qty: 1, equip: "item" }, eq({}), out)).toEqual({
      badge: null,
      buttons: [{ label: "Equipar", cost: null, op: { type: "equip", key: "pistola" }, unavailable: null }],
    });
    const one = inventoryControls({ key: "pistola", qty: 1, equip: "item" }, eq({ items: [{ key: "pistola" }] }), out);
    expect(one.badge).toBe("Equipado");
    expect(one.buttons.map((b) => [b.label, b.unavailable])).toEqual([
      ["Equipar", "Todas as cópias já estão equipadas."],
      ["Desequipar", null],
    ]);
    expect(one.buttons[1]!.op).toEqual({ type: "unequip", index: 0 });
    expect(inventoryControls({ key: "pistola", qty: 3, equip: "item" }, eq({ items: [{ key: "adaga" }, { key: "pistola" }] }), out).badge).toBe("1 de 3 equipados");
  });

  it("Desequipar tira primeiro uma cópia guardada, não a que está na mão", () => {
    const e = eq({ items: [{ key: "pistola", hand: "main" }, { key: "pistola" }] });
    expect(inventoryControls({ key: "pistola", qty: 2, equip: "item" }, e, out).buttons[1]!.op).toEqual({ type: "unequip", index: 1 });
  });

  it("armadura: Vestir; vestida mostra o selo e Tirar; outra vestida dá o motivo", () => {
    expect(inventoryControls({ key: "cota-de-malha", qty: 1, equip: "armor" }, eq({}), out).buttons).toEqual([
      { label: "Vestir", cost: null, op: { type: "wear", key: "cota-de-malha" }, unavailable: null },
    ]);
    const worn = inventoryControls({ key: "cota-de-malha", qty: 1, equip: "armor" }, eq({ armor: "cota-de-malha" }), out);
    expect(worn.badge).toBe("Vestida");
    expect(worn.buttons).toEqual([{ label: "Tirar", cost: null, op: { type: "unwear" }, unavailable: null }]);
    expect(inventoryControls({ key: "cota-de-malha", qty: 1, equip: "armor" }, eq({ armor: "armadura-de-couro" }), out).buttons[0]!.unavailable).toBe("Tire a armadura vestida antes.");
  });

  it("em combate, o jogador não equipa nem veste (motivo escrito); o Mestre sim; item comum não tem botão", () => {
    const pistol = inventoryControls({ key: "pistola", qty: 1, equip: "item" }, eq({}), turn).buttons[0]!;
    expect(pistol.unavailable).toBe("Em combate, só o Mestre equipa ou tira um item; o jogador saca e guarda.");
    expect(inventoryControls({ key: "cota-de-malha", qty: 1, equip: "armor" }, eq({}), turn).buttons[0]!.unavailable).toBe("Em combate, só o Mestre veste ou tira armadura.");
    expect(inventoryControls({ key: "pistola", qty: 1, equip: "item" }, eq({}), { ...turn, isMaster: true }).buttons[0]!.unavailable).toBeNull();
    expect(inventoryControls({ key: "corda", qty: 1, equip: null }, eq({}), out)).toEqual({ badge: null, buttons: [] });
  });
});

describe("aba Combate: botões da arma", () => {
  const ops = (p: Partial<WeaponOps> = {}): WeaponOps => ({
    hands: 1,
    draw: DRAW,
    stow: { actions: ["guardar-item"], reason: null },
    reload: null,
    ammo: [],
    pairWith: null,
    ...p,
  });
  const card = (p: Partial<WeaponCard> = {}): WeaponCard => ({ index: 0, name: "Pistola", inHand: null, ammo: null, ops: ops(), ...p });

  it("guardada: Sacar na mão livre (principal primeiro; duas mãos se a arma pede); mãos cheias dão o motivo", () => {
    expect(weaponControls(card(), eq({ items: [{ key: "pistola" }] }), turn)).toEqual([
      { label: "Sacar", cost: "1 ação rápida", op: { type: "draw", index: 0, hand: "main" }, unavailable: null },
    ]);
    const mainBusy = eq({ items: [{ key: "pistola" }, { key: "espada", hand: "main" }] });
    expect(weaponControls(card(), mainBusy, out)[0]!.op).toEqual({ type: "draw", index: 0, hand: "off" });
    expect(weaponControls(card({ ops: ops({ hands: 2 }) }), eq({ items: [{ key: "fuzil" }] }), out)[0]!.op).toEqual({ type: "draw", index: 0, hand: "both" });
    const full = eq({ items: [{ key: "pistola" }, { key: "montante", hand: "both" }] });
    expect(weaponControls(card(), full, out)[0]!.unavailable).toBe("Mãos ocupadas: guarde algo antes.");
    expect(weaponControls(card({ ops: ops({ hands: 2 }) }), eq({ items: [{ key: "fuzil" }, { key: "adaga", hand: "off" }] }), out)[0]!.unavailable).toBe("Precisa das duas mãos livres.");
  });

  it("na mão: Guardar; fora da vez, o motivo", () => {
    const e = eq({ items: [{ key: "pistola", hand: "main" }] });
    expect(weaponControls(card({ inHand: "main" }), e, waiting)).toEqual([
      { label: "Guardar", cost: "1 ação rápida", op: { type: "stow", index: 0 }, unavailable: "Em combate, só na vez do personagem." },
    ]);
  });

  it("descarregada: Recarregar; com duas munições que servem, um botão por munição; sem munição, o motivo", () => {
    const reload = { actions: ["pegar-item", "recarregar"], reason: null };
    const empty = { loaded: 0, capacity: 1, type: "leve", magazine: null };
    const e = eq({ items: [{ key: "pistola", hand: "main", loaded: 0 }] });
    const one = weaponControls(card({ inHand: "main", ammo: empty, ops: ops({ reload, ammo: [{ key: "a", name: "Papel", rounds: 5 }] }) }), e, turn);
    expect(one[1]).toEqual({ label: "Recarregar", cost: "2 ações rápidas", op: { type: "reload", index: 0 }, unavailable: null });
    const two = weaponControls(
      card({ inHand: "main", ammo: empty, ops: ops({ reload, ammo: [{ key: "a", name: "Papel", rounds: 5 }, { key: "b", name: "Metal", rounds: 3 }] }) }),
      e,
      out,
    );
    expect(two.slice(1).map((b) => [b.label, b.op])).toEqual([
      ["Recarregar com Papel (5)", { type: "reload", index: 0, ammo: "a" }],
      ["Recarregar com Metal (3)", { type: "reload", index: 0, ammo: "b" }],
    ]);
    expect(weaponControls(card({ inHand: "main", ammo: empty, ops: ops({ reload }) }), e, out)[1]!.unavailable).toBe("Sem munição que sirva no inventário.");
    expect(weaponControls(card({ inHand: "main", ammo: { ...empty, loaded: 1 }, ops: ops({ reload }) }), e, out)).toHaveLength(1); // carregada: sem Recarregar
  });

  it("cinto para arma: Sacar as duas quando a outra pistola também está guardada e as mãos livres", () => {
    const e = eq({ items: [{ key: "pistola" }, { key: "cinto-para-arma" }, { key: "pistola" }] });
    const buttons = weaponControls(card({ ops: ops({ pairWith: 2 }) }), e, turn);
    expect(buttons[1]).toEqual({ label: "Sacar as duas", cost: "1 ação rápida (cinto para arma)", op: { type: "draw-pair", indexes: [0, 2] }, unavailable: null });
  });

  it("mãos em uso: duas mãos contam 2", () => {
    expect(handsText(eq({}))).toBe("Mãos livres: 2 de 2");
    expect(handsText(eq({ items: [{ key: "pistola", hand: "main" }] }))).toBe("Mãos livres: 1 de 2");
    expect(handsText(eq({ items: [{ key: "fuzil", hand: "both" }] }))).toBe("Mãos livres: 0 de 2");
  });
});
