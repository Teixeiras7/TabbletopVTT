"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { confirm } from "@/components/confirm";
import { kickMemberAction } from "./actions";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { MesaMember } from "@/lib/mesas/queries";
import { RoleBadge } from "@/components/role-badge";

// Presence é efêmero (quem está com a mesa aberta agora) — nunca gravado no
// banco, nunca passa pelo backend (docs/arquitetura.md §7.1). O restante
// (nome, papel, data de entrada) vem do roster já carregado no servidor.
export function OnlinePanel({
  tableId,
  members,
  currentUserId,
  displayName,
}: {
  tableId: string;
  members: MesaMember[];
  currentUserId: string;
  displayName: string;
}) {
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set([currentUserId]));
  const [kicking, setKicking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const isMaster = members.some((m) => m.userId === currentUserId && m.role === "master");

  async function kick(member: MesaMember) {
    const ok = await confirm(`Expulsar ${member.displayName}?`, {
      message: "Os personagens dessa pessoa ficam na mesa com você. Para ela não voltar, troque o código de convite (Configuração).",
      confirmLabel: "Expulsar",
    });
    if (!ok) return;
    setKicking(member.userId);
    setError(null);
    try {
      if ((await kickMemberAction(tableId, member.userId)).ok) router.refresh();
      else setError("Não foi possível expulsar.");
    } catch {
      setError("Não foi possível expulsar.");
    } finally {
      setKicking(null);
    }
  }

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase.channel(`presence:mesa:${tableId}`, {
      config: { presence: { key: currentUserId } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        setOnlineIds(new Set(Object.keys(channel.presenceState())));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") channel.track({ name: displayName });
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tableId, currentUserId, displayName]);

  return (
    <>
      <ul className="space-y-3">
        {members.map((member) => (
          <li key={member.userId} className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`size-2 shrink-0 rounded-full ${
                  onlineIds.has(member.userId) ? "bg-emerald-500" : "bg-muted-foreground/30"
                }`}
                aria-hidden
              />
              <span className="truncate text-sm">
                {member.displayName}
                {member.userId === currentUserId && <span className="text-muted-foreground"> (você)</span>}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <RoleBadge role={member.role} />
              {isMaster && member.role === "player" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-muted-foreground hover:text-destructive"
                  disabled={kicking !== null}
                  onClick={() => kick(member)}
                >
                  {kicking === member.userId ? "Expulsando…" : "Expulsar"}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
    </>
  );
}
