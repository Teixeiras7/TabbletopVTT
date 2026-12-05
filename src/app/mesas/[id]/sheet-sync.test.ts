import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSheetSync, type SaveResult, type SyncFields } from "./sheet-sync";

// Espiral e ações da ficha: o valor clicado aparece na hora e nada de fora o sobrescreve enquanto há clique esperando
// (400 ms) ou gravação no ar naquele campo. Gravações com resposta controlada pelo teste; sem banco.

const m = (n: number) => [n, 0, 0, 0, 0, 0];
const view = (marks: number[], readAt: number, actionsUsed: SyncFields["actionsUsed"] = []) => ({ marks, actionsUsed, readAt });

function setup() {
  const calls: { id: string; patch: Partial<SyncFields>; resolve: (r: SaveResult) => void }[] = [];
  const sync = createSheetSync((id, patch) => new Promise<SaveResult>((resolve) => calls.push({ id, patch, resolve })), 400);
  return { sync, calls };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("espiral e ações: valor clicado não volta", () => {
  it("resposta antiga chegando no meio de cliques seguidos não volta a espiral", async () => {
    const { sync, calls } = setup();
    const off = sync.subscribe("A", () => {}); // ficha aberta
    const v = view(m(0), 0);
    sync.set("A", "marks", m(1));
    await tick(400); // 1º clique gravando
    expect(calls).toHaveLength(1);
    sync.set("A", "marks", m(2)); // 2º clique esperando
    calls[0]!.resolve({ ok: true, state: { marks: m(1) }, savedAt: 10 });
    await tick();
    expect(sync.value("A", "marks", v)).toEqual(m(2));
    await tick(400);
    expect(calls[1]!.patch).toEqual({ marks: m(2) });
    calls[1]!.resolve({ ok: true, state: { marks: m(2) }, savedAt: 20 });
    await tick();
    expect(sync.value("A", "marks", v)).toEqual(m(2));
    off();
  });

  it("ficha recriada com valor antigo (busca/tempo real) enquanto há clique esperando ou gravação no ar", async () => {
    const { sync, calls } = setup();
    const off = sync.subscribe("A", () => {});
    sync.set("A", "marks", m(1));
    sync.receive("A", view(m(0), 5)); // esperando
    expect(sync.value("A", "marks", view(m(0), 5))).toEqual(m(1));
    await tick(400);
    sync.receive("A", view(m(0), 6)); // gravando
    expect(sync.value("A", "marks", view(m(0), 6))).toEqual(m(1));
    calls[0]!.resolve({ ok: true, state: { marks: m(1) }, savedAt: 10 });
    await tick();
    expect(sync.value("A", "marks", view(m(0), 6))).toEqual(m(1));
    off();
  });

  it("busca que começou antes do fim da última gravação daquele campo é descartada", async () => {
    const { sync, calls } = setup();
    const off = sync.subscribe("A", () => {}); // ficha aberta
    sync.set("A", "marks", m(3));
    await tick(400);
    calls[0]!.resolve({ ok: true, state: { marks: m(3) }, savedAt: 100 });
    await tick();
    const stale = view(m(0), 90, ["quick"]);
    sync.receive("A", stale);
    expect(sync.value("A", "marks", stale)).toEqual(m(3));
    expect(sync.value("A", "actionsUsed", stale)).toEqual(["quick"]); // outro campo, sem gravação: aceita
    const fresh = view(m(3), 110);
    sync.receive("A", fresh);
    expect(sync.value("A", "marks", fresh)).toEqual(m(3));
    off();
  });

  it("ficha recriada logo depois da gravação: a nova continua protegida contra a busca velha", async () => {
    const { sync, calls } = setup();
    const offOld = sync.subscribe("A", () => {});
    sync.set("A", "marks", m(2));
    await tick(400);
    calls[0]!.resolve({ ok: true, state: { marks: m(2) }, savedAt: 100 });
    await tick();
    offOld(); // a antiga sai e a nova entra no mesmo ciclo
    const stale = view(m(0), 90);
    sync.receive("A", stale);
    const offNew = sync.subscribe("A", () => {});
    await tick();
    expect(sync.value("A", "marks", stale)).toEqual(m(2));
    offNew();
  });

  it("outro navegador: valor de fora aceito sem pendência, ignorado com pendência", async () => {
    const { sync, calls } = setup();
    const off = sync.subscribe("A", () => {});
    expect(sync.value("A", "marks", view(m(5), 50))).toEqual(m(5));
    sync.set("A", "marks", m(1));
    expect(sync.value("A", "marks", view(m(4), 60))).toEqual(m(1));
    await tick(400);
    calls[0]!.resolve({ ok: true, state: { marks: m(1) }, savedAt: 70 });
    await tick();
    const later = view(m(4), 80); // o outro navegador gravou depois
    sync.receive("A", later);
    expect(sync.value("A", "marks", later)).toEqual(m(4));
    off();
  });

  it("cliques seguidos viram uma gravação só, com o último valor de cada campo", async () => {
    const { sync, calls } = setup();
    sync.set("A", "marks", m(1));
    sync.set("A", "actionsUsed", ["quick"]);
    sync.set("A", "marks", m(2));
    await tick(399);
    expect(calls).toHaveLength(0);
    await tick(1);
    expect(calls.map((c) => c.patch)).toEqual([{ marks: m(2), actionsUsed: ["quick"] }]);
  });

  it("gravação recusada: volta ao valor do servidor e avisa", async () => {
    const { sync, calls } = setup();
    const onResult = vi.fn();
    sync.set("A", "marks", m(1), { onResult });
    await tick(400);
    calls[0]!.resolve({ ok: false });
    await tick();
    expect(onResult).toHaveBeenCalledWith(false, true);
    expect(sync.value("A", "marks", view(m(0), 1))).toEqual(m(0));
  });

  it("não mistura personagens e limpa a entrada quando não há mais nada pendente", async () => {
    const { sync, calls } = setup();
    sync.set("A", "marks", m(1));
    expect(sync.value("B", "marks", view(m(2), 0))).toEqual(m(2));
    expect(sync.hasEntry("B")).toBe(false);
    await tick(400);
    expect(calls.map((c) => c.id)).toEqual(["A"]);
    calls[0]!.resolve({ ok: true, state: { marks: m(1) }, savedAt: 10 });
    await tick();
    expect(sync.hasEntry("A")).toBe(false); // ficha fechada: nada a proteger

    const off = sync.subscribe("A", () => {});
    sync.set("A", "marks", m(2));
    await tick(400);
    calls[1]!.resolve({ ok: true, state: { marks: m(2) }, savedAt: 20 });
    await tick();
    expect(sync.hasEntry("A")).toBe(true); // ficha aberta: guarda o valor até chegar uma busca nova
    sync.receive("A", view(m(2), 30));
    expect(sync.hasEntry("A")).toBe(false);
    off();
  });
});
