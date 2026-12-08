import { seenTurn, type CombatState } from "@/lib/engine/combat";

// Sincronia do mapa no navegador (puro, sem rede): o Realtime de `cenas` só traz o número da versão; o mapa busca o
// resto (sceneView) e aplica. Uma busca por vez; aviso no meio marca "buscar de novo"; resposta mais velha que a
// já aplicada é descartada (buscas podem voltar fora de ordem).

export type SyncState = { applied: number; seen: number; loading: boolean; again: boolean };
type Step = { state: SyncState; fetch: boolean };

export const initialSync = (version: number): SyncState => ({ applied: version, seen: version, loading: false, again: false });

/** Começa uma busca agora, ou marca para depois se já há uma em andamento. */
const request = (s: SyncState): Step => (s.loading ? { state: { ...s, again: true }, fetch: false } : { state: { ...s, loading: true }, fetch: true });

/** Chegou aviso de versão (Realtime da cena). */
export function onNotice(s: SyncState, version: number): Step {
  const next = { ...s, seen: Math.max(s.seen, version) };
  return version > s.applied ? request(next) : { state: next, fetch: false };
}

/** Reconectou ou a aba voltou a ficar visível: busca mesmo sem aviso (um aviso pode ter se perdido). */
export const onRefresh = (s: SyncState): Step => request(s);

/**
 * O próprio usuário mudou o mapa (colocou, moveu, tirou token, trocou grid ou fundo; deu certo ou não): busca já, sem
 * depender do aviso. O aviso pode se perder (ex.: logo depois de entrar na mesa) e um token novo não tem como aparecer
 * na hora sem a busca; se o aviso chegar depois, a versão já foi aplicada e ele é ignorado.
 */
export const onOwnWrite = (s: SyncState): Step => request(s);

/** Chegou a resposta (versão lida junto com os dados; null = falhou). Diz se aplica e se busca de novo. */
export function onResponse(s: SyncState, version: number | null): Step & { apply: boolean } {
  const apply = version !== null && version >= s.applied;
  const applied = apply ? version : s.applied;
  // Falhou (ou o usuário saiu da mesa): não tenta na hora, senão um erro que se repete vira laço; o próximo aviso
  // ou a reconexão buscam de novo.
  const again = version !== null && (s.again || s.seen > applied);
  return { state: { applied, seen: s.seen, loading: again, again: false }, fetch: again, apply };
}

/** As fichas abertas buscam de novo só quando o combate começa, termina, ou a rodada ou quem tem a vez mudam. */
export function sheetsChanged(before: CombatState | null, after: CombatState | null) {
  if (!before || !after) return before !== after;
  const key = (s: CombatState) => { const t = seenTurn(s); return t ? `${s.round}|${t.entry.tipo}:${t.entry.id}` : `${s.round}|oculta|${s.turn}`; };
  return key(before) !== key(after);
}
