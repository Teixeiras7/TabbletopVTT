// Tabela de Lesões (livro, pp. 212-213): ao ficar incapacitado, 3d6. Alguns resultados pedem 1d6 para o lado.
import { rollDice, type RandomSource } from "./dice";

export type Injury = { min: number; max: number; name: string; text: string; side?: [string, string] };

const CRITICAL = "Incapacitado e ferido gravemente (morre se não for estabilizado em rodadas = FIS). Estabilizado: incapacitado pelo resto da batalha e recuperação lenta.";
const SPITTING =
  "Incapacitado, mas gastando 1 PdF pode se mover e agir no turno; perde 1 ação rápida por turno. Ferido gravemente (estabilizar em FIS rodadas). Estabilizado: recupera 1 PV e deixa de estar incapacitado.";

export const INJURIES: Injury[] = [
  { min: 3, max: 3, name: "Morto", text: "O personagem morre." },
  { min: 4, max: 4, name: "Ferimentos Críticos", text: CRITICAL },
  {
    min: 5,
    max: 5,
    name: "Membro Quebrado",
    side: ["braço", "perna"],
    text: "Incapacitado, mas 1 PdF permite mover e agir no turno; perde 1 ação rápida por turno. Não recupera PV até recolocar o membro (INT + Medicina NA 12, 20 min); recolocado, recupera PV = FIS. Cura em 20 + 2d6 dias. Braço: inutilizado. Perna: –2 VEL, DEF e Iniciativa.",
  },
  { min: 6, max: 8, name: "Cuspindo Sangue", text: SPITTING },
  { min: 9, max: 9, name: "Surrado", text: "Abalado. Enquanto não recuperar todos os PV perdidos: –2 FIS e VEL." },
  { min: 10, max: 11, name: "Abalado", text: "Abalado, sem sequelas." },
  {
    min: 12,
    max: 12,
    name: "Cicatrizes de Batalha",
    text: "Abalado. –1 permanente em perícias sociais em que as cicatrizes assustem ou enojem; +1 em Intimidar contra quem as vê.",
  },
  { min: 13, max: 15, name: "Cuspindo Sangue", text: SPITTING },
  { min: 16, max: 16, name: "Olho Perdido", side: ["direito", "esquerdo"], text: "Abalado. –1 permanente em ataques à distância e em testes de PER baseados em visão." },
  { min: 17, max: 17, name: "Ferimentos Críticos", text: CRITICAL },
  {
    min: 18,
    max: 18,
    name: "Membro Perdido",
    side: ["braço", "perna"],
    text: "Incapacitado e ferido gravemente (FIS rodadas); estabilizado, incapacitado pelo resto da batalha e recuperação lenta. Sem braço: perde 1 ação rápida por turno. Sem perna: –2 permanente em VEL e na VEL máxima racial.",
  },
];

/** Rola 3d6 na tabela (e 1d6 para o lado, quando pede: 1-3 o primeiro, 4-6 o segundo). */
export function rollInjury(random?: RandomSource) {
  const dice = rollDice({ sides: 6, count: 3 }, random);
  const injury = INJURIES.find((i) => dice.total >= i.min && dice.total <= i.max)!;
  const side = injury.side ? (rollDice({ sides: 6, count: 1 }, random).total <= 3 ? injury.side[0] : injury.side[1]) : null;
  return { rolls: dice.rolls, total: dice.total, injury, side };
}
