import { describe, expect, it } from "vitest";
import { OFFLINE, offline, safe } from "./offline";

describe("safe (server action sem rede)", () => {
  it("devolve o resultado da ação quando ela responde", async () => {
    await expect(safe(Promise.resolve({ ok: true }), offline)).resolves.toEqual({ ok: true });
    await expect(safe(Promise.resolve(false), true)).resolves.toBe(false);
  });

  it("sem rede (a promessa falha) devolve o valor de falha em vez de lançar", async () => {
    await expect(safe(Promise.reject(new TypeError("Failed to fetch")), offline)).resolves.toEqual({ ok: false, error: OFFLINE });
    await expect(safe(Promise.reject(new Error("x")), false)).resolves.toBe(false);
  });
});
