import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Link do e-mail de confirmação. Modelo padrão do Supabase (PKCE): o Supabase confirma e manda para cá com ?code=.
const auth = { exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn() };
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth }) }));
const { GET } = await import("./route");

const go = async (query: string) => {
  const res = await GET(new NextRequest(`http://localhost:3000/auth/confirm${query}`));
  const to = new URL(res.headers.get("location")!);
  return to.pathname + to.search;
};

beforeEach(() => {
  auth.exchangeCodeForSession.mockReset().mockResolvedValue({ error: null });
  auth.verifyOtp.mockReset().mockResolvedValue({ error: null });
});

describe("/auth/confirm", () => {
  it("?code= (modelo padrão): troca pela sessão e entra", async () => {
    expect(await go("?code=abc")).toBe("/mesas");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("abc");
    expect(await go("?code=abc&next=/mesas/123")).toBe("/mesas/123");
  });

  it("?code= aberto em outro navegador: e-mail já confirmado, pede login (não é erro)", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { message: "code verifier missing" } });
    expect(await go("?code=abc")).toBe("/login?confirmed=1");
  });

  it("next só aceita caminho interno", async () => {
    for (const evil of ["https://mau.example", "//mau.example", "/\\mau.example", "javascript:alert(1)"]) {
      expect(await go(`?code=abc&next=${encodeURIComponent(evil)}`)).toBe("/mesas");
    }
  });

  it("token_hash continua valendo; link com erro do Supabase ou sem nada: confirmação falhou", async () => {
    expect(await go("?token_hash=h&type=signup")).toBe("/mesas");
    expect(await go("?error=access_denied&error_code=otp_expired")).toBe("/login?error=confirm_failed");
    expect(await go("")).toBe("/login?error=confirm_failed");
  });
});
