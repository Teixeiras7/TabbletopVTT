// Espiral e ações da ficha: gravação com espera e proteção do valor clicado. Fica fora do componente (uma entrada
// por personagem, no módulo) porque a ficha é recriada a cada busca nova (modal e janela separada) e a espera, a
// fila e o que está no ar não podem se perder nisso.
//
// Regra, por campo (marks, actionsUsed):
// - o valor clicado aparece na hora;
// - enquanto há clique esperando (400 ms) ou gravação no ar naquele campo, nada de fora o sobrescreve (resposta
//   antiga, ficha recriada, aviso de outro navegador);
// - quando a última gravação do campo termina, vale o servidor: a resposta dela, ou uma busca que COMEÇOU depois
//   do fim dela (busca anterior pode ter lido o valor antigo e é descartada para aquele campo). Os instantes vêm
//   do servidor (`readAt` da ficha, `savedAt` da gravação), então não dependem do relógio do navegador.
// - gravação recusada: o campo volta ao valor do servidor (e quem chama busca a ficha de novo).
import type { TurnSpend } from "@/lib/engine/character";

export type SyncFields = { marks: number[]; actionsUsed: TurnSpend[] };
type Field = keyof SyncFields;
type View = SyncFields & { readAt: number };
export type SaveResult = { ok: boolean; state?: Partial<SyncFields>; savedAt?: number };
/** `idle`: não sobrou nada esperando nem no ar para o personagem (hora de avisar os outros). */
type Hooks = { onResult?: (ok: boolean, idle: boolean) => void };

type Entry = {
  /** Último valor clicado de cada campo ainda não confirmado (clique esperando ou gravação no ar). */
  local: Partial<SyncFields>;
  draft: Partial<SyncFields>;
  inflight: Record<Field, number>;
  /** Fim da última gravação de cada campo, com o valor gravado: vale até chegar uma busca começada depois. */
  confirmed: { [F in Field]?: { value: SyncFields[F]; savedAt: number } };
  timer: ReturnType<typeof setTimeout> | null;
  queue: Promise<unknown>;
  hooks: Hooks;
};

const FIELDS: Field[] = ["marks", "actionsUsed"];

export function createSheetSync(save: (id: string, patch: Partial<SyncFields>) => Promise<SaveResult>, delay = 400) {
  const entries = new Map<string, Entry>();
  const listeners = new Map<string, Set<() => void>>();
  const versions = new Map<string, number>();
  let version = 0;

  const entry = (id: string) => {
    let e = entries.get(id);
    if (!e) {
      e = { local: {}, draft: {}, inflight: { marks: 0, actionsUsed: 0 }, confirmed: {}, timer: null, queue: Promise.resolve(), hooks: {} };
      entries.set(id, e);
    }
    return e;
  };
  const notify = (id: string) => {
    versions.set(id, ++version);
    for (const fn of listeners.get(id) ?? []) fn();
  };
  const pending = (e: Entry, f: Field) => f in e.draft || e.inflight[f] > 0;
  const idle = (e: Entry) => !e.timer && !FIELDS.some((f) => pending(e, f));
  /** Sem nada pendente (e, com a ficha fechada, sem valor a proteger): a entrada sai. */
  const cleanup = (id: string, dropIfClosed = true) => {
    const e = entries.get(id);
    if (!e || !idle(e)) return;
    if (dropIfClosed && !listeners.get(id)?.size) e.confirmed = {};
    if (Object.keys(e.confirmed).length === 0) entries.delete(id);
  };

  function flush(id: string) {
    const e = entries.get(id);
    if (!e) return;
    if (e.timer) clearTimeout(e.timer);
    e.timer = null;
    const patch = e.draft;
    e.draft = {};
    const fields = FIELDS.filter((f) => f in patch);
    if (fields.length === 0) return cleanup(id);
    for (const f of fields) e.inflight[f]++;
    const send = async () => {
      const r = await save(id, patch).catch((): SaveResult => ({ ok: false }));
      for (const f of fields) {
        e.inflight[f]--;
        if (pending(e, f)) continue; // ainda há clique ou gravação mais nova: o valor clicado continua valendo
        delete e.local[f];
        const value = r.state?.[f];
        if (r.ok && value !== undefined && r.savedAt !== undefined) e.confirmed[f] = { value, savedAt: r.savedAt } as never;
        else delete e.confirmed[f];
      }
      e.hooks.onResult?.(r.ok, idle(e));
      cleanup(id);
      notify(id);
    };
    e.queue = e.queue.then(send, send); // uma gravação por vez por personagem
  }

  return {
    /** Clique: aparece na hora e grava depois de `delay` sem novos cliques (o último valor de cada campo). */
    set<F extends Field>(id: string, field: F, value: SyncFields[F], hooks: Hooks = {}) {
      const e = entry(id);
      e.hooks = hooks;
      e.local[field] = value;
      e.draft[field] = value;
      if (e.timer) clearTimeout(e.timer);
      e.timer = setTimeout(() => flush(id), delay);
      notify(id);
    },
    /** Grava agora o que está esperando (sair da página / trocar de aba). */
    flush,
    flushAll() {
      for (const id of entries.keys()) flush(id);
    },
    /** O que a tela mostra no campo, dada a ficha vinda do servidor. */
    value<F extends Field>(id: string, field: F, view: View): SyncFields[F] {
      const e = entries.get(id);
      if (!e) return view[field];
      if (field in e.local) return e.local[field] as SyncFields[F];
      const c = e.confirmed[field];
      return c && view.readAt < c.savedAt ? (c.value as SyncFields[F]) : view[field];
    },
    /** Chegou uma ficha do servidor: o que foi confirmado antes do início dessa busca já está nela. */
    receive(id: string, view: View) {
      const e = entries.get(id);
      if (!e) return;
      for (const f of FIELDS) if ((e.confirmed[f]?.savedAt ?? Infinity) <= view.readAt) delete e.confirmed[f];
      cleanup(id, false); // pode chegar antes da ficha recriada se inscrever: não solta a proteção por isso
    },
    subscribe(id: string, fn: () => void) {
      const set = listeners.get(id) ?? new Set();
      set.add(fn);
      listeners.set(id, set);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(id);
        // Ficha recriada: a antiga sai e a nova entra no mesmo ciclo do React. Só limpa se ninguém voltou.
        queueMicrotask(() => cleanup(id));
      };
    },
    /** Para useSyncExternalStore: muda sempre que algo do personagem muda. */
    version(id: string) {
      return versions.get(id) ?? 0;
    },
    hasEntry(id: string) {
      return entries.has(id);
    },
  };
}
