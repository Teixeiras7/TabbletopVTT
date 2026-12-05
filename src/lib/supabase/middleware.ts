import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { clientEnv } from "@/lib/env.client";

const PROTECTED_PREFIXES = ["/mesas"];

/**
 * Roda em todo request (exceto assets estáticos, ver matcher em
 * middleware.ts). Duas responsabilidades:
 *  1. renovar o token de sessão do Supabase e regravar os cookies antes que
 *     expirem (é isso que mantém "permanecer autenticado" funcionando);
 *  2. bloquear no edge o acesso a rotas protegidas sem sessão válida, antes
 *     mesmo de a página renderizar.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          supabaseResponse = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            supabaseResponse.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // getClaims() valida a assinatura do JWT (e renova a sessão vencida). Com chaves assimétricas (JWT Keys no painel)
  // valida localmente, sem ida ao servidor de Auth; com a chave HS256 antiga ainda consulta o Auth. Aqui só decide
  // o redirecionamento: a autorização de verdade é o getUser() do requireUser, que pega sessão revogada na hora.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;

  const isProtected = PROTECTED_PREFIXES.some((prefix) =>
    request.nextUrl.pathname.startsWith(prefix),
  );

  if (isProtected && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirectTo", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  return supabaseResponse;
}
