"use client";

import { useId, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EquipOp } from "@/lib/engine/equipment";
import type { EquipButton } from "@/lib/mesas/equip-view";
import type { SeenState } from "@/lib/mesas/seen-state";
import { cn } from "@/lib/utils";
import { equipItemAction } from "./character-actions";

/**
 * Manda uma operação de equipamento ao servidor (que decide). `seen`: o equipamento e as ações que a tela mostra (um
 * clique com a tela velha é recusado). Depois de um acerto, os botões esperam a ficha chegar com o estado novo (o
 * `seen` muda), para o segundo clique não sair com a tela velha. Erro e aviso valem só para a tela em que surgiram.
 */
export function useEquip(characterId: string, seen: SeenState, onChanged: () => void) {
  const seenKey = JSON.stringify(seen);
  const [calling, setCalling] = useState(false);
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const [error, setError] = useState<{ card: string; text: string; at: string } | null>(null);
  const [status, setStatus] = useState<{ text: string; at: string } | null>(null);

  async function run(card: string, op: EquipOp, label: string) {
    setCalling(true);
    setError(null);
    try {
      const r = await equipItemAction(characterId, op, seen);
      if (r.ok) {
        setStatus({ text: `${label}: feito.`, at: seenKey });
        setWaitingFor(seenKey);
        setTimeout(() => setWaitingFor(null), 5000); // se a ficha não chegar, não trava os botões
        onChanged(); // a ficha busca de novo com o equipamento, a munição e as ações gravados
      } else setError({ card, text: r.error, at: seenKey });
    } catch {
      setError({ card, text: "Não deu para falar com o servidor. Tente de novo.", at: seenKey });
    } finally {
      setCalling(false);
    }
  }
  return {
    busy: calling || waitingFor === seenKey,
    run,
    errorFor: (card: string) => (error?.card === card && error.at === seenKey ? error.text : null),
    /** Texto para a região de status da aba (sempre montada, fora dos cartões). */
    status: status?.at === seenKey || waitingFor === seenKey ? (status?.text ?? "") : "",
  };
}

/** Região de status da aba: anuncia "Sacar Pistola: feito." mesmo se o cartão sair da lista. */
export function EquipStatus({ text }: { text: string }) {
  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
}

/** Selo de equipado: ícone e texto (não só cor). */
export function EquippedBadge({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
      <Check className="size-3" aria-hidden />
      {text}
    </span>
  );
}

/**
 * Botões do cartão: rótulo e custo; indisponível fica com aria-disabled (continua focável) e o motivo escrito embaixo,
 * com o nome do botão. Erro do servidor aparece aqui dentro do cartão (role="alert").
 */
export function EquipButtons({ name, buttons, busy, error, onRun }: { name: string; buttons: EquipButton[]; busy: boolean; error: string | null; onRun: (b: EquipButton) => void }) {
  const id = useId();
  if (buttons.length === 0 && !error) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        {buttons.map((b, i) => {
          const off = !!b.unavailable;
          return (
            <Button
              key={b.label}
              type="button"
              size="sm"
              variant="outline"
              aria-disabled={off || busy}
              aria-describedby={off ? `${id}-why${i}` : undefined}
              aria-label={`${b.label}${b.cost ? ` ${b.cost}` : ""}: ${name}`}
              className={cn(
                "h-auto min-h-11 max-w-full flex-col items-start gap-0 py-1 text-left whitespace-normal sm:min-h-8",
                (off || busy) && "cursor-not-allowed border-dashed bg-transparent text-muted-foreground hover:bg-transparent",
              )}
              onClick={() => !off && !busy && onRun(b)}
            >
              <span>{b.label}</span>
              {b.cost && <span className="text-[11px] font-normal text-muted-foreground">{b.cost}</span>}
            </Button>
          );
        })}
      </div>
      {buttons.map((b, i) =>
        b.unavailable ? (
          <p key={b.label} id={`${id}-why${i}`} className="text-xs text-muted-foreground">
            {b.label}: {b.unavailable}
          </p>
        ) : null,
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
