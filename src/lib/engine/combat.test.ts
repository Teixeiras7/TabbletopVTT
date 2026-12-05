import { describe, expect, it } from "vitest";
import { endsRound, isSeenTurn, nextTurn, rollInitiative, seenTurn, type CombatState } from "./combat";

/** Dados viciados: devolve os valores em sequência (1d6 = floor(r * 6) + 1). */
const dice = (...faces: number[]) => {
  let i = 0;
  return () => ((faces[i++ % faces.length] ?? 1) - 1) / 6;
};

describe("iniciativa e rodadas (pp. 197-198)", () => {
  it("2d6 + Iniciativa, maior primeiro; empate rola de novo", () => {
    const order = rollInitiative(
      [
        { characterId: "a", name: "A", bonus: 10 },
        { characterId: "b", name: "B", bonus: 10 },
      ],
      dice(3, 3, 3, 3, 6, 6, 1, 1), // empatam em 16; na nova rolagem A tira 12 e B tira 2
    );
    expect(order.map((i) => [i.characterId, i.total])).toEqual([
      ["a", 22],
      ["b", 12],
    ]);
  });

  it("passa os turnos, vira a rodada, insere quem chegou e tira quem saiu do mapa", () => {
    const i = (id: string, total: number) => ({ characterId: id, name: id, rolls: [], bonus: 0, total });
    let s: CombatState = { round: 1, turn: 0, order: [i("a", 20), i("b", 15)] };
    s = nextTurn(s, new Set(["a", "b", "c"]), [i("c", 18)]);
    expect([s.round, s.turn]).toEqual([1, 1]);
    s = nextTurn(s, new Set(["a", "b", "c"]), [i("c", 18)]);
    expect(s.round).toBe(2);
    expect(s.order.map((x) => x.characterId)).toEqual(["a", "c", "b"]); // c entra pela posição do total
    s = nextTurn({ ...s, turn: 0 }, new Set(["a", "b"]), []); // c saiu do mapa
    expect(s.order.map((x) => x.characterId)).toEqual(["a", "b"]);
    expect(s.order[s.turn]?.characterId).toBe("b");
  });

  const i = (id: string, total = 10) => ({ characterId: id, name: id, rolls: [], bonus: 0, total });
  const ids = (s: CombatState) => s.order.map((x) => x.characterId);

  it("N6: o da vez sai do mapa junto com outro — o próximo da ordem não perde a vez", () => {
    // [A,B,C,D], vez de C; saem C e A → vez de D, na mesma rodada.
    const s = nextTurn({ round: 1, turn: 2, order: [i("A"), i("B"), i("C"), i("D")] }, new Set(["B", "D"]), []);
    expect(ids(s)).toEqual(["B", "D"]);
    expect([s.round, s.order[s.turn]?.characterId]).toEqual([1, "D"]);
    // o da vez sai e ninguém depois dele ficou: vira a rodada, começa pelo primeiro
    const t = nextTurn({ round: 1, turn: 2, order: [i("A"), i("B"), i("C")] }, new Set(["A", "B"]), []);
    expect([t.round, t.order[t.turn]?.characterId]).toEqual([2, "A"]);
  });

  it("N7: quem vira o último porque os de depois saíram fecha a rodada (quem chegou no meio entra)", () => {
    // [A,B,C], vez de B; C saiu do mapa e N chegou: B é o último de verdade.
    const s: CombatState = { round: 1, turn: 1, order: [i("A", 20), i("B", 15), i("C", 5)] };
    const onMap = new Set(["A", "B", "N"]);
    expect(endsRound(s, onMap)).toBe(true);
    const next = nextTurn(s, onMap, [i("N", 18)]);
    expect([next.round, ids(next)]).toEqual([2, ["A", "N", "B"]]);
    // no meio da rodada não fecha
    expect(endsRound({ ...s, turn: 0 }, onMap)).toBe(false);
  });
});

describe("turno visto (encerrar turno ou combate só vale para a vez que o usuário via)", () => {
  const entry = (id: string) => ({ characterId: id, name: id, rolls: [1, 1], bonus: 0, total: 2 });
  const s: CombatState = { round: 1, turn: 1, order: [entry("A"), entry("B"), entry("C")] };

  it("a chave da vez é a rodada e a entrada de iniciativa (tipo e id)", () => {
    expect(seenTurn(s)).toEqual({ round: 1, entry: { tipo: "personagem", id: "B" } });
    expect(seenTurn({ ...s, order: [] })).toBeNull();
  });

  it("mesma vez vale; outra rodada ou outra entrada não", () => {
    expect(isSeenTurn(s, { round: 1, entry: { tipo: "personagem", id: "B" } })).toBe(true);
    expect(isSeenTurn(s, { round: 2, entry: { tipo: "personagem", id: "B" } })).toBe(false);
    expect(isSeenTurn(s, { round: 1, entry: { tipo: "personagem", id: "A" } })).toBe(false);
    expect(isSeenTurn(s, { round: 1, entry: { tipo: "criatura", id: "B" } })).toBe(false);
  });

  it("o da vez sai do mapa: a próxima vez cai no mesmo índice, mas é outra vez (a chave não é o índice)", () => {
    const next = nextTurn(s, new Set(["A", "C"]), []);
    expect([next.round, next.turn]).toEqual([s.round, s.turn]); // mesmo índice, mesma rodada
    expect(isSeenTurn(next, seenTurn(s)!)).toBe(false);
  });
});
