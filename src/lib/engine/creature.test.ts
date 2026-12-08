import { describe, expect, it } from "vitest";
import { creatureDamage, creatureLabel, healBy } from "./creature";

describe("instância de criatura (Bestiário)", () => {
  it("nome: o do catálogo com o número da instância", () => {
    expect(creatureLabel("Thrullg", 2)).toBe("Thrullg #2");
  });

  it("vitalidade simples: dano entre 0 e o valor; debilitado ao chegar no valor", () => {
    const v = { type: "valor", value: 6 } as const;
    expect(creatureDamage(v, { damage: 9 })).toEqual({ state: { damage: 6 }, debilitated: true, weakened: [] });
    expect(creatureDamage(v, { damage: -2 })).toEqual({ state: { damage: 0 }, debilitated: false, weakened: [] });
    expect(creatureDamage(v, { marks: [1, 1, 1, 1, 1, 1] }).state).toEqual({ damage: 0 }); // marcas não valem aqui
  });

  it("espiral vital: marcas por ramo, limitadas ao ramo (mesma divisão dos personagens)", () => {
    const v = { type: "espiral", FIS: 7, AGI: 5, INT: 3 } as const; // ramos 4/3, 3/2, 2/1
    expect(creatureDamage(v, { marks: [9, 9, 9, 9, 9, 9] })).toEqual({ state: { marks: [4, 3, 3, 2, 2, 1] }, debilitated: true, weakened: ["FIS", "AGI", "INT"] });
    expect(creatureDamage(v, { marks: [1, 0, 0, 0, 0, 0] })).toEqual({ state: { marks: [1, 0, 0, 0, 0, 0] }, debilitated: false, weakened: [] });
    expect(creatureDamage(v, { damage: 3 }).state).toEqual({ marks: [0, 0, 0, 0, 0, 0] }); // dano simples não vale aqui
  });

  it("contador de vitalidade simples: + cura (menos dano), − fere (mais dano); nunca abaixo de 0 nem acima do máximo", () => {
    // healBy(máximo, dano atual, pontos) devolve o novo dano; os PV mostrados são máximo − dano
    expect(healBy(7, 2, 1)).toBe(1); // "+": 5/7 → 6/7
    expect(healBy(7, 2, -1)).toBe(3); // "−": 5/7 → 4/7
    expect(healBy(7, 0, 1)).toBe(0); // já cheio: continua 7/7
    expect(healBy(7, 7, -1)).toBe(7); // já em 0 PV: continua 0/7
    expect(healBy(7, 9, 1)).toBe(6); // dano acima do máximo (valor velho) é preso ao limite antes
  });

  it("aspecto enfraquecido (p. 212): cada aspecto zerado sozinho; debilitado só com os três", () => {
    const v = { type: "espiral", FIS: 7, AGI: 5, INT: 3 } as const; // ramos 4/3, 3/2, 2/1
    expect(creatureDamage(v, { marks: [4, 3, 0, 0, 0, 0] })).toMatchObject({ debilitated: false, weakened: ["FIS"] });
    expect(creatureDamage(v, { marks: [0, 0, 0, 0, 2, 1] })).toMatchObject({ debilitated: false, weakened: ["INT"] });
    expect(creatureDamage(v, { marks: [4, 2, 3, 2, 2, 1] })).toMatchObject({ debilitated: false, weakened: ["AGI", "INT"] }); // Físico com 1
  });
});
