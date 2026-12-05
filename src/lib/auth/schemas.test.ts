import { describe, expect, it } from "vitest";
import { isEmailLogin, loginSchema, signUpSchema } from "./schemas";

describe("entrar com e-mail ou apelido", () => {
  it("com @ é e-mail; sem @ é apelido", () => {
    expect(isEmailLogin("joao@exemplo.com")).toBe(true);
    expect(isEmailLogin("João Victor")).toBe(false);
  });

  it("aceita apelido com espaço e acento, e tira os espaços das pontas", () => {
    const r = loginSchema.safeParse({ login: "  João Victor ", password: "x" });
    expect(r.success && r.data.login).toBe("João Victor");
    expect(loginSchema.safeParse({ login: "   ", password: "x" }).success).toBe(false);
  });

  it("apelido do cadastro não pode ter @ (não pode parecer e-mail)", () => {
    const base = { email: "a@exemplo.com", password: "senha1234" };
    expect(signUpSchema.safeParse({ ...base, displayName: "Thomas" }).success).toBe(true);
    expect(signUpSchema.safeParse({ ...base, displayName: "tho@mas" }).success).toBe(false);
  });
});
