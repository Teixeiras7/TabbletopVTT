"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Eye, EyeOff, GripVertical, Minus, Plus, Search, Skull, Trash2 } from "lucide-react";
import { confirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { CreatureEntry, CreatureVitality } from "@/lib/catalog/schemas";
import { ATTRIBUTE_LABELS, WEAKENED_EFFECT, spiralBranches, spiralStatus } from "@/lib/engine/character";
import { creatureDamage, type CreatureState } from "@/lib/engine/creature";
import { CREATURE_DRAG_TYPE, OPEN_SHEET_EVENT, SCENE_CHANGED_EVENT, type OpenSheetDetail } from "@/lib/mesas/map";
import { IMAGE_HINT, prepareImage } from "@/lib/mesas/prepare-image";
import type { BestiaryEntry, CreatureListItem, CreatureSheet } from "@/lib/mesas/creatures";
import { cn } from "@/lib/utils";
import {
  addCreaturesAction,
  bestiaryAction,
  creatureSheetAction,
  listCreaturesAction,
  removeCreatureAction,
  setCreatureDamageAction,
  setCreatureHiddenAction,
  uploadCreatureImageAction,
} from "./mestre-actions";
import { Chip } from "./sheet-combat";
import { Avatar } from "./sheet-ficha";
import { VitalitySpiral } from "./vitality-spiral";

type Result = { ok: boolean; error?: string };
/** Revelar, ocultar e apagar mudam o mapa: ele busca na hora (o aviso do Realtime também chega). */
const sceneChanged = () => window.dispatchEvent(new Event(SCENE_CHANGED_EVENT));
const NO_MARKS = [0, 0, 0, 0, 0, 0];

/** Quanto resta, para a linha da lista: por aspecto na espiral ("FIS 8/10 · …"), PV no valor simples. */
function healthOf(v: CreatureVitality, state: CreatureState) {
  if (v.type === "valor") {
    const damage = creatureDamage(v, state).state.damage ?? 0;
    return { text: `${v.value - damage}/${v.value} PV`, hurt: damage > 0 };
  }
  const status = spiralStatus(spiralBranches(v), state.marks ?? NO_MARKS);
  return {
    text: status.aspects.map((a) => `${a.aspect} ${a.remaining}/${a.total}`).join(" · "),
    hurt: status.aspects.some((a) => a.remaining < a.total),
  };
}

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

  // Lápis ou duplo clique num token de criatura no mapa (só o Mestre recebe o menu): abre a ficha dela.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<OpenSheetDetail>).detail;
      if (detail.kind === "criatura") setSheetId(detail.id);
    };
    window.addEventListener(OPEN_SHEET_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SHEET_EVENT, onOpen);
  }, []);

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
        {list?.map((c) => {
          const health = c.vitality && healthOf(c.vitality, c.state);
          return (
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
              <Avatar name={c.label} imageUrl={c.imageUrl} className={cn("size-8 shrink-0 rounded-full object-cover text-sm", c.hidden && "opacity-60")} />
              <button
                type="button"
                onClick={() => setSheetId(c.id)}
                title="Abrir a ficha"
                className={cn("min-w-0 flex-1 py-1 text-left text-sm hover:text-primary", c.hidden && "text-muted-foreground")}
              >
                <span className="block truncate">{c.label}</span>
                {health && (
                  <span className={cn("block truncate text-xs tabular-nums", health.hurt ? "text-destructive" : "text-muted-foreground")}>{health.text}</span>
                )}
              </button>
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
          );
        })}
      </ul>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {picking && <BestiaryDialog tableId={tableId} onClose={() => setPicking(false)} onAdded={() => void reload()} />}
      {sheetId && <CreatureSheetDialog id={sheetId} onClose={() => setSheetId(null)} onChanged={() => void reload()} />}
    </section>
  );
}

/**
 * Bestiário: lista à esquerda e a ficha completa (somente leitura) da criatura escolhida à direita. Passar o mouse
 * ou tocar mostra a ficha; "Adicionar" fica embaixo dela. No celular a ficha ocupa a janela, com "Voltar".
 */
function BestiaryDialog({ tableId, onClose, onAdded }: { tableId: string; onClose: () => void; onAdded: () => void }) {
  const [list, setList] = useState<BestiaryEntry[] | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    bestiaryAction(tableId).then(setList, () => setList(null));
  }, [tableId]);

  const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const shown = list?.filter((e) => norm(e.creature.name).includes(norm(query.trim())));
  const entry = list?.find((e) => e.creature.slug === selected);

  function pick(slug: string) {
    if (slug === selected) return;
    setSelected(slug);
    setQty(1);
    setMessage(null);
  }

  async function add(c: CreatureEntry) {
    setBusy(true);
    const r = await addCreaturesAction(tableId, c.slug, qty);
    setBusy(false);
    setMessage(r.ok ? { text: `${qty} × ${c.name} na mesa (ocultas).`, error: false } : { text: r.error ?? "Não foi possível adicionar.", error: true });
    if (r.ok) onAdded();
  }

  return (
    <Dialog modal={false} open onOpenChange={(o) => !o && onClose()}>
      <DialogContent floating className="flex h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <header className="shrink-0 border-b border-border px-6 pt-5 pb-4">
          <DialogTitle className="text-xl font-semibold tracking-tight">Bestiário</DialogTitle>
          <DialogDescription className="mt-1">Antagonistas do livro (pp. 329-335). Veja a ficha antes de adicionar; cada um entra com estado próprio.</DialogDescription>
        </header>
        <div className="grid min-h-0 flex-1 md:grid-cols-[16rem_minmax(0,1fr)]">
          <nav aria-label="Criaturas do Bestiário" className={cn("flex min-h-0 flex-col border-border md:border-r", entry && "max-md:hidden")}>
            <label className="relative m-3 block">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar" aria-label="Buscar no Bestiário" className="pl-9" />
            </label>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
              {list === undefined && <p className="px-3 py-2 text-sm text-muted-foreground">Carregando…</p>}
              {list === null && (
                <p role="alert" className="px-3 py-2 text-sm text-destructive">
                  Não foi possível carregar o Bestiário.
                </p>
              )}
              {shown?.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Nada com esse nome.</p>}
              <ul>
                {shown?.map(({ creature: c }) => (
                  <li key={c.slug}>
                    <button
                      type="button"
                      onClick={() => pick(c.slug)}
                      onPointerEnter={(e) => e.pointerType === "mouse" && pick(c.slug)}
                      aria-current={c.slug === selected}
                      className={cn(
                        "w-full rounded-md px-3 py-2 text-left text-sm hover:bg-accent/50",
                        c.slug === selected && "bg-accent text-accent-foreground",
                      )}
                    >
                      {c.name}
                      <span className="block text-xs text-muted-foreground">
                        PE {c.pe} · {c.vitality.type === "espiral" ? "espiral vital" : `vitalidade ${c.vitality.value}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </nav>

          <div className={cn("flex min-h-0 flex-col", !entry && "max-md:hidden")}>
            {entry ? (
              <>
                <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
                  <div>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground md:hidden"
                    >
                      <ArrowLeft className="size-4" /> Voltar
                    </button>
                    <div className="flex items-center gap-3">
                      {entry.imageUrl && <Avatar name={entry.creature.name} imageUrl={entry.imageUrl} className="size-14 shrink-0 rounded-full object-cover" />}
                      <div>
                        <h3 className="text-lg font-semibold tracking-tight">{entry.creature.name}</h3>
                        <p className="text-sm text-muted-foreground">{subtitle(entry.creature)}</p>
                      </div>
                    </div>
                  </div>
                  <CreatureSheetBody
                    creature={entry.creature}
                    spells={entry.spells}
                    vitality={
                      entry.creature.vitality.type === "valor" ? (
                        <p className="text-sm">
                          <span className="font-serif text-2xl tabular-nums">{entry.creature.vitality.value}</span>
                          <span className="text-muted-foreground"> pontos de vitalidade</span>
                        </p>
                      ) : (
                        <SpiralWithNote vitality={entry.creature.vitality} marks={NO_MARKS} />
                      )
                    }
                  />
                </div>
                <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-border px-6 py-3">
                  <select
                    aria-label={`Quantos ${entry.creature.name}`}
                    value={qty}
                    onChange={(e) => setQty(Number(e.target.value))}
                    className="h-8 rounded-md border border-input bg-card px-2 text-sm tabular-nums"
                  >
                    {Array.from({ length: 10 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                  <Button type="button" size="sm" disabled={busy} onClick={() => void add(entry.creature)}>
                    <Plus className="size-4" /> {busy ? "Adicionando…" : "Adicionar à mesa"}
                  </Button>
                  <p role="status" className={cn("min-w-0 flex-1 text-sm", message?.error ? "text-destructive" : "text-muted-foreground")}>
                    {message?.text}
                  </p>
                </footer>
              </>
            ) : (
              <p className="m-auto px-6 text-center text-sm text-muted-foreground">Passe o mouse ou toque numa criatura para ver a ficha.</p>
            )}
          </div>
        </div>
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
const subtitle = (c: CreatureEntry) => `PE ${c.pe} · base ${BASE[c.base]} · p. ${c.sourcePage}`;

/** Ficha completa da criatura (catálogo) com o dano desta instância, que o Mestre marca aqui. */
function CreatureSheetDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const [sheet, setSheet] = useState<CreatureSheet | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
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

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !sheet) return;
    setUploading(true);
    const prepared = await prepareImage(file, "character"); // até 512 px, WebP: serve ao token e à lista
    const data = new FormData();
    if (prepared.ok) data.set("file", prepared.file);
    const r = prepared.ok
      ? await uploadCreatureImageAction(sheet.tableId, sheet.creature.slug, data).catch(() => ({ ok: false as const, error: "Sem conexão." }))
      : { ok: false as const, error: prepared.message };
    setUploading(false);
    setImageError(r.ok ? null : r.error);
    if (r.ok) {
      setSheet((s) => s && { ...s, imageUrl: r.imageUrl });
      onChanged();
      sceneChanged();
    }
  }

  const c = sheet?.creature;
  return (
    <Dialog modal={false} open onOpenChange={(o) => !o && onClose()}>
      <DialogContent floating className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <header className="flex shrink-0 items-center gap-4 border-b border-border px-6 pt-5 pb-4">
          {sheet && (
            <label className="group relative shrink-0 cursor-pointer" title={sheet.imageUrl ? "Trocar imagem" : "Enviar imagem"}>
              <Avatar name={sheet.label} imageUrl={sheet.imageUrl} className="size-16 rounded-full object-cover" />
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background/70 text-[11px] font-medium opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                {uploading ? "Enviando…" : sheet.imageUrl ? "Trocar" : "Imagem"}
              </span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading} onChange={upload} aria-label="Imagem desta criatura na mesa" />
            </label>
          )}
          <div className="min-w-0">
            <DialogTitle className="text-xl font-semibold tracking-tight">{sheet?.label ?? "Criatura"}</DialogTitle>
            <DialogDescription className="mt-1">{c ? `${subtitle(c)}${sheet?.hidden ? " · oculta" : " · revelada"}` : "Ficha do Bestiário"}</DialogDescription>
            {sheet && <p className="mt-1 text-xs text-muted-foreground">Imagem de todas as criaturas deste tipo na mesa. {IMAGE_HINT.character}</p>}
            {imageError && <p role="alert" className="mt-1 text-xs text-destructive">{imageError}</p>}
          </div>
        </header>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {sheet === undefined && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {sheet === null && (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível abrir a ficha.
            </p>
          )}
          {sheet && c && (
            <CreatureSheetBody
              creature={c}
              spells={sheet.spells}
              vitality={
                <>
                  {c.vitality.type === "valor" ? (
                    <DamageCounter max={c.vitality.value} damage={sheet.state.damage ?? 0} onChange={(damage) => save({ damage })} />
                  ) : (
                    <SpiralWithNote vitality={c.vitality} marks={sheet.state.marks ?? NO_MARKS} onMarks={(marks) => save({ marks })} />
                  )}
                  <VitalityEffects vitality={c.vitality} state={sheet.state} />
                  {error && <p className="text-xs text-destructive">{error}</p>}
                </>
              }
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A espiral dos personagens, com o aviso de que a divisão entre os ramos é hipótese (plano-combate §6). */
function SpiralWithNote(props: { vitality: Extract<CreatureVitality, { type: "espiral" }>; marks: number[]; onMarks?: (m: number[]) => void }) {
  return (
    <div className="space-y-2">
      <VitalitySpiral {...props} compact />
      <p className="text-xs text-muted-foreground">
        Totais por aspecto do livro. A divisão entre os ramos é hipótese, a confirmar: metade para cada ramo, a sobra no de número menor.
      </p>
    </div>
  );
}

/**
 * O que o dano causa (p. 212): aspecto enfraquecido na espiral; sem vitalidade, debilitado e incapacitado. Por
 * enquanto só mostra; os cálculos usam isso quando houver ataque (fatia 4).
 */
function VitalityEffects({ vitality, state }: { vitality: CreatureVitality; state: CreatureState }) {
  const { debilitated, weakened } = creatureDamage(vitality, state);
  if (!debilitated && weakened.length === 0) return null;
  return (
    <div className="space-y-2">
      {debilitated ? (
        <Chip tag="Debilitado e incapacitado" text="Sem vitalidade: não age e não tem alcance de comando (p. 212). Coadjuvante pode ser dado como destruído." bad />
      ) : (
        weakened.map((a) => <Chip key={a} tag="Enfraquecido" text={`${ATTRIBUTE_LABELS[a]}: ${WEAKENED_EFFECT[a]}`} bad />)
      )}
    </div>
  );
}

/** O corpo da ficha (atributos, vitalidade, armas, magias, habilidades, espólios), igual na prévia e na instância. */
function CreatureSheetBody({ creature: c, spells, vitality }: { creature: CreatureEntry; spells: CreatureSheet["spells"]; vitality: ReactNode }) {
  return (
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
        {vitality}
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

      {spells.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Magias</h3>
          <ul className="space-y-1.5 text-sm">
            {spells.map((s) => (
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
        <p className={cn("text-xs", damage >= max ? "text-destructive" : "text-muted-foreground")}>{damage >= max ? "sem vitalidade" : `${damage} de dano`}</p>
      </div>
      <Button type="button" variant="outline" size="icon" aria-label="Marcar 1 de dano" disabled={damage >= max} onClick={() => onChange(damage + 1)}>
        <Plus className="size-4" />
      </Button>
    </div>
  );
}
