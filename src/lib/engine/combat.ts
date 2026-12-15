// Rodadas e iniciativa (livro, pp. 197-198): cada um rola 2d6 + Iniciativa no início da batalha; empate rola de novo
// só para a ordem entre os empatados; a ordem é fixa, do maior para o menor; quem entra no meio rola no início da
// rodada seguinte e é inserido.
// Personagens e criaturas do Bestiário (instâncias) ficam na mesma ordem; a chave de cada entrada é tipo + id.
import { rollDice, type RandomSource } from "./dice";

type EntryKind = "personagem" | "criatura";
/** Uma entrada da iniciativa como é gravada: sem o nome (renomear não pode deixar a lista com o nome velho). */
export type Initiative = { tipo: EntryKind; id: string; rolls: number[]; bonus: number; total: number };
/** A entrada na tela: com o nome atual, lido pelo id no `sceneView`. */
export type NamedInitiative = Initiative & { name: string };
/** Quem embosca na rodada surpresa (p. 197): os personagens dos jogadores ou as criaturas do Mestre. */
export type AmbushSide = "personagens" | "criaturas";
/**
 * `surprise`: rodada surpresa em andamento (só o lado emboscador está na ordem; sem detecção, outra rodada surpresa
 * começa; "Detectados" rola a iniciativa de todos e começa a batalha).
 * `hiddenTurn`: só na visão do jogador (combatFor), quando a vez é de uma criatura oculta; aí `turn` conta quantos da
 * lista já agiram nesta rodada e nenhum deles é o da vez.
 */
export type CombatState<E extends Initiative = Initiative> = { round: number; turn: number; order: E[]; surprise?: { side: AmbushSide }; hiddenTurn?: true };
/** O combate na tela (`sceneView`): as entradas com o nome atual. */
export type CombatView = CombatState<NamedInitiative>;

/** Chave de uma entrada da iniciativa. */
type EntryKey = { tipo: EntryKind; id: string };
/**
 * A vez como o usuário a vê na tela: a rodada e quem tem a vez. Não é o índice: se o da vez sai do mapa, a próxima
 * vez pode cair no mesmo índice da mesma rodada, e seria confundida com a anterior.
 */
export type SeenTurn = { round: number; entry: EntryKey };

/** "personagem:<id>" ou "criatura:<id>": para conjuntos de quem está no mapa e comparações. */
export const entryKey = (i: EntryKey) => `${i.tipo}:${i.id}`;

/** A entrada da vez: a única conta de "de quem é a vez" (undefined com a ordem vazia ou, na visão do jogador, na vez
 * de uma criatura oculta). */
export const currentEntry = <E extends Initiative>(state: CombatState<E>): E | undefined => (state.hiddenTurn ? undefined : state.order[state.turn]);

/** É a vez deste personagem ou criatura? */
export function isTurnOf(state: CombatState, entry: EntryKey): boolean {
  const current = currentEntry(state);
  return !!current && current.tipo === entry.tipo && current.id === entry.id;
}

/** Só os campos do combate gravado (nada de fora, como o `hiddenTurn` da visão do jogador, passa de um turno ao outro). */
const stored = (state: CombatState, change: Pick<CombatState, "round" | "turn" | "order">): CombatState => ({
  ...change,
  ...(state.surprise && { surprise: state.surprise }),
});

/** A vez atual do combate (null se a ordem está vazia ou, para o jogador, se a vez é de uma criatura oculta). */
export function seenTurn(state: CombatState): SeenTurn | null {
  const current = currentEntry(state);
  return current ? { round: state.round, entry: { tipo: current.tipo, id: current.id } } : null;
}

/** O combate ainda está na vez que o usuário via? (Encerrar turno ou combate só vale para ela.) */
export function isSeenTurn(state: CombatState, seen: SeenTurn) {
  const now = seenTurn(state);
  return !!now && now.round === seen.round && now.entry.tipo === seen.entry.tipo && now.entry.id === seen.entry.id;
}

/** Bônus racial nos testes de Iniciativa: Nyss +1 (p. 110; só no teste, não no valor derivado da ficha). */
export const raceInitiativeBonus = (raceSlug: string) => (raceSlug === "nyss" ? 1 : 0);

/** Agrupa por chave, do maior para o menor. */
function byKeyDesc<T>(pairs: [number, T][]): T[][] {
  const groups = new Map<number, T[]>();
  for (const [key, item] of pairs) groups.set(key, [...(groups.get(key) ?? []), item]);
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([, g]) => g);
}

/** Empatados rolam 2d6 de novo só para a ordem entre eles; quem empatar outra vez rola de novo. */
function breakTies(group: Initiative[], reroll: () => number, depth = 0): Initiative[] {
  if (group.length < 2 || depth >= 50) return group;
  return byKeyDesc(group.map((i): [number, Initiative] => [reroll(), i])).flatMap((g) => breakTies(g, reroll, depth + 1));
}

/**
 * Rola a iniciativa de todos e devolve em ordem (maior primeiro). Empate (p. 197): os empatados jogam de novo para
 * decidir quem age primeiro ENTRE ELES; o total e a posição diante dos demais não mudam.
 */
export function rollInitiative(entries: { tipo: EntryKind; id: string; bonus: number }[], random?: RandomSource): Initiative[] {
  const rolled = entries.map((e): [number, Initiative] => {
    const r = rollDice({ sides: 6, count: 2 }, random);
    return [r.total + e.bonus, { tipo: e.tipo, id: e.id, bonus: e.bonus, rolls: r.rolls, total: r.total + e.bonus }];
  });
  return byKeyDesc(rolled).flatMap((g) => breakTies(g, () => rollDice({ sides: 6, count: 2 }, random).total));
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
 * Passa para o próximo turno. `onMap`: chaves (entryKey) de quem ainda está no mapa (quem saiu deixa a ordem). Ao virar
 * a rodada, entra quem chegou no meio (`joining`, já rolado).
 */
export function nextTurn(state: CombatState, onMap: Set<string>, joining: Initiative[]): CombatState {
  const stays = (i: Initiative) => onMap.has(entryKey(i));
  const order = state.order.filter(stays);
  // O próximo é o primeiro da ordem antiga, depois do da vez, que continua no mapa: na ordem nova, a posição dele é
  // quantos dos que ficaram estavam até a vez (inclusive). Vale também quando o da vez saiu do mapa.
  const next = state.order.slice(0, state.turn + 1).filter(stays).length;
  if (next < order.length) return stored(state, { round: state.round, turn: next, order });
  return stored(state, { round: state.round + 1, turn: 0, order: insert(order, joining) });
}

/** Encerrar este turno vira a rodada? (Quem chegou no meio só rola iniciativa quando vira.) */
export function endsRound(state: CombatState, onMap: Set<string>) {
  return nextTurn(state, onMap, []).round > state.round;
}

/**
 * O Mestre corrige o total de uma entrada (0 a 99): a ordem é refeita pelo total (empate: quem já estava na frente
 * continua) e a vez continua com quem a tinha. null se a entrada não está na ordem ou o total é inválido.
 */
export function setTotal(state: CombatState, key: string, total: number): CombatState | null {
  if (!Number.isInteger(total) || total < 0 || total > 99 || !state.order.some((i) => entryKey(i) === key)) return null;
  const current = currentEntry(state);
  const order = state.order.map((i) => (entryKey(i) === key ? { ...i, total } : i)).sort((a, b) => b.total - a.total); // sort estável
  return stored(state, { round: state.round, turn: current ? order.findIndex((i) => entryKey(i) === entryKey(current)) : 0, order });
}

/**
 * O combate como um jogador o vê: só as entradas visíveis para ele (criatura oculta sai: nem id, nem nome, nem total).
 * Na vez de uma oculta, `hiddenTurn` e `turn` = quantos visíveis já passaram (a lista não aponta ninguém).
 */
export function combatFor<E extends Initiative>(state: CombatState<E>, visible: (i: E) => boolean): CombatState<E> {
  const order = state.order.filter(visible);
  const current = currentEntry(state);
  const passed = state.order.slice(0, state.turn).filter(visible).length;
  const view: CombatState<E> = { round: state.round, turn: passed, order, ...(state.surprise && { surprise: state.surprise }) };
  return current && !visible(current) ? { ...view, hiddenTurn: true } : view;
}
