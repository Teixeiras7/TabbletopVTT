import "server-only";

/**
 * Endereço fixo do site, para links que saem do servidor (confirmação de e-mail, convite). Nunca vem do request
 * (cabeçalho Host/X-Forwarded-Host pode ser forjado). Na Vercel, SITE_URL é obrigatória; localmente, o padrão é
 * http://localhost:3000.
 */
export function siteUrl(): string {
  const fixed = process.env.SITE_URL?.trim();
  if (fixed) return fixed.replace(/\/+$/, "");
  if (process.env.VERCEL) throw new Error("SITE_URL não configurada na Vercel.");
  return "http://localhost:3000";
}
