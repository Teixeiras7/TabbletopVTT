import type { DiceRoll, DiceRollResult } from "./types";

/**
 * Função de aleatoriedade injetável para permitir testes determinísticos.
 * Nunca importar/chamar `Math.random` diretamente fora daqui.
 */
export type RandomSource = () => number;

const defaultRandom: RandomSource = Math.random;

export function rollDie(sides: number, random: RandomSource = defaultRandom): number {
  if (!Number.isInteger(sides) || sides < 1) {
    throw new RangeError(`Número de lados inválido: ${sides}`);
  }
  return Math.floor(random() * sides) + 1;
}

export function rollDice(
  { sides, count }: DiceRoll,
  random: RandomSource = defaultRandom,
): DiceRollResult {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError(`Número de dados inválido: ${count}`);
  }

  const rolls = Array.from({ length: count }, () => rollDie(sides, random));
  return { rolls, total: rolls.reduce((sum, roll) => sum + roll, 0) };
}

/**
 * Leitura dos dados (p. 194): 1 em todos = falha automática; 6 em todos (2+ dados) = sucesso automático; dois dados
 * iguais = crítico, que só vale se o teste tiver sucesso. Null: rolagem comum.
 */
export function diceOutcome(dice: number[]): "auto-fail" | "auto-success" | "double" | null {
  if (dice.length === 0) return null;
  if (dice.every((d) => d === 1)) return "auto-fail";
  if (dice.length >= 2 && dice.every((d) => d === 6)) return "auto-success";
  return new Set(dice).size < dice.length ? "double" : null;
}
