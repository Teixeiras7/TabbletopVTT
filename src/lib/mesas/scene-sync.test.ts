import { describe, expect, it } from "vitest";
import { initialSync, onNotice, onRefresh, onResponse, sheetsChanged } from "./scene-sync";

describe("sincronia do mapa (aviso → busca → aplica)", () => {
  it("aviso com versão maior busca; igual ou menor ignora", () => {
    const s = initialSync(5);
    expect(onNotice(s, 5).fetch).toBe(false);
    expect(onNotice(s, 4).fetch).toBe(false);
    expect(onNotice(s, 6).fetch).toBe(true);
  });

  it("aviso no meio de uma busca não abre outra; ao chegar a resposta, busca de novo", () => {
    let s = onNotice(initialSync(5), 6).state; // buscando
    const second = onNotice(s, 7);
    expect(second.fetch).toBe(false);
    s = second.state;
    const r = onResponse(s, 6); // a resposta é da foto 6, mas já se sabe da 7
    expect(r.apply).toBe(true);
    expect(r.fetch).toBe(true);
    const last = onResponse(r.state, 7);
    expect(last.apply).toBe(true);
    expect(last.fetch).toBe(false);
  });

  it("resposta mais velha que a já aplicada é descartada", () => {
    let s = onNotice(initialSync(5), 8).state;
    s = onResponse(s, 8).state; // aplicada 8
    s = onRefresh(s).state; // reconectou: busca
    const old = onResponse(s, 7);
    expect(old.apply).toBe(false);
    expect(old.state.applied).toBe(8);
  });

  it("reconectar ou voltar para a aba busca mesmo sem aviso; durante uma busca, só marca para buscar de novo", () => {
    const s = initialSync(3);
    const r = onRefresh(s);
    expect(r.fetch).toBe(true);
    const again = onRefresh(r.state);
    expect(again.fetch).toBe(false);
    expect(onResponse(again.state, 3).fetch).toBe(true);
  });

  it("erro na busca (resposta null) não tenta na hora (sem laço) e o próximo aviso busca", () => {
    const s = onNotice(initialSync(1), 2).state;
    const r = onResponse(s, null);
    expect(r.apply).toBe(false);
    expect(r.fetch).toBe(false);
    expect(onNotice(r.state, 3).fetch).toBe(true);
  });
});

describe("aviso para as fichas", () => {
  const c = (round: number, turn: number) => ({ round, turn, order: [] });
  it("só quando o combate começa, termina, ou a rodada ou a vez mudam", () => {
    expect(sheetsChanged(null, c(1, 0))).toBe(true);
    expect(sheetsChanged(c(1, 0), null)).toBe(true);
    expect(sheetsChanged(c(1, 0), c(1, 1))).toBe(true);
    expect(sheetsChanged(c(1, 1), c(2, 1))).toBe(true);
    expect(sheetsChanged(c(1, 1), c(1, 1))).toBe(false);
    expect(sheetsChanged(null, null)).toBe(false);
  });
});
