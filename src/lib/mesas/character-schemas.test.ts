import { describe, expect, it } from "vitest";
import { mergeState } from "./character-schemas";

describe("mergeState (estado do personagem + mudança do servidor)", () => {
  it("estado válido: aplica a mudança por cima e tira campos que não são do estado", () => {
    expect(mergeState({ marks: [1, 0, 0, 0, 0, 0], actionsUsed: ["quick"], lixo: 1 }, { actionsUsed: [] })).toEqual({
      marks: [1, 0, 0, 0, 0, 0],
      actionsUsed: [],
    });
  });

  it("sem estado gravado: só a mudança", () => {
    expect(mergeState(null, { actionsUsed: [] })).toEqual({ actionsUsed: [] });
  });

  it("estado inválido num campo não apaga os outros (a espiral fica)", () => {
    const state = { marks: [2, 1, 0, 0, 0, 0], magic: { focus: 3, fatigue: 0, exhausted: 0 }, actionsUsed: ["voar"] };
    expect(mergeState(state, { actionsUsed: [] })).toEqual({
      marks: [2, 1, 0, 0, 0, 0],
      magic: { focus: 3, fatigue: 0, exhausted: 0 },
      actionsUsed: [],
    });
  });

  it("campo inválido que a mudança não toca continua como estava (não se perde dado)", () => {
    expect(mergeState({ marks: [1, 0, 0], actionsUsed: ["quick"] }, { actionsUsed: [] })).toEqual({ marks: [1, 0, 0], actionsUsed: [] });
  });

  it("estado que não é objeto (texto, lista, ausente): só a mudança", () => {
    for (const state of ["x", [1, 2], undefined]) expect(mergeState(state, { actionsUsed: [] })).toEqual({ actionsUsed: [] });
  });
});
