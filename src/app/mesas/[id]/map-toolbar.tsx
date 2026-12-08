"use client";

import type { ReactNode } from "react";
import { Hand, Minus, Plus, Ruler, Scan } from "lucide-react";
import { cn } from "@/lib/utils";

export type MapTool = "mover" | "regua";

/**
 * Barra pequena no canto de baixo do mapa (Mestre e jogadores): ferramenta (mover ou régua), zoom e enquadrar. Só os
 * botões recebem clique; o resto do mapa continua livre embaixo dela.
 */
export function MapToolbar({
  tool,
  onTool,
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  tool: MapTool;
  onTool: (tool: MapTool) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  return (
    <div role="toolbar" aria-label="Ferramentas do mapa" className="absolute bottom-3 left-3 z-10 flex gap-0.5 rounded-lg border border-border bg-card/95 p-0.5 shadow-lg">
      <ToolButton label="Mover o mapa" pressed={tool === "mover"} onClick={() => onTool("mover")}>
        <Hand className="size-4" />
      </ToolButton>
      <ToolButton label="Régua: arraste para medir em quadrados" pressed={tool === "regua"} onClick={() => onTool("regua")}>
        <Ruler className="size-4" />
      </ToolButton>
      <span className="mx-0.5 w-px self-stretch bg-border" aria-hidden />
      <ToolButton label="Afastar" onClick={onZoomOut}>
        <Minus className="size-4" />
      </ToolButton>
      <ToolButton label="Aproximar" onClick={onZoomIn}>
        <Plus className="size-4" />
      </ToolButton>
      <ToolButton label="Enquadrar a cena" onClick={onFit}>
        <Scan className="size-4" />
      </ToolButton>
    </div>
  );
}

function ToolButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11",
        pressed && "bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary",
      )}
    >
      {children}
    </button>
  );
}
