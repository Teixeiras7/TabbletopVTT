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
import type { CharacterView } from "@/lib/mesas/characters";
import { handsText, weaponControls, type EquipCtx } from "@/lib/mesas/equip-view";
import type { SeenState } from "@/lib/mesas/seen-state";
import { CARD_GRID, DerivedStats, ExpandCard, Section, useOpenSet } from "./sheet-ficha";
import { EquipButtons, EquipStatus, EquippedBadge, useEquip } from "./sheet-equip-buttons";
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
  gear,
  ctx,
  seen,
  onChanged,
}: {
  characterId: string;
  /** Equipamento como a ficha mostra: vestido, armas com custo de cada botão, escudo. */
  gear: Pick<CharacterView, "equipped" | "weapons" | "armor" | "shield">;
  ctx: EquipCtx;
  seen: SeenState;
  onChanged: () => void;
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

      <Section title="Armadura e escudo">
        <ArmorLine gear={gear} />
      </Section>

      <Section title="Armas" count={gear.weapons.length}>
        <WeaponCards characterId={characterId} gear={gear} ctx={ctx} seen={seen} onChanged={onChanged} />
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

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Armadura vestida (os números já estão somados na faixa de cima) e o escudo, que só vale de frente (p. 248). */
function ArmorLine({ gear }: { gear: Pick<CharacterView, "armor" | "shield"> }) {
  const a = gear.armor;
  return (
    <div className="space-y-1.5 text-sm">
      {a ? (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="font-medium">{a.name}</span>
          <dl className="flex gap-3 text-muted-foreground tabular-nums">
            {(
              [
                ["ARM", a.arm],
                ["DEF", a.def],
                ["VEL", a.vel],
              ] as const
            ).map(([k, v]) => (
              <Num key={k} k={k} v={signed(v)} />
            ))}
          </dl>
        </div>
      ) : (
        <p className="text-muted-foreground">Sem armadura vestida. Vista na aba Equipamentos.</p>
      )}
      {gear.shield > 0 && <p className="text-muted-foreground">Escudo na mão: {signed(gear.shield)} ARM contra ataques de frente (aplicado nos ataques).</p>}
    </div>
  );
}

const HAND_LABEL = { main: "Mão principal", off: "Outra mão", both: "Duas mãos" } as const;

/** Armas equipadas: ACO/ADI, POD, alcance e munição; sacar, guardar e recarregar com o custo do turno. */
function WeaponCards({ characterId, gear, ctx, seen, onChanged }: { characterId: string; gear: Pick<CharacterView, "equipped" | "weapons">; ctx: EquipCtx; seen: SeenState; onChanged: () => void }) {
  const equip = useEquip(characterId, seen, onChanged);
  const [open, toggle] = useOpenSet();
  if (gear.weapons.length === 0) {
    return (
      <>
        <EquipStatus text={equip.status} />
        <p className="text-sm text-muted-foreground">Nenhuma arma equipada. Equipe na aba Equipamentos.</p>
      </>
    );
  }
  return (
    <div className="space-y-2">
      <EquipStatus text={equip.status} />
      <p className="text-xs text-muted-foreground">{handsText(gear.equipped)}</p>
      <ul className={CARD_GRID}>
        {gear.weapons.map((w) => {
          // Chave estável: item e número da cópia (o índice muda quando um item sai do equipamento).
          const card = `${w.key}#${gear.equipped.items.slice(0, w.index).filter((x) => x.key === w.key).length}`;
          const buttons = weaponControls(w, gear.equipped, ctx);
          return (
            <li key={card}>
              <ExpandCard
                open={open.has(card)}
                onToggle={() => toggle(card)}
                title={<span className="block truncate">{w.name}</span>}
                aside={w.inHand ? <EquippedBadge text={HAND_LABEL[w.inHand]} /> : "Guardada"}
                footer={
                  <div className="space-y-2">
                    <WeaponNumbers w={w} />
                    <EquipButtons name={w.name} buttons={buttons} busy={equip.busy} error={equip.errorFor(card)} onRun={(b) => equip.run(card, b.op, `${b.label} ${w.name}`)} />
                  </div>
                }
              >
                {w.modes.length > 1 ? <p>Modos: {w.modes.map((m) => m.label).filter(Boolean).join(" · ")}.</p> : <p>Números do livro, já com o atributo e a perícia.</p>}
              </ExpandCard>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function WeaponNumbers({ w }: { w: CharacterView["weapons"][number] }) {
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {w.modes.map((m, i) => (
        <dl key={i} className="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
          {m.label && <span className="w-full text-[11px] tracking-wide uppercase">{m.label}</span>}
          <Num k={m.kind} v={signed(m.attack)} />
          {m.damage !== null && <Num k={m.pod !== null && m.damage !== m.pod ? "P+F" : "POD"} v={String(m.damage)} />}
          {m.reach && <Num k="Alcance" v="sim" />}
          {m.range && <Num k="Dist." v={`${m.range.effective}″${m.range.extreme ? ` / ${m.range.extreme}″` : ""}`} />}
          {m.aoe !== null && <Num k="ADE" v={`${m.aoe}″`} />}
        </dl>
      ))}
      {w.ammo && (
        <p>
          Carregada:{" "}
          <span className="text-foreground tabular-nums">
            {w.ammo.loaded} de {w.ammo.capacity}
          </span>
          {w.ops.ammo.length > 0 && ` · no inventário: ${w.ops.ammo.map((a) => `${a.name} (${a.rounds})`).join(", ")}`}
        </p>
      )}
    </div>
  );
}

function Num({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-1">
      <dt>{k}</dt>
      <dd className="text-foreground">{v}</dd>
    </div>
  );
}

