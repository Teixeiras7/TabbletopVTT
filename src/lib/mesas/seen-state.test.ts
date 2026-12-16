import { describe, expect, it } from "vitest";
import { matchesSeen, seenOf } from "./seen-state";

const now = { magic: { focus: 3, fatigue: 0, exhausted: 0 }, actionsUsed: ["quick" as const] };

describe("estado visto da ficha (ação que gasta recurso só vale sobre o que a tela mostrava)", () => {
  it("igual nas partes pedidas: vale", () => {
    expect(matchesSeen(now, { magic: { focus: 3, fatigue: 0, exhausted: 0 } }, ["magic"])).toBe(true);
    expect(matchesSeen(now, now, ["magic", "actionsUsed"])).toBe(true);
  });

  it("parte pedida diferente, ou não mandada: não vale", () => {
    expect(matchesSeen(now, { magic: { focus: 2, fatigue: 0, exhausted: 0 } }, ["magic"])).toBe(false);
    expect(matchesSeen(now, { magic: now.magic, actionsUsed: [] }, ["magic", "actionsUsed"])).toBe(false);
    expect(matchesSeen(now, { magic: now.magic }, ["magic", "actionsUsed"])).toBe(false);
  });

  it("parte que a ação não usa não conta (ex.: marca de dano esperando gravação não atrapalha conjurar)", () => {
    expect(matchesSeen(now, { magic: now.magic, actionsUsed: ["full"] }, ["magic"])).toBe(true);
  });

  it("seenOf pega da tela só o que conta (sem tradição, ARC etc.)", () => {
    const view = { magic: { focus: 1, fatigue: 2, exhausted: 0, tradition: "focalizador" as const, arc: 3 }, actionsUsed: ["attack" as const] };
    expect(seenOf(view)).toEqual({ magic: { focus: 1, fatigue: 2, exhausted: 0 }, actionsUsed: ["attack"] });
    expect(seenOf({ magic: null, actionsUsed: [] })).toEqual({ actionsUsed: [] });
  });

  it("equipamento: a ordem das chaves não importa; outra mão, outra carga, outra ordem ou parte ausente, sim", () => {
    const eq = { armor: null, items: [{ key: "pistola", hand: "main" as const, loaded: 1 }, { key: "adaga" }], loose: { a: 2, b: 3 } };
    const same = { loose: { b: 3, a: 2 }, items: [{ loaded: 1, hand: "main" as const, key: "pistola" }, { key: "adaga" }], armor: null };
    expect(matchesSeen({ equipment: eq }, { equipment: same }, ["equipment"])).toBe(true);
    const off = { ...eq, items: [{ key: "pistola", hand: "off" as const, loaded: 1 }, { key: "adaga" }] };
    expect(matchesSeen({ equipment: eq }, { equipment: off }, ["equipment"])).toBe(false);
    expect(matchesSeen({ equipment: eq }, { equipment: { ...eq, items: [...eq.items].reverse() } }, ["equipment"])).toBe(false);
    expect(matchesSeen({ equipment: eq }, { equipment: { ...eq, loose: { a: 1, b: 3 } } }, ["equipment"])).toBe(false);
    expect(matchesSeen({ equipment: eq }, {}, ["equipment"])).toBe(false);
    expect(matchesSeen({}, { equipment: eq }, ["equipment"])).toBe(false);
    expect(seenOf({ magic: null, actionsUsed: [], equipped: eq })).toEqual({ actionsUsed: [], equipment: eq });
  });
});
