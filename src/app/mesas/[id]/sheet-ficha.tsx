"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import type { CharacterSheet, DerivedKey, Stage } from "@/lib/engine/character";
import type { CharacterView } from "@/lib/mesas/characters";
import { AttributeDiagram } from "./attribute-diagram";

/** Seção da ficha: título curto em maiúsculas, contagem opcional e uma linha até a borda. */
export function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
        {title}
        {count !== undefined && <span className="font-normal tracking-normal opacity-70">{count}</span>}
        <span aria-hidden className="h-px flex-1 bg-border" />
      </h3>
      {children}
    </section>
  );
}

const DERIVED: { key: DerivedKey; label: string; unit?: string }[] = [
  { key: "initiative", label: "Iniciativa" },
  { key: "defense", label: "Defesa" },
  { key: "armor", label: "Armadura" },
  { key: "willpower", label: "Vontade" },
  { key: "commandRange", label: "Comando", unit: "″" },
];

/** Números derivados; passar o mouse (ou focar) mostra a conta: "VEL 7 + MAE 4 + PER 4 = 15". */
export function DerivedStats({ sheet, className }: { sheet: CharacterSheet; className?: string }) {
  return (
    <dl className={cn("grid gap-2", className)}>
      {DERIVED.map(({ key, label, unit = "" }, i) => {
        const total = sheet.derived[key];
        const sum = `${sheet.derivedParts[key].map((p) => `${p.label} ${p.value}`).join(" + ")} = ${total}${unit}`;
        const extra = key === "armor" ? " (+ armadura equipada)" : key === "commandRange" ? ` · ${total * 2} metros` : "";
        return (
          <div
            key={key}
            tabIndex={0}
            aria-label={`${label}: ${sum}${extra}`}
            className="group relative rounded-lg border border-border px-3 py-2.5 text-center outline-none hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-serif text-2xl leading-tight font-semibold tabular-nums">
              {total}
              {unit}
            </dd>
            <span
              role="tooltip"
              // Escondida com display:none (não cria rolagem); presa à borda do lado de fora para não vazar do modal.
              className={cn(
                "pointer-events-none absolute top-full z-20 mt-1.5 hidden w-max max-w-64 rounded-md border border-border bg-popover px-2.5 py-1.5 text-left text-xs text-popover-foreground tabular-nums shadow-lg group-hover:block group-focus-visible:block",
                i === 0 ? "left-0" : i === DERIVED.length - 1 || i === 2 ? "right-0" : "left-1/2 -translate-x-1/2",
              )}
            >
              {sum}
              {extra}
            </span>
          </div>
        );
      })}
    </dl>
  );
}

/** Quais cartões estão abertos (cada um abre e fecha sozinho). */
export function useOpenSet() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return [open, toggle] as const;
}

/** Grade dos cartões: 2 colunas (3 na ficha bem larga, ex.: guia separada); mesma altura na linha. */
export const CARD_GRID = "grid gap-2 @xl:grid-cols-2 @6xl:grid-cols-3"; // pela largura da ficha (@container), não da tela

/**
 * Cartão padrão da ficha (Habilidades, Ações, Equipamentos): nome e um texto curto à direita; clicar no nome abre ou
 * fecha o detalhe. `actions` fica à direita, fora da área de clique (ex.: Usar, quantidade). `footer` fica sempre à
 * vista embaixo, aberto ou fechado (ex.: Equipar, Sacar, com o custo e o motivo quando indisponível).
 */
export function ExpandCard({
  title,
  aside,
  open,
  onToggle,
  actions,
  footer,
  children,
}: {
  title: React.ReactNode;
  aside?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex h-full flex-col rounded-lg border transition-colors", open ? "border-primary/50 bg-accent/30" : "border-border hover:border-primary/50")}>
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 flex-1 items-baseline gap-2 px-3 py-2.5 text-left">
          <span className="min-w-0 flex-1 font-medium">{title}</span>
          {aside && <span className="shrink-0 text-[11px] text-muted-foreground">{aside}</span>}
        </button>
        {actions && <div className="flex shrink-0 items-center pr-2">{actions}</div>}
      </div>
      {open && <div className="px-3 pb-3 text-sm text-muted-foreground">{children}</div>}
      {footer && <div className="mt-auto border-t border-border/60 px-3 py-2">{footer}</div>}
    </div>
  );
}

export function Avatar({ name, imageUrl, className }: { name: string; imageUrl: string | null; className?: string }) {
  return imageUrl ? (
    // <img> simples: a imagem já vem do Storage e o otimizador do Next não agrega aqui.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={imageUrl} alt={`Imagem de ${name}`} className={className} />
  ) : (
    <div className={cn("flex items-center justify-center bg-muted text-2xl font-semibold text-muted-foreground", className)} aria-hidden>
      {name.trim().charAt(0).toUpperCase()}
    </div>
  );
}

export const STAGE_LABEL: Record<Stage, string> = { hero: "Herói", veteran: "Veterano", epic: "Épico" };

export function FichaTab({
  view,
  name,
  sheet,
  imageUrl,
}: {
  view: CharacterView;
  name: string;
  sheet: CharacterSheet;
  imageUrl: string | null;
}) {
  return (
    <div className="space-y-7">
      <header className="flex items-center gap-4">
        <Avatar name={name} imageUrl={imageUrl} className="size-20 shrink-0 rounded-xl object-cover" />
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-2xl leading-tight font-semibold break-words">{name}</h2>
          <p className="text-sm text-muted-foreground">
            {sheet.race.name} · {sheet.archetype.name}
          </p>
          <p className="text-sm text-muted-foreground">{sheet.careers.map((c) => (c.variant ? `${c.name} (${c.variant})` : c.name)).join(" + ")}</p>
          <p className="text-xs text-muted-foreground">
            {STAGE_LABEL[sheet.stage]} · {sheet.xp} XP{view.isMaster && view.ownerName ? ` · Jogador: ${view.ownerName}` : ""}
          </p>
        </div>
      </header>

      {/* Mesma faixa do Combate; passar o mouse mostra a conta. */}
      <DerivedStats sheet={sheet} className="grid-cols-3 sm:grid-cols-5" />
      {sheet.modifiers.length > 0 && <p className="-mt-4 text-xs text-muted-foreground">{sheet.modifiers.join(" · ")}</p>}

      <Section title="Atributos">
        <div className="mx-auto max-w-xl">
          <AttributeDiagram attributes={sheet.attributes} limits={sheet.limits} />
        </div>
      </Section>
    </div>
  );
}
