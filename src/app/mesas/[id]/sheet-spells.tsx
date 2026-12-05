"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CharacterSheet } from "@/lib/engine/character";
import { cn } from "@/lib/utils";
import type { CharacterView } from "@/lib/mesas/characters";
import { castSpellAction, magicNewRoundAction, rollSpellAction } from "./character-actions";
import { seenOf } from "@/lib/mesas/seen-state";
import type { TurnSpend } from "@/lib/engine/character";
import { CARD_GRID, ExpandCard, Section, useOpenSet } from "./sheet-ficha";

const dash = (v: string | number | null) => (v === null || v === "" ? "—" : String(v));

/**
 * Magias que o personagem conhece, no cartão padrão da ficha. Ofensivas têm Ataque (2d6 + ARC) e, com POD, Dano
 * (2d6 + POD); "Ampliar" soma 1 dado à próxima jogada. O servidor rola e manda para o chat.
 */
export function SpellsTab({
  sheet,
  characterId,
  magic,
  actionsUsed,
  onChanged,
}: {
  sheet: CharacterSheet;
  characterId: string;
  magic: CharacterView["magic"];
  /** Ações do turno como a ficha mostra (vão no estado visto ao conjurar em combate). */
  actionsUsed: TurnSpend[];
  onChanged: () => void;
}) {
  const [open, toggle] = useOpenSet();
  const [busy, setBusy] = useState(false);
  const [boosted, setBoosted] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  // O que a tela mostra agora: vai junto nas ações que gastam foco, fadiga ou ações. Se mudou (segundo clique antes de
  // a ficha atualizar, ou outra pessoa), o servidor recusa e nada é gasto duas vezes.
  const seen = seenOf({ magic, actionsUsed });

  /** Conjurar, nova rodada e rolagens passam pelo servidor; depois (deu certo ou não) a ficha busca o estado novo. */
  async function run(task: () => Promise<{ ok: boolean; error?: string }>, okText: string) {
    setBusy(true);
    const result = await task();
    setBusy(false);
    setMessage(result.ok ? { error: false, text: okText } : { error: true, text: result.error ?? "Não foi possível." });
    onChanged();
    return result.ok;
  }

  async function roll(slug: string, name: string, kind: "attack" | "damage") {
    setBusy(true);
    const result = await rollSpellAction(characterId, slug, kind, boosted, seen);
    setBusy(false);
    if (result.ok) setBoosted(false); // ampliação vale para uma jogada
    onChanged();
    setMessage(
      result.ok
        ? { error: false, text: `${kind === "attack" ? "Ataque" : "Dano"} de ${name} rolado: veja no chat.` }
        : { error: true, text: result.error ?? "Não foi possível rolar." },
    );
  }

  return (
    <Section title="Magias conhecidas" count={sheet.spells.length}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {sheet.tradition === "focalizador" ? "Focalizador" : "Tecelão da vontade"} · {sheet.spells.length}
          {sheet.spellLimit !== null && ` de ${sheet.spellLimit}`} magias · ataque mágico 2d6 + ARC {sheet.attributes.ARC ?? 0}
        </p>
        <label
          className="flex items-center gap-2 text-sm"
          title="Soma 1 dado à próxima jogada de ataque ou de dano; custa 1 foco/fadiga"
        >
          <input type="checkbox" checked={boosted} onChange={(e) => setBoosted(e.target.checked)} className="accent-primary" />
          Ampliar próxima jogada (+1 dado, custa 1)
        </label>
      </div>
      {magic && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
          {magic.tradition === "focalizador" ? (
            <span>
              Foco <b className="font-serif text-base tabular-nums">{magic.focus}</b>
              <span className="text-muted-foreground">/{magic.arc}</span>
            </span>
          ) : (
            <span title={`Acima de ${magic.arc} (ARC) há teste de fadiga a cada magia; limite ${2 * magic.arc}`}>
              Fadiga{" "}
              <b className={cn("font-serif text-base tabular-nums", magic.fatigue > magic.arc && "text-destructive")}>
                {magic.fatigue}
              </b>
              <span className="text-muted-foreground">/{2 * magic.arc}</span>
            </span>
          )}
          {magic.exhausted > 0 && <span className="text-xs font-medium text-destructive">Exausto: não conjura nesta rodada</span>}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ml-auto h-7"
            disabled={busy}
            title="Fora do combate: passa a rodada (foco volta a ARC; fadiga cai ARC). No combate isso acontece no início do turno."
            onClick={() => run(() => magicNewRoundAction(characterId, seen), "Nova rodada: recursos de magia atualizados.")}
          >
            Nova rodada
          </Button>
        </div>
      )}
      {message && (
        <p role="status" className={cn("text-sm", message.error ? "text-destructive" : "text-primary")}>
          {message.text}
        </p>
      )}
      <ul className={CARD_GRID}>
        {sheet.spells.map(({ slug, name, spell }) => {
          const offensive = !!spell && spell.offensiveText !== "N";
          return (
            <li key={slug}>
              <ExpandCard
                open={open.has(slug)}
                onToggle={() => toggle(slug)}
                title={
                  <>
                    {name}
                    {offensive && <span className="ml-2 text-xs font-normal text-primary">ofensiva</span>}
                  </>
                }
                aside={spell ? `Custo ${spell.cost}${spell.costVariable ? "+" : ""}` : undefined}
                actions={
                  <>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7"
                      disabled={busy}
                      onClick={() => run(() => castSpellAction(characterId, slug, seen), `${name} conjurada: veja no chat.`)}
                    >
                      Conjurar
                    </Button>
                    {offensive && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7"
                          disabled={busy}
                          onClick={() => roll(slug, name, "attack")}
                        >
                          Ataque
                        </Button>
                        {typeof spell.pod === "number" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="ml-1 h-7"
                            disabled={busy}
                            onClick={() => roll(slug, name, "damage")}
                          >
                            Dano
                          </Button>
                        )}
                      </>
                    )}
                  </>
                }
              >
                {spell ? (
                  <div className="space-y-2">
                    <p className="text-xs tabular-nums">
                      Custo {spell.cost}
                      {spell.costVariable ? "+" : ""} · ALC {dash(spell.range)} · ADE {dash(spell.area)} · POD {dash(spell.pod)}
                      {spell.sustainable && " · Manutenção"}
                    </p>
                    <p className="leading-relaxed text-foreground/90">{spell.text}</p>
                    {spell.sourcePage && <p className="text-xs">Livro, p. {spell.sourcePage}</p>}
                  </div>
                ) : (
                  <p>Sem texto no catálogo.</p>
                )}
              </ExpandCard>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
