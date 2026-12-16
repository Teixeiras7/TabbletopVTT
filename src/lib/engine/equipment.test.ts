import { describe, expect, it } from "vitest";
import { catalogFromFiles } from "@/lib/catalog/data";
import type { InventoryItem } from "@/lib/db/schema";
import type { CharacterSheet } from "./character";
import {
  EMPTY_EQUIPMENT,
  applyEquipment,
  applyEquipOp,
  armorEffects,
  ammoFor,
  readEquipment,
  shieldBonus,
  validateEquipment,
  weaponLines,
  weaponOps,
  type Equipment,
} from "./equipment";

const items = new Map(catalogFromFiles.equipment.map((e) => [e.slug, e]));
const inv = (...rows: [string, number][]): InventoryItem[] => rows.map(([id, qty]) => ({ id, qty }));
const eq = (p: Partial<Equipment>): Equipment => ({ ...EMPTY_EQUIPMENT, ...p });

/** Ficha mínima: só o que o equipamento lê. VEL 6, AGI 4, PER 4, MAE 4, DES 4, FIS 5, FOR 4. */
function sheet(opts: { FOR?: number; abilities?: string[]; skills?: [string, number][] } = {}): CharacterSheet {
  const a = { FIS: 5, VEL: 6, FOR: opts.FOR ?? 4, AGI: 4, DES: 4, MAE: 4, INT: 3, ARC: null, PER: 4 };
  const parts = {
    initiative: [{ label: "VEL", value: 6 }, { label: "MAE", value: 4 }, { label: "PER", value: 4 }],
    defense: [{ label: "VEL", value: 6 }, { label: "AGI", value: 4 }, { label: "PER", value: 4 }],
    armor: [{ label: "FIS", value: 5 }],
    willpower: [{ label: "FIS", value: 5 }, { label: "INT", value: 3 }],
    commandRange: [{ label: "INT", value: 3 }],
    speed: [{ label: "VEL", value: 6 }],
  };
  const derived = Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.reduce((n, x) => n + x.value, 0)]));
  return {
    attributes: a,
    derivedParts: parts,
    derived,
    abilities: (opts.abilities ?? []).map((slug) => ({ slug, name: slug, param: null, source: "", text: "" })),
    skills: (opts.skills ?? []).map(([slug, level]) => ({ slug, name: slug, category: "military", specialty: null, level, attribute: "", total: null })),
  } as unknown as CharacterSheet;
}

describe("armadura nos números da ficha (pp. 245-246, 343)", () => {
  it("cada armadura muda ARM, DEF e VEL pelos números do livro", () => {
    const s = applyEquipment(sheet(), eq({ armor: "armadura-completa" }), items);
    expect(s.derived.armor).toBe(5 + 8);
    expect(s.derived.speed).toBe(6 - 1);
    // Leitura literal (a confirmar): a VEL menor entra na DEF e na Iniciativa, que somam VEL.
    expect(s.derived.defense).toBe(14 - 3 - 1);
    expect(s.derived.initiative).toBe(14 - 1);
    expect(s.derivedParts.armor.map((p) => p.label)).toContain("Armadura completa");
  });

  it("sem armadura nada muda", () => {
    const base = sheet();
    expect(applyEquipment(base, EMPTY_EQUIPMENT, items).derived).toEqual(base.derived);
  });

  it("Suportar Carga reduz as penalidades de VEL e DEF em 1 de qualquer armadura, sem passar de 0 (p. 164)", () => {
    expect(armorEffects(eq({ armor: "armadura-de-lamina-tempestuosa" }), items, true)).toMatchObject({ vel: -1, def: -2, arm: 9 });
    expect(armorEffects(eq({ armor: "armadura-de-couro" }), items, true)).toMatchObject({ vel: 0, def: 0, arm: 5 });
    const s = applyEquipment(sheet({ abilities: ["suportar-carga"] }), eq({ armor: "armadura-completa" }), items);
    expect(s.derived.speed).toBe(6);
    expect(s.derived.defense).toBe(14 - 2);
  });
});

describe("validação do que está equipado", () => {
  const FOR4 = sheet();
  it("aceita duas armas de uma mão, uma em cada mão", () => {
    const e = eq({ items: [{ key: "espada", hand: "main" }, { key: "adaga", hand: "off" }] });
    expect(validateEquipment(e, inv(["espada", 1], ["adaga", 1]), items, FOR4)).toBeNull();
  });

  it("recusa arma de duas mãos com escudo na outra mão", () => {
    const e = eq({ items: [{ key: "espada-larga", hand: "both" }, { key: "escudo", hand: "off" }] });
    expect(validateEquipment(e, inv(["espada-larga", 1], ["escudo", 1]), items, FOR4)).toMatch(/mãos/i);
  });

  it("arma de duas mãos só na mão com as duas; arma de uma mão não usa as duas", () => {
    expect(validateEquipment(eq({ items: [{ key: "espada-larga", hand: "main" }] }), inv(["espada-larga", 1]), items, FOR4)).toMatch(/duas mãos/i);
    expect(validateEquipment(eq({ items: [{ key: "espada", hand: "both" }] }), inv(["espada", 1]), items, FOR4)).toMatch(/uma mão/i);
    expect(validateEquipment(eq({ items: [{ key: "lanca", hand: "both" }] }), inv(["lanca", 1]), items, FOR4)).toBeNull();
  });

  it("duas armas na mesma mão: recusado", () => {
    const e = eq({ items: [{ key: "espada", hand: "main" }, { key: "adaga", hand: "main" }] });
    expect(validateEquipment(e, inv(["espada", 1], ["adaga", 1]), items, FOR4)).toMatch(/mão/i);
  });

  it("FOR mínima: malho com FOR 4 na mão é recusado; só carregado, não", () => {
    expect(validateEquipment(eq({ items: [{ key: "malho", hand: "both" }] }), inv(["malho", 1]), items, FOR4)).toMatch(/FOR 5/);
    expect(validateEquipment(eq({ items: [{ key: "malho" }] }), inv(["malho", 1]), items, FOR4)).toBeNull();
    expect(validateEquipment(eq({ items: [{ key: "malho", hand: "both" }] }), inv(["malho", 1]), items, sheet({ FOR: 5 }))).toBeNull();
  });

  it("FOR mínima só para uma mão (lâmina de batalha caspiana)", () => {
    expect(validateEquipment(eq({ items: [{ key: "lamina-de-batalha-caspiana", hand: "main" }] }), inv(["lamina-de-batalha-caspiana", 1]), items, FOR4)).toMatch(/FOR 5/);
    expect(validateEquipment(eq({ items: [{ key: "lamina-de-batalha-caspiana", hand: "both" }] }), inv(["lamina-de-batalha-caspiana", 1]), items, FOR4)).toBeNull();
  });

  it("duas pistolas com uma só possuída: recusado", () => {
    const e = eq({ items: [{ key: "pistola" }, { key: "pistola" }] });
    expect(validateEquipment(e, inv(["pistola", 1]), items, FOR4)).toMatch(/Pistola/);
    expect(validateEquipment(e, inv(["pistola", 2]), items, FOR4)).toBeNull();
  });

  it("uma armadura só; armadura que não possui; avental de alquimista sem armadura", () => {
    expect(validateEquipment(eq({ armor: "cota-de-malha" }), inv(), items, FOR4)).toMatch(/Cota de malha/);
    expect(validateEquipment(eq({ armor: "espada" }), inv(["espada", 1]), items, FOR4)).toMatch(/armadura/i);
    const avental = eq({ armor: "cota-de-malha", items: [{ key: "avental-de-alquimista" }] });
    expect(validateEquipment(avental, inv(["cota-de-malha", 1], ["avental-de-alquimista", 1]), items, FOR4)).toMatch(/avental/i);
  });

  it("item sem uso equipado (vestuário, item de texto) e acessório na mão: recusados", () => {
    expect(validateEquipment(eq({ items: [{ key: "capa" }] }), inv(["capa", 1]), items, FOR4)).toMatch(/equipar/i);
    expect(validateEquipment(eq({ items: [{ key: "aljava", hand: "main" }] }), inv(["aljava", 1]), items, FOR4)).toMatch(/mão/i);
  });
});

describe("leitura do equipamento gravado", () => {
  it("corta o que saiu do inventário e as cópias além da quantidade", () => {
    const raw = { armor: "cota-de-malha", items: [{ key: "pistola", hand: "main" }, { key: "pistola" }, { key: "espada" }], loose: {} };
    const e = readEquipment(raw, inv(["pistola", 1]), items);
    expect(e.armor).toBeNull();
    expect(e.items).toEqual([{ key: "pistola", hand: "main" }]);
  });

  it("um registro estragado não apaga o resto; carga acima da capacidade e mão inválida são corrigidas", () => {
    const raw = {
      armor: "cota-de-malha",
      items: [{ key: "pistola", loaded: 100 }, { key: 3 }, { key: "espada", hand: "both" }, { key: "aljava", hand: "main" }, { key: "adaga", hand: "main" }, { key: "faca-de-trincheira", hand: "main" }],
      loose: { "municao-leve-revestimento-de-papel-5-tiros": 2, x: "lixo" },
    };
    const i = inv(["cota-de-malha", 1], ["pistola", 1], ["espada", 1], ["aljava", 1], ["adaga", 1], ["faca-de-trincheira", 1]);
    const e = readEquipment(raw, i, items);
    expect(e.armor).toBe("cota-de-malha");
    expect(e.items).toEqual([{ key: "pistola", loaded: 1 }, { key: "espada" }, { key: "aljava" }, { key: "adaga", hand: "main" }, { key: "faca-de-trincheira" }]);
    expect(e.loose).toEqual({ "municao-leve-revestimento-de-papel-5-tiros": 2 });
    expect(validateEquipment(e, i, items, sheet())).toBeNull();
  });

  it("avental junto com armadura: o avental sai na leitura", () => {
    const e = readEquipment({ armor: "cota-de-malha", items: [{ key: "avental-de-alquimista" }] }, inv(["cota-de-malha", 1], ["avental-de-alquimista", 1]), items);
    expect(e.items).toEqual([]);
  });

  it("valor inválido vira vazio", () => {
    expect(readEquipment("lixo", inv(), items)).toEqual(EMPTY_EQUIPMENT);
    expect(readEquipment({ items: [{ key: 3 }] }, inv(), items)).toEqual(EMPTY_EQUIPMENT);
  });
});

describe("escudo (p. 248)", () => {
  it("+1 ARM por nível de Escudo, só na mão, e não acumula com outro escudo", () => {
    expect(shieldBonus(eq({ items: [{ key: "escudo", hand: "off" }] }), items, 3)).toBe(3);
    expect(shieldBonus(eq({ items: [{ key: "escudo" }] }), items, 3)).toBe(0);
    expect(shieldBonus(eq({ items: [{ key: "escudo", hand: "off" }, { key: "escudo-de-combate", hand: "main" }] }), items, 2)).toBe(2);
  });
});

describe("linha da arma: ACO, ADI e POD (p. 104)", () => {
  const s = sheet({ FOR: 5, skills: [["arma-de-mao", 2], ["pistola", 1], ["arma-de-arremesso", 1], ["arma-grande", 1]] });

  it("corpo-a-corpo: ACO = MAE + perícia + mod.; P+F = POD + FOR", () => {
    const [line] = weaponLines(eq({ items: [{ key: "espada", hand: "main" }] }), inv(["espada", 1]), items, s);
    expect(line!.modes[0]).toMatchObject({ kind: "ACO", attack: 4 + 2 + 0, pod: 3, damage: 3 + 5 });
    expect(line!.inHand).toBe("main");
  });

  it("à distância: ADI = DES + perícia + mod.; arma nova começa carregada (regra da casa)", () => {
    const [line] = weaponLines(eq({ items: [{ key: "pistola" }] }), inv(["pistola", 1]), items, s);
    expect(line!.modes[0]).toMatchObject({ kind: "ADI", attack: 4 + 1, damage: 10, range: { effective: 8, extreme: 40 } });
    expect(line!.ammo).toMatchObject({ loaded: 1, capacity: 1, type: "leve" });
  });

  it("arremesso usa MAE e soma FOR ao POD", () => {
    const [line] = weaponLines(eq({ items: [{ key: "azagaia" }] }), inv(["azagaia", 1]), items, s);
    expect(line!.modes[0]).toMatchObject({ kind: "ADI", attack: 4 + 1, damage: 3 + 5 });
  });

  it("modificador e POD pela empunhadura (lança com duas mãos)", () => {
    const [one] = weaponLines(eq({ items: [{ key: "lanca", hand: "main" }] }), inv(["lanca", 1]), items, s);
    const [two] = weaponLines(eq({ items: [{ key: "lanca", hand: "both" }] }), inv(["lanca", 1]), items, s);
    expect(one!.modes[0]).toMatchObject({ attack: 4 + 1 - 1, damage: 4 + 5, reach: false });
    expect(two!.modes[0]).toMatchObject({ attack: 4 + 1 - 1, damage: 5 + 5, reach: true });
  });

  it("acessórios e armaduras não aparecem como arma", () => {
    expect(weaponLines(eq({ armor: "cota-de-malha", items: [{ key: "aljava" }] }), inv(["cota-de-malha", 1], ["aljava", 1]), items, s)).toEqual([]);
  });
});

describe("ações de equipamento e o custo (p. 201, 264)", () => {
  const s = sheet({ FOR: 5 });
  const run = (e: Equipment, i: InventoryItem[], op: Parameters<typeof applyEquipOp>[1]) => applyEquipOp({ equipment: e, inventory: i, items, sheet: s }, op);

  it("equipar e desequipar não custam ação (fora da economia de combate)", () => {
    const r = run(EMPTY_EQUIPMENT, inv(["espada", 1]), { type: "equip", key: "espada" });
    expect(r).toMatchObject({ ok: true, cost: { actions: [], reason: null } });
    if (!r.ok) throw new Error();
    expect(r.equipment.items).toEqual([{ key: "espada" }]);
    const back = run(r.equipment, inv(["espada", 1]), { type: "unequip", index: 0 });
    expect(back.ok && back.equipment.items).toEqual([]);
  });

  it("sacar custa uma ação rápida; guardar também", () => {
    const e = eq({ items: [{ key: "espada" }] });
    const r = run(e, inv(["espada", 1]), { type: "draw", index: 0, hand: "main" });
    expect(r).toMatchObject({ ok: true, cost: { actions: ["pegar-item"] } });
    if (!r.ok) throw new Error();
    expect(r.equipment.items[0]!.hand).toBe("main");
    expect(run(r.equipment, inv(["espada", 1]), { type: "stow", index: 0 })).toMatchObject({ ok: true, cost: { actions: ["guardar-item"] } });
  });

  it("sacar com as mãos ocupadas é recusado", () => {
    const e = eq({ items: [{ key: "espada-larga", hand: "both" }, { key: "adaga" }] });
    expect(run(e, inv(["espada-larga", 1], ["adaga", 1]), { type: "draw", index: 1, hand: "off" })).toMatchObject({ ok: false });
  });

  it("granada com bandoleira de granadeiro: sacar sem ação (p. 264); sem ela, ação rápida (p. 201)", () => {
    const i = inv(["granada-explosiva", 3], ["bandoleira-de-granadeiro", 1]);
    const com = run(eq({ items: [{ key: "granada-explosiva" }, { key: "bandoleira-de-granadeiro" }] }), i, { type: "draw", index: 0, hand: "main" });
    expect(com).toMatchObject({ ok: true, cost: { actions: [], reason: "bandoleira de granadeiro" } });
    const sem = run(eq({ items: [{ key: "granada-explosiva" }] }), i, { type: "draw", index: 0, hand: "main" });
    expect(sem).toMatchObject({ ok: true, cost: { actions: ["pegar-item"], reason: null } });
  });

  it("lâmina retrátil e coldre de pulso sacam sem ação; o coldre só com os itens dele", () => {
    expect(run(eq({ items: [{ key: "lamina-retratil" }] }), inv(["lamina-retratil", 1]), { type: "draw", index: 0, hand: "main" })).toMatchObject({
      ok: true,
      cost: { actions: [], reason: "Lâmina retrátil" },
    });
    const i = inv(["pistola-de-negociacao", 1], ["pistola", 1], ["coldre-de-pulso", 1]);
    const e = eq({ items: [{ key: "pistola-de-negociacao" }, { key: "pistola" }, { key: "coldre-de-pulso" }] });
    expect(run(e, i, { type: "draw", index: 0, hand: "main" })).toMatchObject({ ok: true, cost: { actions: [], reason: "coldre de pulso" } });
    expect(run(e, i, { type: "draw", index: 1, hand: "main" })).toMatchObject({ ok: true, cost: { actions: ["pegar-item"] } });
  });

  it("cinto para arma: trocar de pistola sem ação rápida", () => {
    const i = inv(["pistola", 2], ["cinto-para-arma", 1]);
    const e = eq({ items: [{ key: "pistola", hand: "main" }, { key: "pistola" }, { key: "cinto-para-arma" }] });
    expect(run(e, i, { type: "swap", stow: 0, draw: 1 })).toMatchObject({ ok: true, cost: { actions: [], reason: "cinto para arma" } });
    const semCinto = eq({ items: [{ key: "pistola", hand: "main" }, { key: "pistola" }] });
    expect(run(semCinto, inv(["pistola", 2]), { type: "swap", stow: 0, draw: 1 })).toMatchObject({ ok: false });
  });

  it("cinto para arma: sacar duas pistolas com uma única ação rápida", () => {
    const i = inv(["pistola", 2], ["cinto-para-arma", 1]);
    const e = eq({ items: [{ key: "pistola" }, { key: "pistola" }, { key: "cinto-para-arma" }] });
    const r = run(e, i, { type: "draw-pair", indexes: [0, 1] });
    expect(r).toMatchObject({ ok: true, cost: { actions: ["pegar-item"], reason: "cinto para arma" } });
    if (!r.ok) throw new Error();
    expect(r.equipment.items.map((x) => x.hand)).toEqual(["main", "off", undefined]);
  });
});

describe("munição e recarga (pp. 201, 254, 264)", () => {
  const s = sheet();
  const run = (e: Equipment, i: InventoryItem[], op: Parameters<typeof applyEquipOp>[1]) => applyEquipOp({ equipment: e, inventory: i, items, sheet: s }, op);
  const vazia = (key: string) => eq({ items: [{ key, hand: "main", loaded: 0 }] });

  it("recarregar sem acessório: pegar munição + recarregar (duas rápidas)", () => {
    const r = run(vazia("pistola"), inv(["pistola", 1], ["municao-leve-revestimento-de-papel-5-tiros", 1]), { type: "reload", index: 0 });
    expect(r).toMatchObject({ ok: true, cost: { actions: ["pegar-item", "recarregar"], reason: null } });
  });

  it("com bandoleira de munição (arma de fogo) ou aljava (flecha/virote): uma rápida", () => {
    const fogo = run(
      eq({ items: [{ key: "pistola", hand: "main", loaded: 0 }, { key: "bandoleira-de-municao" }] }),
      inv(["pistola", 1], ["bandoleira-de-municao", 1], ["municao-leve-revestimento-de-papel-5-tiros", 1]),
      { type: "reload", index: 0 },
    );
    expect(fogo).toMatchObject({ ok: true, cost: { actions: ["recarregar"], reason: "bandoleira de munição" } });
    const arco = run(
      eq({ items: [{ key: "arco", hand: "both", loaded: 0 }, { key: "aljava" }] }),
      inv(["arco", 1], ["aljava", 1], ["arco-ou-besta-10-flechas-ou-virotes", 1]),
      { type: "reload", index: 0 },
    );
    expect(arco).toMatchObject({ ok: true, cost: { actions: ["recarregar"], reason: "aljava" } });
    const aljavaNaPistola = run(
      eq({ items: [{ key: "pistola", hand: "main", loaded: 0 }, { key: "aljava" }] }),
      inv(["pistola", 1], ["aljava", 1], ["municao-leve-revestimento-de-papel-5-tiros", 1]),
      { type: "reload", index: 0 },
    );
    expect(aljavaNaPistola).toMatchObject({ ok: true, cost: { actions: ["pegar-item", "recarregar"] } });
  });

  it("besta: ação completa", () => {
    const r = run(vazia("besta"), inv(["besta", 1], ["arco-ou-besta-10-flechas-ou-virotes", 1]), { type: "reload", index: 0 });
    expect(r).toMatchObject({ ok: true, cost: { actions: ["recarregar-besta"] } });
  });

  it("abre um pacote quando não há balas soltas e usa as soltas antes", () => {
    const r = run(vazia("pistola"), inv(["pistola", 1], ["municao-leve-revestimento-de-papel-5-tiros", 2]), { type: "reload", index: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r.equipment.items[0]!.loaded).toBe(1);
    expect(r.inventory).toContainEqual({ id: "municao-leve-revestimento-de-papel-5-tiros", qty: 1 });
    expect(r.equipment.loose).toEqual({ "municao-leve-revestimento-de-papel-5-tiros": 4 });
    const again = run({ ...r.equipment, items: [{ key: "pistola", hand: "main", loaded: 0 }] }, r.inventory, { type: "reload", index: 0 });
    if (!again.ok) throw new Error(again.error);
    expect(again.inventory).toContainEqual({ id: "municao-leve-revestimento-de-papel-5-tiros", qty: 1 });
    expect(again.equipment.loose).toEqual({ "municao-leve-revestimento-de-papel-5-tiros": 3 });
  });

  it("último pacote aberto some do inventário; o soltos fica", () => {
    const r = run(vazia("pistola"), inv(["pistola", 1], ["municao-leve-revestimento-de-papel-5-tiros", 1]), { type: "reload", index: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r.inventory).toEqual([{ id: "pistola", qty: 1 }]);
    expect(ammoFor("leve", r.inventory, r.equipment.loose, items)).toEqual([{ key: "municao-leve-revestimento-de-papel-5-tiros", name: expect.any(String), rounds: 4 }]);
  });

  it("sem munição compatível, arma cheia ou arma sem munição: recusado", () => {
    expect(run(vazia("pistola"), inv(["pistola", 1], ["municao-pesada-revestimento-de-papel-5-tiros", 1]), { type: "reload", index: 0 })).toMatchObject({ ok: false });
    expect(run(eq({ items: [{ key: "pistola", hand: "main" }] }), inv(["pistola", 1], ["municao-leve-revestimento-de-papel-5-tiros", 1]), { type: "reload", index: 0 })).toMatchObject({ ok: false });
    expect(run(eq({ items: [{ key: "espada", hand: "main" }] }), inv(["espada", 1]), { type: "reload", index: 0 })).toMatchObject({ ok: false });
  });

  it("duas munições compatíveis: o jogador escolhe; uma só: automático", () => {
    const i = inv(["pistola", 1], ["municao-leve-revestimento-de-papel-5-tiros", 1], ["municao-leve-revestimento-de-metal-5-tiros", 1]);
    expect(run(vazia("pistola"), i, { type: "reload", index: 0 })).toMatchObject({ ok: false, error: expect.stringMatching(/escolha/i) });
    const r = run(vazia("pistola"), i, { type: "reload", index: 0, ammo: "municao-leve-revestimento-de-metal-5-tiros" });
    expect(r.ok && r.inventory).toContainEqual({ id: "municao-leve-revestimento-de-papel-5-tiros", qty: 1 });
  });

  it("disco: recarregar um cilindro por ação rápida", () => {
    const r = run(
      eq({ items: [{ key: "pistola-de-repeticao", hand: "main", loaded: 3 }, { key: "bandoleira-de-municao" }] }),
      inv(["pistola-de-repeticao", 1], ["bandoleira-de-municao", 1], ["municao-leve-revestimento-de-papel-5-tiros", 1]),
      { type: "reload", index: 0 },
    );
    expect(r.ok && r.equipment.items[0]!.loaded).toBe(4);
  });
});

describe("custos de cada botão da arma, antes do clique (aba Combate)", () => {
  const AMMO = "municao-leve-revestimento-de-papel-5-tiros";
  it("pistola guardada: sacar e guardar 1 rápida; recarregar pega a munição e recarrega; munição que serve com os tiros", () => {
    const o = weaponOps(eq({ items: [{ key: "pistola" }] }), inv(["pistola", 1], [AMMO, 2]), items, 0);
    expect(o).toEqual({
      hands: 1,
      draw: { actions: ["pegar-item"], reason: null },
      stow: { actions: ["guardar-item"], reason: null },
      reload: { actions: ["pegar-item", "recarregar"], reason: null },
      ammo: [{ key: AMMO, name: items.get(AMMO)!.name, rounds: 10 }],
      pairWith: null,
    });
  });

  it("bandoleira de munição barateia a recarga; arma sem munição não recarrega", () => {
    const e = eq({ items: [{ key: "pistola" }, { key: "bandoleira-de-municao" }, { key: "espada" }] });
    const i = inv(["pistola", 1], ["bandoleira-de-municao", 1], ["espada", 1]);
    expect(weaponOps(e, i, items, 0).reload).toEqual({ actions: ["recarregar"], reason: "bandoleira de munição" });
    expect(weaponOps(e, i, items, 2).reload).toBeNull();
  });

  it("lâmina retrátil saca sem ação; com cinto para arma, uma pistola guardada aponta a outra para sacar as duas", () => {
    expect(weaponOps(eq({ items: [{ key: "lamina-retratil" }] }), inv(["lamina-retratil", 1]), items, 0).draw).toEqual({ actions: [], reason: items.get("lamina-retratil")!.name });
    const e = eq({ items: [{ key: "pistola" }, { key: "cinto-para-arma" }, { key: "pistola" }] });
    const i = inv(["pistola", 2], ["cinto-para-arma", 1]);
    expect(weaponOps(e, i, items, 0).pairWith).toBe(2);
    expect(weaponOps(e, i, items, 2).pairWith).toBe(0);
    expect(weaponOps(eq({ ...e, items: [{ key: "pistola", hand: "main" }, { key: "cinto-para-arma" }, { key: "pistola" }] }), i, items, 2).pairWith).toBeNull();
  });
});

