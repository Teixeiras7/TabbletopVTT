// Recursos de magia (livro, pp. 224-226). Focalizador: ganha foco = ARC a cada rodada e gasta para conjurar (custo),
// ampliar (1) etc. Tecelão da vontade: ganha fadiga ao conjurar (custo) e ampliar (1); perde ARC de fadiga a cada
// rodada; acima de ARC faz teste de fadiga (2d6 >= fadiga) após cada magia; nunca passa de 2 × ARC.
// Fora do combate a rodada passa pelo botão "Nova rodada" (decisão do usuário); no combate, no início do turno.
import { rollDice, type RandomSource } from "./dice";

export type Tradition = "focalizador" | "tecelao";
export type MagicState = { focus: number; fatigue: number; /** Rodadas sem poder conjurar (exausto). */ exhausted: number };

/** Magias de tiro arcano (Mago-Pistoleiro): não gastam ação rápida (p. 226). */
export const isArcaneShot = (slug: string) => slug.startsWith("tiro-arcano-");

/** Uma rodada passou: foco volta a ARC, fadiga cai ARC, exaustão conta uma rodada. */
export function newRound(state: MagicState, arc: number): MagicState {
  return { focus: arc, fatigue: Math.max(0, state.fatigue - arc), exhausted: Math.max(0, state.exhausted - 1) };
}

/**
 * Gasta `cost` (conjurar = custo da magia; ampliar = 1). Focalizador: precisa ter o foco. Tecelão: soma fadiga até
 * 2 × ARC; acima de ARC rola o teste (2d6 >= fadiga) e, se falhar, fica exausto (não conjura na próxima rodada).
 */
export function spendMagic(tradition: Tradition, arc: number, state: MagicState, cost: number, random?: RandomSource) {
  if (state.exhausted > 0) return { ok: false as const, error: "Exausto: não pode conjurar nesta rodada." };
  if (tradition === "focalizador") {
    if (cost > state.focus) return { ok: false as const, error: `Foco insuficiente (tem ${state.focus}, precisa de ${cost}).` };
    return { ok: true as const, state: { ...state, focus: state.focus - cost }, test: null };
  }
  const fatigue = state.fatigue + cost;
  if (fatigue > 2 * arc) return { ok: false as const, error: `Passaria do limite de fadiga (${2 * arc} = 2 × ARC).` };
  if (fatigue <= arc) return { ok: true as const, state: { ...state, fatigue }, test: null };
  const roll = rollDice({ sides: 6, count: 2 }, random);
  const passed = roll.total >= fatigue;
  // Exausto: o turno acaba e não conjura na próxima rodada (2 = esta + a próxima, contando com newRound).
  return { ok: true as const, state: { ...state, fatigue, exhausted: passed ? 0 : 2 }, test: { rolls: roll.rolls, total: roll.total, fatigue, passed } };
}
