// Rodadas e iniciativa (livro, pp. 197-198): cada um rola 2d6 + Iniciativa no início da batalha; empate rola de novo;
// a ordem é fixa, do maior para o menor; quem entra no meio rola no início da rodada seguinte e é inserido.
import { rollDice, type RandomSource } from "./dice";

export type Initiative = { characterId: string; name: string; rolls: number[]; bonus: number; total: number };
export type CombatState = { round: number; turn: number; order: Initiative[] };

/** Chave de uma entrada da iniciativa. Hoje só personagens; criaturas entram na fatia 1b. */
export type EntryKey = { tipo: "personagem" | "criatura"; id: string };
/**
 * A vez como o usuário a vê na tela: a rodada e quem tem a vez. Não é o índice: se o da vez sai do mapa, a próxima
 * vez pode cair no mesmo índice da mesma rodada, e seria confundida com a anterior.
 */
export type SeenTurn = { round: number; entry: EntryKey };

const entryKey = (i: Initiative): EntryKey => ({ tipo: "personagem", id: i.characterId });

/** A vez atual do combate (null se a ordem está vazia). */
export function seenTurn(state: CombatState): SeenTurn | null {
  const current = state.order[state.turn];
  return current ? { round: state.round, entry: entryKey(current) } : null;
}

/** O combate ainda está na vez que o usuário via? (Encerrar turno ou combate só vale para ela.) */
export function isSeenTurn(state: CombatState, seen: SeenTurn) {
  const now = seenTurn(state);
  return !!now && now.round === seen.round && now.entry.tipo === seen.entry.tipo && now.entry.id === seen.entry.id;
}

/** Rola a iniciativa de todos; empatados rolam de novo até desempatar. Devolve em ordem (maior primeiro). */
export function rollInitiative(entries: { characterId: string; name: string; bonus: number }[], random?: RandomSource): Initiative[] {
  const roll = (e: (typeof entries)[number]): Initiative => {
    const r = rollDice({ sides: 6, count: 2 }, random);
    return { ...e, rolls: r.rolls, total: r.total + e.bonus };
  };
  let result = entries.map(roll);
  for (let guard = 0; guard < 50; guard++) {
    const counts = new Map<number, number>();
    for (const i of result) counts.set(i.total, (counts.get(i.total) ?? 0) + 1);
    if ([...counts.values()].every((n) => n === 1)) break;
    result = result.map((i) => ((counts.get(i.total) ?? 0) > 1 ? roll(i) : i));
  }
  return result.sort((a, b) => b.total - a.total);
}

/** Insere quem entrou no meio, cada um na posição do seu total (a ordem dos demais não muda). */
function insert(order: Initiative[], joining: Initiative[]) {
  const out = [...order];
  for (const j of joining) {
    const at = out.findIndex((i) => i.total < j.total);
    out.splice(at === -1 ? out.length : at, 0, j);
  }
  return out;
}

/**
 * Passa para o próximo turno. `onMap`: quem ainda está no mapa (quem saiu deixa a ordem). Ao virar a rodada, entra
 * quem chegou no meio (`joining`, já rolado).
 */
export function nextTurn(state: CombatState, onMap: Set<string>, joining: Initiative[]): CombatState {
  const order = state.order.filter((i) => onMap.has(i.characterId));
  // O próximo é o primeiro da ordem antiga, depois do da vez, que continua no mapa: na ordem nova, a posição dele é
  // quantos dos que ficaram estavam até a vez (inclusive). Vale também quando o da vez saiu do mapa.
  const next = state.order.slice(0, state.turn + 1).filter((i) => onMap.has(i.characterId)).length;
  if (next < order.length) return { round: state.round, turn: next, order };
  return { round: state.round + 1, turn: 0, order: insert(order, joining) };
}

/** Encerrar este turno vira a rodada? (Quem chegou no meio só rola iniciativa quando vira.) */
export function endsRound(state: CombatState, onMap: Set<string>) {
  return nextTurn(state, onMap, []).round > state.round;
}
