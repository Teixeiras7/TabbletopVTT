"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ActionCost } from "@/lib/catalog/schemas";
import {
  ATTRIBUTE_LABELS,
  WEAKENED_EFFECT,
  canSpend,
  extraLeft,
  spiralBranches,
  spiralStatus,
  validActionsUsed,
  type ActionRow,
  type CharacterSheet,
  type TurnSpend,
} from "@/lib/engine/character";
import { cn } from "@/lib/utils";
import { CARD_GRID, DerivedStats, ExpandCard, Section, useOpenSet } from "./sheet-ficha";
import { rollInjuryAction } from "./character-actions";
import { VitalitySpiral } from "./vitality-spiral";

type Kind = ActionCost;
const KINDS: { kind: Kind; label: string }[] = [
  { kind: "attack", label: "Ataque" },
  { kind: "quick", label: "Rápida" },
  { kind: "full", label: "Completa" },
];

/**
 * Combate: espiral vital pequena (marca o dano aqui também), efeitos, armas e ações. A vez de cada um fica na lista
 * de turnos do mapa; ao chegar a vez, as ações zeram. "Usar" segue o livro (p. 201): 2 rápidas, ou 1 rápida + 1 ataque,
 * ou 1 completa.
 */
export function CombatTab({
  characterId,
  sheet,
  actions,
  marks,
  onMarks,
  actionsUsed,
  onActionsUsed,
}: {
  characterId: string;
  sheet: CharacterSheet;
  actions: ActionRow[];
  marks: number[];
  onMarks: (next: number[]) => void;
  actionsUsed: TurnSpend[];
  onActionsUsed: (next: TurnSpend[]) => void;
}) {
  const [kind, setKind] = useState<Kind>("quick");
  const [open, toggle] = useOpenSet();
  const status = spiralStatus(spiralBranches(sheet.vitality), marks);
  const baseRule = sheet.archetype.rules.find((r) => r.startsWith("Base:"))?.replace(/^Base:\s*/, "").replace(/\*\*/g, "");
  const buffs = [...(baseRule ? [`Arquétipo ${sheet.archetype.name}: ${baseRule}`] : []), ...sheet.modifiers];
  const debuffs = status.aspects.filter((a) => a.weakened).map((a) => `${ATTRIBUTE_LABELS[a.aspect]} enfraquecido: ${WEAKENED_EFFECT[a.aspect]}`);
  const kindOf = (a: ActionRow): Kind => a.effectiveCost;
  const list = actions.filter((a) => kindOf(a) === kind);

  const [rollingInjury, setRollingInjury] = useState(false);
  const [injuryError, setInjuryError] = useState<string | null>(null);
  // Tabela de Lesões: o servidor confere se está debilitado, rola 3d6 e manda o resultado para o chat.
  async function injury() {
    setRollingInjury(true);
    const result = await rollInjuryAction(characterId);
    setRollingInjury(false);
    setInjuryError(result.ok ? null : result.error);
  }

  const spend = (cost: TurnSpend) => {
    const next = [...actionsUsed, cost];
    if (validActionsUsed(next, actions)) onActionsUsed(next);
  };

  return (
    <div className="space-y-7">
      <DerivedStats sheet={sheet} className="grid-cols-3 sm:grid-cols-5" />

      <div className="grid items-start gap-x-8 gap-y-7 lg:grid-cols-[auto_minmax(0,1fr)]">
        <Section title="Vitalidade">
          <VitalitySpiral vitality={sheet.vitality} marks={marks} onMarks={onMarks} compact />
        </Section>

        {/* Efeitos ficam só aqui (a espiral mostra os pontos; o que eles causam aparece nesta lista). */}
        <Section title="Efeitos">
          {buffs.length === 0 && debuffs.length === 0 && !status.debilitated ? (
            <p className="text-sm text-muted-foreground">Nenhum efeito ativo.</p>
          ) : (
            <div className="space-y-2">
              {status.debilitated && (
                <div className="space-y-2 rounded-lg border border-destructive/60 bg-destructive/5 px-3 py-2.5 text-sm">
                  <p>
                    <b className="mr-1.5 text-[11px] font-medium tracking-wider text-destructive uppercase">Debilitado</b>
                    Sem PV em nenhum aspecto. Ao ficar incapacitado, rola 3d6 na Tabela de Lesões (p. 213; também em Regras → Lesões).
                  </p>
                  <Button type="button" size="sm" variant="destructive" disabled={rollingInjury} onClick={injury}>
                    {rollingInjury ? "Rolando…" : "Rolar lesão"}
                  </Button>
                  {injuryError && <p className="text-xs text-destructive">{injuryError}</p>}
                </div>
              )}
              {debuffs.map((d) => (
                <Chip key={d} tag="Debuff" text={d} bad />
              ))}
              {buffs.map((b) => (
                <Chip key={b} tag="Buff" text={b} />
              ))}
            </div>
          )}
        </Section>
      </div>

      <Section title="Armas">
        <p className="text-sm text-muted-foreground">Nenhuma arma equipada.</p>
      </Section>

      <Section title="Ações">
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="tab"
              aria-selected={kind === k.kind}
              onClick={() => setKind(k.kind)}
              className={cn(
                "-mb-px border-b-2 px-2.5 py-2 text-sm transition-colors",
                kind === k.kind ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {k.label}
              <span className="ml-1 opacity-60">{actions.filter((a) => kindOf(a) === k.kind).length}</span>
            </button>
          ))}
        </div>
        <ul className={CARD_GRID}>
          {list.length === 0 && <li className="py-3 text-sm text-muted-foreground">Nenhuma ação deste tipo.</li>}
          {list.map((a) => {
            const details = [a.reason, a.note].filter(Boolean);
            // Usa primeiro a ação extra da habilidade (só para esta ação); acabou, gasta uma ação normal do turno.
            const left = extraLeft(actionsUsed, a);
            const usable = left > 0 || canSpend(actionsUsed, a.effectiveCost);
            return (
              <li key={a.slug}>
                <ExpandCard
                  open={open.has(a.slug)}
                  onToggle={() => toggle(a.slug)}
                  title={a.name}
                  aside={a.extra ? `${left}/${a.extra} extra` : undefined}
                  actions={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7"
                      disabled={!usable}
                      title={left > 0 ? "Usa a ação extra da habilidade" : undefined}
                      onClick={() => spend(left > 0 ? `extra:${a.slug}` : a.effectiveCost)}
                    >
                      {left > 0 ? "Usar (extra)" : "Usar"}
                    </Button>
                  }
                >
                  {details.length ? details.map((d) => <p key={d}>{d}</p>) : <p>Sem regra extra além do custo da ação.</p>}
                </ExpandCard>
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}

export function Chip({ tag, text, bad = false }: { tag: string; text: string; bad?: boolean }) {
  return (
    <span className={cn("block rounded-lg border px-3 py-2 text-sm", bad ? "border-destructive/50" : "border-border")}>
      <b className={cn("mr-1.5 text-[11px] font-medium tracking-wider uppercase", bad ? "text-destructive" : "text-primary")}>{tag}</b>
      {text}
    </span>
  );
}
