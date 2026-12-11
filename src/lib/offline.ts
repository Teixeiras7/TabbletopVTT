// Chamada a uma server action vinda do navegador: sem rede (ou erro inesperado do servidor) a promessa falha. Com
// `safe`, ela devolve `fallback` em vez de lançar, e a tela sempre sai do "ocupado" e mostra o erro.
export const OFFLINE = "Sem conexão.";
export const offline = { ok: false as const, error: OFFLINE };

export function safe<T>(call: Promise<T>, fallback: T): Promise<T> {
  return call.catch(() => fallback);
}
