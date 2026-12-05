import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { safeRedirectTarget } from "@/lib/auth/redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Só os tipos que o cadastro por e-mail gera; qualquer outro é ignorado.
const CONFIRM_TYPES: readonly string[] = ["signup", "email"];

/**
 * Link de confirmação de e-mail (emailRedirectTo em cadastro/actions.ts). Com o modelo padrão do Supabase (PKCE),
 * o Supabase confirma o e-mail e manda para cá com ?code=; se a troca pela sessão falhar (link aberto em outro
 * navegador, sem o verificador do cadastro), o e-mail já está confirmado e basta entrar. Com modelo próprio,
 * chega ?token_hash=&type=. `next` só aceita caminho interno.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const next = safeRedirectTarget(searchParams.get("next"));

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return NextResponse.redirect(new URL(error ? "/login?confirmed=1" : next, origin));
  }

  if (tokenHash && type && CONFIRM_TYPES.includes(type)) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }

  return NextResponse.redirect(new URL("/login?error=confirm_failed", origin));
}
