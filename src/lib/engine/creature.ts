// Instância de criatura do Bestiário (CLAUDE.md §10): a ficha vem do catálogo; a instância guarda só o que muda.
import type { CreatureVitality } from "../catalog/schemas";
import { clampMarks, spiralBranches, spiralStatus, type SpiralAspect, type TurnSpend } from "./character";

/** O que muda na instância (`criaturas_instancias.estado`): dano (valor simples) ou marcas (espiral) e ações do turno. */
export type CreatureState = { damage?: number; marks?: number[]; actionsUsed?: TurnSpend[] };

/** "Thrullg #2": o nome do catálogo com o número da instância na mesa. */
export const creatureLabel = (name: string, n: number) => `${name} #${n}`;

/** Ramos da espiral da criatura (mesma divisão dos personagens), ou null se a vitalidade é um valor simples. */
export const creatureBranches = (v: CreatureVitality) => (v.type === "espiral" ? spiralBranches(v) : null);

/**
 * Dano como o Mestre marcou, limitado pela vitalidade do livro: valor simples guarda `damage` (0 até o valor);
 * espiral guarda `marks` (6 ramos). O que não serve ao tipo da criatura é ignorado. `weakened`: aspectos zerados da
 * espiral (p. 212; o efeito de cada um está em WEAKENED_EFFECT). Debilitado que não se recupera fica incapacitado.
 */
export function creatureDamage(v: CreatureVitality, input: { damage?: number; marks?: readonly number[] }) {
  if (v.type === "valor") {
    const damage = Math.max(0, Math.min(v.value, Math.trunc(input.damage ?? 0)));
    return { state: { damage }, debilitated: damage >= v.value, weakened: [] as SpiralAspect[] };
  }
  const branches = spiralBranches(v);
  const marks = clampMarks(input.marks, branches);
  const status = spiralStatus(branches, marks);
  return { state: { marks }, debilitated: status.debilitated, weakened: status.aspects.filter((a) => a.weakened).map((a) => a.aspect) };
}

/**
 * Contador de vitalidade simples: `points` > 0 cura ("+": mais PV, menos dano), < 0 fere ("−"). Devolve o novo dano,
 * sempre entre 0 e o máximo (os PV mostrados são máximo − dano).
 */
export const healBy = (max: number, damage: number, points: number) => Math.max(0, Math.min(max, Math.min(max, damage) - points));
