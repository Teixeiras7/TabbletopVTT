"use server";

import { redirect } from "next/navigation";
import { signUpSchema } from "@/lib/auth/schemas";
import { mapAuthError } from "@/lib/auth/errors";
import { fieldErrorsOf } from "@/lib/forms";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isNicknameTaken } from "@/lib/db/profiles";
import { siteUrl } from "@/lib/site-url";

export type SignUpState = {
  status: "idle" | "error" | "confirm_email";
  message?: string;
  fieldErrors?: Partial<Record<"displayName" | "email" | "password", string>>;
};

export async function signUpAction(
  _prevState: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const parsed = signUpSchema.safeParse({
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error) };
  }

  const { displayName, email, password } = parsed.data;
  // O apelido serve para entrar, então é único (o índice perfis_apelido_unico garante também no banco).
  if (await isNicknameTaken(displayName)) {
    return { status: "error", fieldErrors: { displayName: "Esse apelido já está em uso. Escolha outro." } };
  }
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: displayName },
      emailRedirectTo: `${siteUrl()}/auth/confirm`,
    },
  });

  if (error) {
    // O perfil nasce na trigger do banco junto com a conta: apelido repetido num cadastro simultâneo desfaz tudo e
    // volta aqui como erro do Supabase.
    if (await isNicknameTaken(displayName)) {
      return { status: "error", fieldErrors: { displayName: "Esse apelido já está em uso. Escolha outro." } };
    }
    return { status: "error", message: mapAuthError(error) };
  }

  if (!data.user) {
    return { status: "error", message: "Não foi possível criar a conta. Tente novamente." };
  }

  // E-mail já cadastrado: o Supabase devolve um usuário "fake" sem erro (não revela quais e-mails existem), e a
  // tela mostra o mesmo "confirme seu e-mail". O perfil de quem é novo já foi criado pela trigger do banco.
  if (!data.session) {
    return { status: "confirm_email" };
  }

  redirect("/mesas");
}
