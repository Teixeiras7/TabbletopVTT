"use client";

import { useState } from "react";
import { ChevronDown, EyeOff, Swords } from "lucide-react";
import { confirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { entryKey, seenTurn, type CombatState, type Initiative } from "@/lib/engine/combat";
import type { TokenView } from "@/lib/mesas/tokens";
import { offline, safe } from "@/lib/offline";
import { cn } from "@/lib/utils";
import { combatAction, setInitiativeTotalAction } from "./actions";

/**
 * Lista de turnos no canto do mapa, enquanto há combate (o Mestre inicia pela aba Mestre). Cada um pode recolher a
 * lista na própria tela. O dono do personagem da vez (ou o Mestre) encerra o turno; o Mestre encerra o combate e o
 * turno das criaturas, e corrige um total clicando nele. O jogador recebe a ordem sem as criaturas ocultas: na vez de
 * uma delas, ninguém da lista aparece como o da vez.
 */
export function CombatTracker({
  sceneId,
  combat,
  tokens,
  currentUserId,
  isMaster,
  onChanged,
}: {
  sceneId: string;
  combat: CombatState | null;
  tokens: TokenView[];
  currentUserId: string;
  isMaster: boolean;
  /** Depois de encerrar (deu certo ou não): o mapa busca na hora, sem esperar o aviso. */
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  async function run(action: "end-turn" | "end" | "detected") {
    if (action === "end" && !(await confirm("Encerrar o combate?", { confirmLabel: "Encerrar" }))) return;
    if (!combat) return;
    setBusy(true);
    // Manda a vez que está na tela: se ela já passou (clique duplo, ou outro encerrou antes), o servidor recusa.
    const result = await safe(combatAction(sceneId, action, seenTurn(combat) ?? undefined), offline);
    onChanged();
    setBusy(false);
    setError(result.ok ? null : result.error);
  }

  if (!combat) return null;

  const current = combat.hiddenTurn ? undefined : combat.order[combat.turn];
  const owner = current?.tipo === "personagem" ? tokens.find((t) => t.characterId === current.id)?.ownerId : undefined;
  const canEnd = !!current && (isMaster || owner === currentUserId);
  const hiddenEntry = (i: Initiative) => i.tipo === "criatura" && !!tokens.find((t) => t.instanceId === i.id)?.hidden;

  async function editTotal(i: Initiative, value: string) {
    const total = Number(value);
    const seen = combat && seenTurn(combat);
    if (!seen || value.trim() === "" || total === i.total) return;
    setBusy(true);
    const result = await safe(setInitiativeTotalAction(sceneId, seen, { tipo: i.tipo, id: i.id }, total), offline);
    onChanged();
    setBusy(false);
    setError(result.ok ? null : result.error);
  }

  return (
    <section
      aria-label="Combate"
      className="absolute top-3 left-16 z-10 w-60 max-w-[calc(100%-5rem)] pointer-coarse:left-[4.25rem] rounded-lg border border-border bg-card/95 shadow-xl backdrop-blur-sm"
    >
      <header className={cn("flex items-center justify-between gap-2 px-3 py-2", !collapsed && "border-b border-border")}>
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? "Mostrar a lista" : "Recolher a lista"}
          className="flex min-w-0 items-center gap-1.5 text-sm font-semibold hover:text-primary"
        >
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", collapsed && "-rotate-90")} />
          <Swords className="size-4 shrink-0 text-primary" /> Rodada {combat.round}
          {collapsed && current && <span className="truncate font-normal text-muted-foreground">· {current.name}</span>}
        </button>
        {/* Só aqui (a lista mostra a vez que vai junto no pedido); também com a lista recolhida. */}
        {isMaster && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run("end")}
            className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
          >
            Encerrar combate
          </button>
        )}
      </header>
      {combat.surprise && (
        <p className="border-b border-border px-3 py-1.5 text-xs text-primary">
          Rodada surpresa · +2 nos ataques (pelas costas)
          {isMaster && combat.surprise.side === "criaturas" && <span className="text-muted-foreground"> · os jogadores ainda não veem</span>}
        </p>
      )}
      {!collapsed && (
        <>
          <ol className="max-h-72 overflow-y-auto py-1">
            {combat.order.map((i, n) => (
              <li
                key={entryKey(i)}
                aria-current={i === current ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 px-3 py-1.5 text-sm",
                  i === current
                    ? "bg-primary/15 font-semibold text-foreground"
                    : n < combat.turn
                      ? "text-muted-foreground"
                      : "",
                )}
              >
                {isMaster ? (
                  <input
                    key={i.total}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={99}
                    defaultValue={i.total}
                    disabled={busy}
                    aria-label={`Total de iniciativa de ${i.name}`}
                    title={`2d6 (${i.rolls.join(" + ")}) + ${i.bonus} · editar o total refaz a ordem`}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    onBlur={(e) => void editTotal(i, e.currentTarget.value)}
                    className="w-9 shrink-0 rounded border border-transparent bg-transparent text-right font-serif tabular-nums hover:border-border focus:border-primary focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                  />
                ) : (
                  <span className="w-6 text-right font-serif tabular-nums" title={`2d6 (${i.rolls.join(" + ")}) + ${i.bonus}`}>
                    {i.total}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">{i.name}</span>
                {isMaster && hiddenEntry(i) && <EyeOff className="size-3.5 shrink-0 text-muted-foreground" aria-label="Oculta para os jogadores" />}
                {i === current && <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden />}
              </li>
            ))}
          </ol>
          {(canEnd || (isMaster && combat.surprise)) && (
            <div className="space-y-2 border-t border-border p-2">
              {canEnd && (
                <Button type="button" size="sm" className="w-full" disabled={busy} onClick={() => run("end-turn")}>
                  Encerrar turno{current && owner !== currentUserId ? ` de ${current.name}` : ""}
                </Button>
              )}
              {isMaster && combat.surprise && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={busy}
                  title="O inimigo percebeu: a iniciativa é rolada de novo para todos e a batalha começa"
                  onClick={() => run("detected")}
                >
                  Detectados
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {error && <p className="px-3 pb-2 text-xs text-destructive">{error}</p>}
    </section>
  );
}
