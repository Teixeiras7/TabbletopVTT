import { describe, expect, it } from "vitest";
import { combatFor, currentEntry, endsRound, entryKey, isSeenTurn, isTurnOf, nextTurn, raceInitiativeBonus, rollInitiative, seenTurn, setTotal, type CombatState, type Initiative } from "./combat";

/** Dados viciados: devolve os valores em sequência (1d6 = floor(r * 6) + 1). */
const dice = (...faces: number[]) => {
  let i = 0;
  return () => ((faces[i++ % faces.length] ?? 1) - 1) / 6;
};

/** Entrada de personagem (ou criatura, com tipo "criatura") com o total já rolado. */
const i = (id: string, total = 10, tipo: Initiative["tipo"] = "personagem"): Initiative => ({ tipo, id, rolls: [], bonus: 0, total });
const c = (id: string, total = 10) => i(id, total, "criatura");
const keys = (s: CombatState) => s.order.map(entryKey);
const on = (...k: string[]) => new Set(k);

describe("iniciativa e rodadas (pp. 197-198)", () => {
  it("2d6 + Iniciativa, maior primeiro; empate rola de novo; personagem e criatura na mesma ordem", () => {
    const order = rollInitiative(
      [
        { tipo: "personagem", id: "a", bonus: 10 },
        { tipo: "criatura", id: "b", bonus: 10 },
      ],
      dice(3, 3, 3, 3, 6, 6, 1, 1), // empatam em 16; na nova rolagem A tira 12 e B tira 2
    );
    expect(order.map((x) => [entryKey(x), x.total])).toEqual([
      ["personagem:a", 16],
      ["criatura:b", 16],
    ]);
  });

  it("a nova rolagem só decide a ordem entre os empatados: eles não passam nem caem abaixo de quem não empatou (p. 197)", () => {
    const order = rollInitiative(
      [
        { tipo: "personagem", id: "a", bonus: 10 },
        { tipo: "personagem", id: "b", bonus: 10 },
        { tipo: "personagem", id: "c", bonus: 9 },
      ],
      dice(3, 3, 3, 3, 3, 3, 1, 1, 6, 6), // A 16, B 16, C 15; desempate: A tira 2 (abaixo de 15), B tira 12
    );
    expect(order.map((x) => [x.id, x.total, x.rolls])).toEqual([
      ["b", 16, [3, 3]],
      ["a", 16, [3, 3]],
      ["c", 15, [3, 3]], // C não rola de novo
    ]);
  });

  it("empate de novo no desempate: só os que empataram outra vez rolam", () => {
    const order = rollInitiative(
      [
        { tipo: "personagem", id: "a", bonus: 0 },
        { tipo: "personagem", id: "b", bonus: 0 },
        { tipo: "personagem", id: "c", bonus: 0 },
      ],
      dice(2, 2, 2, 2, 2, 2, 5, 5, 5, 5, 1, 1, 1, 1, 6, 6), // todos 4; desempate A 10, B 10, C 2; de novo A 2, B 12
    );
    expect(order.map((x) => x.id)).toEqual(["b", "a", "c"]);
  });

  it("o combate gravado não guarda o nome: a visão lê o nome atual pelo id", () => {
    const order = rollInitiative([{ tipo: "personagem", id: "a", bonus: 0 }], dice(3, 3));
    expect(Object.keys(order[0]!).sort()).toEqual(["bonus", "id", "rolls", "tipo", "total"]);
  });

  it("Nyss: +1 nos testes de Iniciativa (p. 110); as demais raças, nada", () => {
    expect(raceInitiativeBonus("nyss")).toBe(1);
    expect(raceInitiativeBonus("humano")).toBe(0);
    expect(raceInitiativeBonus("iosano")).toBe(0);
  });

  it("a chave junta tipo e id: personagem e criatura com o mesmo id são entradas diferentes", () => {
    expect(entryKey(i("x"))).toBe("personagem:x");
    expect(entryKey(c("x"))).toBe("criatura:x");
    const s = nextTurn({ round: 1, turn: 0, order: [i("x", 20), c("x", 10)] }, on("criatura:x"), []);
    expect(keys(s)).toEqual(["criatura:x"]); // o personagem x saiu; a criatura x ficou
  });

  it("passa os turnos, vira a rodada, insere quem chegou (personagem ou criatura) e tira quem saiu do mapa", () => {
    let s: CombatState = { round: 1, turn: 0, order: [i("a", 20), i("b", 15)] };
    const all = on("personagem:a", "personagem:b", "criatura:t");
    s = nextTurn(s, all, [c("t", 18)]);
    expect([s.round, s.turn]).toEqual([1, 1]);
    s = nextTurn(s, all, [c("t", 18)]);
    expect(s.round).toBe(2);
    expect(keys(s)).toEqual(["personagem:a", "criatura:t", "personagem:b"]); // t entra pela posição do total
    s = nextTurn({ ...s, turn: 0 }, on("personagem:a", "personagem:b"), []); // t saiu do mapa
    expect(keys(s)).toEqual(["personagem:a", "personagem:b"]);
    expect(entryKey(s.order[s.turn]!)).toBe("personagem:b");
  });

  it("N6: o da vez sai do mapa junto com outro — o próximo da ordem não perde a vez", () => {
    const s = nextTurn({ round: 1, turn: 2, order: [i("A"), i("B"), c("C"), i("D")] }, on("personagem:B", "personagem:D"), []);
    expect(keys(s)).toEqual(["personagem:B", "personagem:D"]);
    expect([s.round, entryKey(s.order[s.turn]!)]).toEqual([1, "personagem:D"]);
    const t = nextTurn({ round: 1, turn: 2, order: [i("A"), i("B"), i("C")] }, on("personagem:A", "personagem:B"), []);
    expect([t.round, entryKey(t.order[t.turn]!)]).toEqual([2, "personagem:A"]);
  });

  it("N7: quem vira o último porque os de depois saíram fecha a rodada (quem chegou no meio entra)", () => {
    const s: CombatState = { round: 1, turn: 1, order: [i("A", 20), i("B", 15), c("C", 5)] };
    const onMap = on("personagem:A", "personagem:B", "criatura:N");
    expect(endsRound(s, onMap)).toBe(true);
    const next = nextTurn(s, onMap, [c("N", 18)]);
    expect([next.round, keys(next)]).toEqual([2, ["personagem:A", "criatura:N", "personagem:B"]]);
    expect(endsRound({ ...s, turn: 0 }, onMap)).toBe(false);
  });
});

describe("Mestre ajusta a ordem (edita o total)", () => {
  const s: CombatState = { round: 2, turn: 1, order: [i("A", 20), c("T", 15), i("B", 10)] };

  it("a ordem é refeita pelo total novo e a vez continua com quem estava (não pelo índice)", () => {
    const next = setTotal(s, "personagem:B", 18)!;
    expect(keys(next)).toEqual(["personagem:A", "personagem:B", "criatura:T"]);
    expect(entryKey(next.order[next.turn]!)).toBe("criatura:T");
    expect(next.round).toBe(2);
    expect(next.order.find((x) => x.id === "B")!.total).toBe(18);
  });

  it("empate com o total editado: quem já estava na frente continua na frente", () => {
    expect(keys(setTotal(s, "personagem:B", 20)!)).toEqual(["personagem:A", "personagem:B", "criatura:T"]);
  });

  it("entrada que não está na ordem ou total fora de 0 a 99: nada muda (null)", () => {
    expect(setTotal(s, "personagem:Z", 12)).toBeNull();
    expect(setTotal(s, "personagem:A", -1)).toBeNull();
    expect(setTotal(s, "personagem:A", 100)).toBeNull();
    expect(setTotal(s, "personagem:A", 1.5)).toBeNull();
  });
});

describe("combate como o jogador vê (criatura oculta não aparece)", () => {
  const s: CombatState = { round: 1, turn: 1, order: [i("A", 20), c("oculta", 15), c("revelada", 12), i("B", 10)] };
  const visible = (e: Initiative) => e.tipo === "personagem" || e.id === "revelada";

  it("a oculta sai da ordem; na vez dela ninguém aparece como da vez, e quem já agiu continua marcado", () => {
    const view = combatFor(s, visible);
    expect(keys(view)).toEqual(["personagem:A", "criatura:revelada", "personagem:B"]);
    expect(JSON.stringify(view)).not.toContain("oculta");
    expect(view.hiddenTurn).toBe(true);
    expect(view.turn).toBe(1); // 1 visível já passou (A); ninguém da lista é o da vez
    expect(seenTurn(view)).toBeNull();
  });

  it("os nomes da visão passam pelo filtro sem mudar", () => {
    const named = { ...s, order: s.order.map((e) => ({ ...e, name: `Nome ${e.id}` })) };
    expect(combatFor(named, visible).order.map((e) => e.name)).toEqual(["Nome A", "Nome revelada", "Nome B"]);
  });

  it("na vez de quem o jogador vê, a vez aponta para a entrada certa na lista filtrada", () => {
    const view = combatFor({ ...s, turn: 2 }, visible);
    expect(view.hiddenTurn).toBeUndefined();
    expect(entryKey(view.order[view.turn]!)).toBe("criatura:revelada");
    expect(seenTurn(view)).toEqual({ round: 1, entry: { tipo: "criatura", id: "revelada" } });
  });
});

describe("turno visto (encerrar turno ou combate só vale para a vez que o usuário via)", () => {
  const s: CombatState = { round: 1, turn: 1, order: [i("A", 2), c("B", 2), i("C", 2)] };

  it("a chave da vez é a rodada e a entrada de iniciativa (tipo e id)", () => {
    expect(seenTurn(s)).toEqual({ round: 1, entry: { tipo: "criatura", id: "B" } });
    expect(seenTurn({ ...s, order: [] })).toBeNull();
  });

  it("mesma vez vale; outra rodada, outra entrada ou outro tipo não", () => {
    expect(isSeenTurn(s, { round: 1, entry: { tipo: "criatura", id: "B" } })).toBe(true);
    expect(isSeenTurn(s, { round: 2, entry: { tipo: "criatura", id: "B" } })).toBe(false);
    expect(isSeenTurn(s, { round: 1, entry: { tipo: "personagem", id: "A" } })).toBe(false);
    expect(isSeenTurn(s, { round: 1, entry: { tipo: "personagem", id: "B" } })).toBe(false);
  });

  it("o da vez sai do mapa: a próxima vez cai no mesmo índice, mas é outra vez (a chave não é o índice)", () => {
    const next = nextTurn(s, on("personagem:A", "personagem:C"), []);
    expect([next.round, next.turn]).toEqual([s.round, s.turn]);
    expect(isSeenTurn(next, seenTurn(s)!)).toBe(false);
  });
});

describe("rodada surpresa (p. 197)", () => {
  const s: CombatState = { round: 1, turn: 1, order: [i("A", 20), i("B", 10)], surprise: { side: "personagens" } };

  it("sem detecção, a rodada surpresa acaba e outra começa (a surpresa continua)", () => {
    const next = nextTurn(s, on("personagem:A", "personagem:B"), []);
    expect(next).toMatchObject({ round: 2, turn: 0, surprise: { side: "personagens" } });
  });

  it("corrigir um total e a visão do jogador não perdem a surpresa", () => {
    expect(setTotal(s, "personagem:B", 30)!.surprise).toEqual({ side: "personagens" });
    expect(combatFor(s, () => true).surprise).toEqual({ side: "personagens" });
  });
});

describe("de quem é a vez (uma conta só)", () => {
  const s: CombatState = { round: 2, turn: 1, order: [i("a", 20), c("t", 15), i("b", 10)] };

  it("a entrada da vez; nenhuma com a ordem vazia ou, na visão do jogador, na vez de uma criatura oculta", () => {
    expect(currentEntry(s)?.id).toBe("t");
    expect(currentEntry({ round: 1, turn: 0, order: [] })).toBeUndefined();
    expect(currentEntry({ ...s, hiddenTurn: true })).toBeUndefined();
  });

  it("é a vez de tal personagem ou criatura? (tipo e id juntos)", () => {
    expect(isTurnOf(s, { tipo: "criatura", id: "t" })).toBe(true);
    expect(isTurnOf(s, { tipo: "personagem", id: "t" })).toBe(false);
    expect(isTurnOf(s, { tipo: "personagem", id: "a" })).toBe(false);
    expect(isTurnOf({ ...s, hiddenTurn: true }, { tipo: "criatura", id: "t" })).toBe(false);
  });
});

describe("o estado gravado do combate só leva os campos dele", () => {
  it("passar a vez e corrigir um total não carregam campos de fora (ex.: hiddenTurn da visão do jogador); a surpresa fica", () => {
    const dirty = { round: 1, turn: 0, order: [i("a", 20), i("b", 10)], surprise: { side: "personagens" as const }, hiddenTurn: true as const, extra: 1 };
    const all = on("personagem:a", "personagem:b");
    expect(nextTurn(dirty, all, [])).toEqual({ round: 1, turn: 1, order: dirty.order, surprise: { side: "personagens" } });
    expect(Object.keys(nextTurn({ ...dirty, turn: 1 }, all, [])).sort()).toEqual(["order", "round", "surprise", "turn"]);
    expect(Object.keys(setTotal(dirty, "personagem:b", 30)!).sort()).toEqual(["order", "round", "surprise", "turn"]);
    expect(Object.keys(nextTurn({ round: 1, turn: 0, order: [i("a"), i("b", 5)] }, all, [])).sort()).toEqual(["order", "round", "turn"]);
  });
});
