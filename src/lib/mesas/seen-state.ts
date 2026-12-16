// Estado visto da ficha: ações que gastam recurso (foco, fadiga, ações do turno) mandam as partes da ficha como a
// tela mostrava, e o servidor recusa (CHANGED_MEANWHILE) se elas mudaram. Assim um segundo clique antes de a tela
// atualizar (ou outra pessoa mexendo no mesmo personagem) não gasta duas vezes. Cada ação diz de que partes depende:
// conjurar fora do combate, ampliar e nova rodada: magia; conjurar em combate: magia e ações; atacar e mover (próximas
// fatias): ações; equipamento (equipItem): o equipamento e, em combate, as ações. A espiral (marks) fica de fora de propósito: clique esperando gravação não deve recusar uma magia.
// Puro (sem servidor): o cliente monta com `seenOf`, o servidor compara com `matchesSeen`.
import { z } from "zod";
import { characterStateSchema } from "./character-schemas";
import { equipmentStateSchema, type Equipment } from "@/lib/engine/equipment";

export const seenStateSchema = z.object({
  magic: z.object({ focus: z.number().int(), fatigue: z.number().int(), exhausted: z.number().int() }).optional(),
  actionsUsed: characterStateSchema.shape.actionsUsed,
  equipment: equipmentStateSchema.optional(),
});
export type SeenState = z.infer<typeof seenStateSchema>;
export type SeenPart = keyof SeenState;
type Now = { [P in SeenPart]-?: NonNullable<SeenState[P]> };

const same: { [P in SeenPart]: (a: Now[P], b: Now[P]) => boolean } = {
  magic: (a, b) => a.focus === b.focus && a.fatigue === b.fatigue && a.exhausted === b.exhausted,
  actionsUsed: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
  equipment: (a, b) => canonical(a) === canonical(b),
};

/** Equipamento comparável (a ordem das chaves no jsonb e no objeto não importa; a ordem dos registros, sim). */
const canonical = (e: Equipment) =>
  JSON.stringify([e.armor, e.items.map((i) => [i.key, i.hand ?? null, i.loaded ?? null]), Object.entries(e.loose).sort(([x], [y]) => x.localeCompare(y))]);

/** A ficha ainda está como o usuário via, nas partes de que a ação depende? Parte pedida e não mandada: não. */
export function matchesSeen(now: Partial<Now>, seen: SeenState, parts: SeenPart[]) {
  return parts.every((p) => {
    const v = seen[p];
    return v !== undefined && now[p] !== undefined && (same[p] as (a: unknown, b: unknown) => boolean)(now[p], v);
  });
}

/** O estado visto a partir do que a ficha mostra (só o que conta: sem tradição, ARC etc.). */
export function seenOf(view: { magic: { focus: number; fatigue: number; exhausted: number } | null; actionsUsed: Now["actionsUsed"]; equipped?: Equipment }): SeenState {
  const m = view.magic;
  return { ...(m ? { magic: { focus: m.focus, fatigue: m.fatigue, exhausted: m.exhausted } } : {}), actionsUsed: view.actionsUsed, ...(view.equipped ? { equipment: view.equipped } : {}) };
}
