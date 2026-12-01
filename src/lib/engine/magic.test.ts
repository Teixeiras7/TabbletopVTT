import { describe, expect, it } from "vitest";
import { isArcaneShot, newRound, spendMagic } from "./magic";

const dice = (...faces: number[]) => {
  let i = 0;
  return () => ((faces[i++ % faces.length] ?? 1) - 1) / 6;
};

describe("foco e fadiga (pp. 224-226)", () => {
  it("focalizador gasta foco; sem foco, recusa; nova rodada volta a ARC", () => {
    const s = { focus: 3, fatigue: 0, exhausted: 0 };
    const r = spendMagic("focalizador", 3, s, 2);
    expect(r.ok && r.state.focus).toBe(1);
    expect(spendMagic("focalizador", 3, { ...s, focus: 1 }, 2).ok).toBe(false);
    expect(newRound({ ...s, focus: 0 }, 3).focus).toBe(3);
  });
  it("tecelão: até ARC sem teste; acima testa 2d6 >= fadiga; nunca passa de 2 × ARC", () => {
    const s = { focus: 0, fatigue: 2, exhausted: 0 };
    expect(spendMagic("tecelao", 4, s, 2)).toMatchObject({ ok: true, test: null, state: { fatigue: 4 } });
    const fail = spendMagic("tecelao", 4, s, 3, dice(1, 2)); // fadiga 5, rola 3 → exausto
    expect(fail.ok && [fail.test?.passed, fail.state.exhausted]).toEqual([false, 2]);
    expect(spendMagic("tecelao", 4, { ...s, fatigue: 7 }, 2).ok).toBe(false); // 9 > 8
    expect(spendMagic("tecelao", 4, { ...s, exhausted: 1 }, 1).ok).toBe(false);
    expect(newRound({ focus: 0, fatigue: 5, exhausted: 2 }, 4)).toEqual({ focus: 4, fatigue: 1, exhausted: 1 });
  });
  it("tiro arcano é reconhecido pelo nome", () => {
    expect(isArcaneShot("tiro-arcano-brutal")).toBe(true);
    expect(isArcaneShot("refugio")).toBe(false);
  });
});
