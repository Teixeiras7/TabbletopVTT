"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, GripVertical, Minus, Plus, Search, Skull, Trash2 } from "lucide-react";
import { confirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CREATURE_DRAG_TYPE, SCENE_CHANGED_EVENT } from "@/lib/mesas/map";
import type { CreatureListItem, CreatureSheet } from "@/lib/mesas/creatures";
import { cn } from "@/lib/utils";
import {
  addCreaturesAction,
  bestiaryAction,
  creatureSheetAction,
  listCreaturesAction,
  removeCreatureAction,
  setCreatureDamageAction,
  setCreatureHiddenAction,
} from "./mestre-actions";
import { VitalitySpiral } from "./vitality-spiral";

type Result = { ok: boolean; error?: string };
/** Revelar, ocultar e apagar mudam o mapa: ele busca na hora (o aviso do Realtime também chega). */
const sceneChanged = () => window.dispatchEvent(new Event(SCENE_CHANGED_EVENT));
const damageOf = (s: CreatureListItem["state"]) => s.damage ?? s.marks?.reduce((a, b) => a + b, 0) ?? 0;

/**
 * Criaturas da mesa, na aba Mestre: o Bestiário para adicionar, a lista (arrastar para o mapa, revelar/ocultar,
 * ficha, apagar). Tudo é só do Mestre; o jogador não vê esta seção nem recebe nada de uma criatura oculta.
 */
export function CreaturesSection({ tableId }: { tableId: string }) {
  const [list, setList] = useState<CreatureListItem[] | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => listCreaturesAction(tableId).then(setList, () => setList(null)), [tableId]);
  useEffect(() => {
    void reload();
  }, [reload]);

  async function run(task: () => Promise<Result>) {
    const r = await task();
    setError(r.ok ? null : (r.error ?? "Não foi possível."));
    await reload();
    sceneChanged();
  }

  async function remove(c: CreatureListItem) {
    if (!(await confirm(`Apagar ${c.label}?`, { message: "Sai da mesa e do mapa.", confirmLabel: "Apagar" }))) return;
    await run(() => removeCreatureAction(c.id));
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold">Criaturas</h3>
        <Button type="button" variant="outline" size="sm" onClick={() => setPicking(true)}>
          <Skull className="size-4" /> Bestiário
        </Button>
      </div>
      {list === undefined && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {list === null && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar as criaturas.
        </p>
      )}
      {list?.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma criatura na mesa. Adicione pelo Bestiário.</p>}
      {!!list?.length && <p className="text-xs text-muted-foreground">Arraste para o mapa. Começam ocultas: só você as vê até revelar.</p>}
      <ul className="space-y-0.5">
        {list?.map((c) => (
          <li
            key={c.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(CREATURE_DRAG_TYPE, c.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            className="group flex items-center gap-1.5 rounded-md py-0.5 pr-0.5 pl-1 hover:bg-accent/40"
          >
            <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden />
            <button
              type="button"
              onClick={() => setSheetId(c.id)}
              title="Abrir a ficha"
              className={cn("min-w-0 flex-1 truncate py-1 text-left text-sm hover:text-primary", c.hidden && "text-muted-foreground")}
            >
              {c.label}
            </button>
            {damageOf(c.state) > 0 && <span className="text-xs text-destructive tabular-nums">−{damageOf(c.state)}</span>}
            <button
              type="button"
              onClick={() => void run(() => setCreatureHiddenAction(c.id, !c.hidden))}
              title={c.hidden ? "Oculta: revelar a todos" : "Revelada: ocultar de novo"}
              aria-label={c.hidden ? `Revelar ${c.label}` : `Ocultar ${c.label}`}
              className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {c.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4 text-primary" />}
            </button>
            <button
              type="button"
              onClick={() => void remove(c)}
              title="Apagar"
              aria-label={`Apagar ${c.label}`}
              className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {picking && <BestiaryDialog tableId={tableId} onClose={() => setPicking(false)} onAdded={() => void reload()} />}
      {sheetId && <CreatureSheetDialog id={sheetId} onClose={() => setSheetId(null)} onChanged={() => void reload()} />}
    </section>
  );
}

type BestiaryEntry = NonNullable<Awaited<ReturnType<typeof bestiaryAction>>>[number];

function BestiaryDialog({ tableId, onClose, onAdded }: { tableId: string; onClose: () => void; onAdded: () => void }) {
  const [list, setList] = useState<BestiaryEntry[] | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    bestiaryAction(tableId).then(setList, () => setList(null));
  }, [tableId]);

  const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const shown = list?.filter((c) => norm(c.name).includes(norm(query.trim())));

  async function add(c: BestiaryEntry) {
    const n = qty[c.slug] ?? 1;
    setBusy(c.slug);
    const r = await addCreaturesAction(tableId, c.slug, n);
    setBusy(null);
    setMessage(r.ok ? { text: `${n} × ${c.name} na mesa (ocultas).`, error: false } : { text: r.error ?? "Não foi possível adicionar.", error: true });
    if (r.ok) onAdded();
  }

  return (
    <Dialog modal={false} open onOpenChange={(o) => !o && onClose()}>
      <DialogContent floating className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <header className="shrink-0 space-y-3 border-b border-border px-6 pt-5 pb-4">
          <div>
            <DialogTitle className="text-xl font-semibold tracking-tight">Bestiário</DialogTitle>
            <DialogDescription className="mt-1">Antagonistas do livro (pp. 329-335). Cada um entra na mesa com estado próprio.</DialogDescription>
          </div>
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar" aria-label="Buscar no Bestiário" className="pl-9" />
          </label>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {list === undefined && <p className="px-3 py-2 text-sm text-muted-foreground">Carregando…</p>}
          {list === null && (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">
              Não foi possível carregar o Bestiário.
            </p>
          )}
          {shown?.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Nada com esse nome.</p>}
          <ul className="divide-y divide-border">
            {shown?.map((c) => (
              <li key={c.slug} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  {c.name}
                  <span className="block text-xs text-muted-foreground">
                    PE {c.pe} · p. {c.sourcePage}
                  </span>
                </span>
                <select
                  aria-label={`Quantos ${c.name}`}
                  value={qty[c.slug] ?? 1}
                  onChange={(e) => setQty((q) => ({ ...q, [c.slug]: Number(e.target.value) }))}
                  className="h-8 rounded-md border border-input bg-card px-2 text-sm tabular-nums"
                >
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
                <Button type="button" size="sm" disabled={busy !== null} onClick={() => void add(c)}>
                  <Plus className="size-4" /> {busy === c.slug ? "…" : "Adicionar"}
                </Button>
              </li>
            ))}
          </ul>
        </div>
        <footer className="shrink-0 border-t border-border px-6 py-3">
          <p role="status" className={cn("min-h-5 text-sm", message?.error ? "text-destructive" : "text-muted-foreground")}>
            {message?.text}
          </p>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

const STATS = ["VEL", "FOR", "ACO", "ADI", "DEF", "ARM"] as const;
const STATS2 = [
  ["VON", "VON"],
  ["INIC", "Iniciativa"],
  ["DET", "Detectar"],
  ["ESG", "Esgueirar-se"],
] as const;
const BASE = { pequena: "Pequena (30 mm)", media: "Média (40 mm)", grande: "Grande (50 mm)" } as const;

/** Ficha completa da criatura (catálogo) com o dano desta instância, que o Mestre marca aqui. */
function CreatureSheetDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const [sheet, setSheet] = useState<CreatureSheet | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // Gravações em fila: cada clique grava o valor inteiro, e a ordem de chegada é a dos cliques.
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    creatureSheetAction(id).then(setSheet, () => setSheet(null));
  }, [id]);

  function save(input: { damage?: number; marks?: number[] }) {
    setSheet((s) => s && { ...s, state: { ...s.state, ...input } });
    queue.current = queue.current.then(async () => {
      const r = await setCreatureDamageAction(id, input).catch(() => ({ ok: false as const, error: "Sem conexão." }));
      setError(r.ok ? null : (r.error ?? "Não foi possível gravar."));
      onChanged();
    });
  }

  const c = sheet?.creature;
  return (
    <Dialog modal={false} open onOpenChange={(o) => !o && onClose()}>
      <DialogContent floating className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <header className="shrink-0 border-b border-border px-6 pt-5 pb-4">
          <DialogTitle className="text-xl font-semibold tracking-tight">{sheet?.label ?? "Criatura"}</DialogTitle>
          <DialogDescription className="mt-1">
            {c ? `PE ${c.pe} · base ${BASE[c.base]} · p. ${c.sourcePage}${sheet?.hidden ? " · oculta" : " · revelada"}` : "Ficha do Bestiário"}
          </DialogDescription>
        </header>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {sheet === undefined && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {sheet === null && (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível abrir a ficha.
            </p>
          )}
          {sheet && c && (
            <>
              <section className="space-y-2">
                <StatRow items={STATS.map((k) => [k, c.stats[k]])} />
                <StatRow items={STATS2.map(([k, label]) => [label, c.stats[k]])} />
                {(c.arc || c.commandRange !== null || c.skills.length > 0) && (
                  <p className="text-sm text-muted-foreground">
                    {[
                      c.arc && `Arcano ${c.arc.value}, ${c.arc.tradition === "tecelao" ? "tecelão da vontade" : "focalizador"}`,
                      c.commandRange !== null && `Alcance de Comando ${c.commandRange}`,
                      c.skills.length > 0 && `Perícias (atributo incluído): ${c.skills.map((s) => `${s.name} ${s.value}`).join(", ")}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Vitalidade</h3>
                {c.vitality.type === "valor" ? (
                  <DamageCounter max={c.vitality.value} damage={sheet.state.damage ?? 0} onChange={(damage) => save({ damage })} />
                ) : (
                  <VitalitySpiral vitality={c.vitality} marks={sheet.state.marks ?? [0, 0, 0, 0, 0, 0]} onMarks={(marks) => save({ marks })} compact />
                )}
                {error && <p className="text-xs text-destructive">{error}</p>}
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Armas</h3>
                <ul className="space-y-1.5 text-sm">
                  {c.weapons.map((w) => (
                    <li key={w.name} className="rounded-md border border-border px-3 py-2">
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <span className="font-medium">
                          {w.name}
                          {w.count > 1 && <span className="text-muted-foreground"> ×{w.count}</span>}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {w.mode === "melee"
                            ? `Corpo-a-corpo · POD ${w.pod} · P+F ${w.podPlusFor}${w.reach ? " · arma de Alcance" : ""}`
                            : `À distância · POD ${w.pod ?? "*"} · ALC ${w.range} · ADE ${w.aoe ?? "—"}`}
                        </span>
                      </div>
                      {w.note && <p className="mt-1 text-xs text-muted-foreground">{w.note}</p>}
                    </li>
                  ))}
                </ul>
              </section>

              {sheet.spells.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Magias</h3>
                  <ul className="space-y-1.5 text-sm">
                    {sheet.spells.map((s) => (
                      <li key={s.spell} className="rounded-md border border-border px-3 py-2">
                        <div className="flex flex-wrap items-baseline gap-x-3">
                          <span className="font-medium">{s.name}</span>
                          <span className="text-muted-foreground tabular-nums">
                            CST {s.cost} · ALC {s.range} · ADE {s.area} · POD {s.pod ?? "—"} · MAN {s.sustainable ? "Sim" : "Não"} · OFE {s.offensive ? "Sim" : "Não"}
                          </span>
                        </div>
                        {s.text && <p className="mt-1 text-xs text-muted-foreground">{s.text}</p>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {c.abilities.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Habilidades</h3>
                  <p className="text-xs text-muted-foreground">Por enquanto só texto: o Mestre aplica e rola à mão.</p>
                  <ul className="space-y-1.5 text-sm">
                    {c.abilities.map((a) => (
                      <li key={a.slug}>
                        <span className="font-medium">{a.name}:</span> <span className="text-muted-foreground">{a.text}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="space-y-1.5 text-sm">
                <p>
                  <span className="font-medium">Espólios:</span> <span className="text-muted-foreground">{c.loot}</span>
                </p>
                <p>
                  <span className="font-medium">Conhecimento:</span> <span className="text-muted-foreground">{c.knowledge}</span>
                </p>
                {c.doubts?.map((d) => (
                  <p key={d} className="text-xs text-muted-foreground">
                    A confirmar: {d}
                  </p>
                ))}
              </section>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StatRow({ items }: { items: (readonly [string, number | null])[] }) {
  return (
    <dl className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-md border border-border px-2 py-1.5 text-center">
          <dt className="text-[11px] tracking-wide text-muted-foreground uppercase">{label}</dt>
          <dd className="font-serif text-lg tabular-nums">{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Vitalidade de valor simples: dano marcado de 0 até o valor (debilitado no máximo). */
function DamageCounter({ max, damage, onChange }: { max: number; damage: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-3">
      <Button type="button" variant="outline" size="icon" aria-label="Tirar 1 de dano" disabled={damage <= 0} onClick={() => onChange(damage - 1)}>
        <Minus className="size-4" />
      </Button>
      <div className="min-w-28 text-center">
        <p className="font-serif text-2xl tabular-nums">
          {max - damage}
          <span className="text-base text-muted-foreground"> / {max}</span>
        </p>
        <p className={cn("text-xs", damage >= max ? "text-destructive" : "text-muted-foreground")}>
          {damage >= max ? "debilitado" : `${damage} de dano`}
        </p>
      </div>
      <Button type="button" variant="outline" size="icon" aria-label="Marcar 1 de dano" disabled={damage >= max} onClick={() => onChange(damage + 1)}>
        <Plus className="size-4" />
      </Button>
    </div>
  );
}
