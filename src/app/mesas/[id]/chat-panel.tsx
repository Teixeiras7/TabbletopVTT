"use client";

import { useEffect, useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/lib/mesas/chat";
import { diceOutcome } from "@/lib/engine/dice";

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export function ChatPanel({
  messages,
  currentUserId,
  masterId,
  onSend,
}: {
  messages: ChatMessage[];
  currentUserId: string;
  masterId: string;
  onSend: (content: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    setError(null);
    const ok = await onSend(content);
    setSending(false);
    if (ok) setDraft("");
    else setError("Não foi possível enviar. Tente de novo.");
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma mensagem ainda.</p>
        ) : (
          messages.map((message, i) => {
            const mine = message.authorId === currentUserId;
            // Mensagens seguidas da mesma pessoa continuam o bloco: sem repetir nome e horário.
            const continues = messages[i - 1]?.authorId === message.authorId;
            return (
              <div key={message.id} className={cn("space-y-0.5", mine && "text-right", continues ? "mt-1" : "mt-3 first:mt-0")}>
                {!continues && (
                  <div className={cn("flex items-baseline gap-2 text-xs", mine && "justify-end")}>
                    <span className={cn("font-medium", message.authorId === masterId ? "text-primary" : "text-foreground")}>
                      {mine ? "Você" : message.authorName}
                      {message.authorId === masterId && " · Mestre"}
                    </span>
                    <span className="text-muted-foreground">{formatTime(message.createdAt)}</span>
                  </div>
                )}
                {message.roll ? (
                  <RollCard roll={message.roll} />
                ) : (
                  <p
                    className={cn(
                      "inline-block max-w-full rounded-lg px-3 py-1.5 text-left text-sm break-words whitespace-pre-wrap",
                      mine ? "bg-primary/15" : "bg-muted",
                    )}
                  >
                    {message.content}
                  </p>
                )}
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={handleSubmit} className="shrink-0 border-t border-border p-3">
        {error && <p className="mb-2 text-xs text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Escreva uma mensagem…"
            maxLength={1000}
            autoComplete="off"
            aria-label="Mensagem"
          />
          <Button type="submit" size="icon" disabled={sending || !draft.trim()} aria-label="Enviar">
            <SendHorizontal className="size-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Modelo das rolagens no chat: quadrado com o título em cima, o total grande e o nome embaixo; o mouse mostra os dados. */
/** Cor do total e aviso por resultado dos dados (p. 194); rolagem comum fica na cor padrão. */
const OUTCOME = {
  "auto-fail": { color: "text-red-500", border: "border-red-500/60", label: "Falha automática" },
  "auto-success": { color: "text-emerald-500", border: "border-emerald-500/60", label: "Sucesso automático" },
  double: { color: "text-sky-400", border: "border-sky-400/60", label: "Dados iguais: crítico se tiver sucesso" },
} as const;

function RollCard({ roll }: { roll: NonNullable<ChatMessage["roll"]> }) {
  const outcome = roll.dice ? diceOutcome(roll.dice) : null;
  const style = outcome ? OUTCOME[outcome] : null;
  return (
    <div
      tabIndex={0}
      aria-label={`${roll.title}, ${roll.label}: ${roll.detail}${style ? `. ${style.label}` : ""}`}
      className={cn(
        "group relative inline-flex size-28 flex-col items-center justify-between rounded-lg border bg-muted px-2 py-2.5 text-center outline-none focus-visible:ring-2 focus-visible:ring-ring",
        style?.border ?? "border-border",
      )}
    >
      <span className="w-full truncate text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{roll.title}</span>
      <span className={cn("font-serif text-4xl leading-none font-semibold tabular-nums", style?.color ?? "text-primary")}>{roll.total}</span>
      <span className="w-full truncate text-xs">{roll.label}</span>
      <span
        role="tooltip"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-muted px-2 text-center text-xs opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <span className="text-[11px] tracking-wide text-muted-foreground uppercase">Dados</span>
        <span className="tabular-nums">{roll.detail}</span>
        {style && <span className={cn("text-[11px] font-medium", style.color)}>{style.label}</span>}
      </span>
    </div>
  );
}
