import { describe, expect, it } from "vitest";
import { INJURIES, rollInjury } from "./injury";

const dice = (...faces: number[]) => {
  let i = 0;
  return () => ((faces[i++ % faces.length] ?? 1) - 1) / 6;
};

describe("tabela de lesões (pp. 212-213)", () => {
  it("cobre de 3 a 18 sem buracos", () => {
    for (let n = 3; n <= 18; n++) expect(INJURIES.filter((i) => n >= i.min && n <= i.max)).toHaveLength(1);
  });
  it("3 = Morto; 5 pede o lado (1d6: 1-3 braço)", () => {
    expect(rollInjury(dice(1, 1, 1)).injury.name).toBe("Morto");
    const r = rollInjury(dice(1, 2, 2, 3));
    expect([r.total, r.injury.name, r.side]).toEqual([5, "Membro Quebrado", "braço"]);
  });
});
