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
});
