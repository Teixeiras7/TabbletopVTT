// Estado visto da ficha: ações que gastam recurso (foco, fadiga, ações do turno) mandam as partes da ficha como a
// tela mostrava, e o servidor recusa (CHANGED_MEANWHILE) se elas mudaram. Assim um segundo clique antes de a tela
// atualizar (ou outra pessoa mexendo no mesmo personagem) não gasta duas vezes. Cada ação diz de que partes depende:
// conjurar fora do combate, ampliar e nova rodada: magia; conjurar em combate: magia e ações; atacar e mover (próximas
// fatias): ações. A espiral (marks) fica de fora de propósito: clique esperando gravação não deve recusar uma magia.
// Puro (sem servidor): o cliente monta com `seenOf`, o servidor compara com `matchesSeen`.
import { z } from "zod";
import { characterStateSchema } from "./character-schemas";

export const seenStateSchema = z.object({
  magic: z.object({ focus: z.number().int(), fatigue: z.number().int(), exhausted: z.number().int() }).optional(),
  actionsUsed: characterStateSchema.shape.actionsUsed,
});
export type SeenState = z.infer<typeof seenStateSchema>;
export type SeenPart = keyof SeenState;
type Now = { [P in SeenPart]-?: NonNullable<SeenState[P]> };

const same: { [P in SeenPart]: (a: Now[P], b: Now[P]) => boolean } = {
  magic: (a, b) => a.focus === b.focus && a.fatigue === b.fatigue && a.exhausted === b.exhausted,
  actionsUsed: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
};

/** A ficha ainda está como o usuário via, nas partes de que a ação depende? Parte pedida e não mandada: não. */
export function matchesSeen(now: Now, seen: SeenState, parts: SeenPart[]) {
  return parts.every((p) => {
    const v = seen[p];
    return v !== undefined && (same[p] as (a: unknown, b: unknown) => boolean)(now[p], v);
  });
}

/** O estado visto a partir do que a ficha mostra (só o que conta: sem tradição, ARC etc.). */
export function seenOf(view: { magic: { focus: number; fatigue: number; exhausted: number } | null; actionsUsed: Now["actionsUsed"] }): SeenState {
  const m = view.magic;
  return { ...(m ? { magic: { focus: m.focus, fatigue: m.fatigue, exhausted: m.exhausted } } : {}), actionsUsed: view.actionsUsed };
}
