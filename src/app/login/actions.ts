"use server";

import { redirect } from "next/navigation";
import { isEmailLogin, loginSchema } from "@/lib/auth/schemas";
import { emailForNickname } from "@/lib/db/profiles";
import { mapAuthError } from "@/lib/auth/errors";
import { safeRedirectTarget } from "@/lib/auth/redirect";
import { fieldErrorsOf } from "@/lib/forms";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const WRONG_LOGIN = "E-mail/apelido ou senha incorretos.";

export type LoginState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Partial<Record<"login" | "password", string>>;
};

export async function loginAction(
  _prevState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    login: formData.get("login"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const { login, password } = parsed.data;
  // Apelido: o servidor acha o e-mail da conta. Apelido que não existe responde igual a senha errada.
  const email = isEmailLogin(login) ? login : await emailForNickname(login);
  if (!email) return { status: "error", message: WRONG_LOGIN };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { status: "error", message: mapAuthError(error) };
  }

  redirect(safeRedirectTarget(formData.get("redirectTo")));
}
