"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrickWall, CircleDashed, Cone, Cylinder, Hand, MapPin, Minus, Plus, Ruler, Scan, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type MapTool = "mover" | "medir";
/** O que o botão Medir mede. Os tamanhos saem do arrasto (nada fixo). */
export type MeasureShape = "reta" | "cone" | "raio" | "muro" | "cilindro";

export const SHAPES: { id: MeasureShape; label: string; icon: LucideIcon }[] = [
  { id: "reta", label: "Reta", icon: Ruler },
  { id: "cone", label: "Cone", icon: Cone },
  { id: "raio", label: "Raio", icon: CircleDashed },
  { id: "muro", label: "Muro", icon: BrickWall },
  { id: "cilindro", label: "Cilindro", icon: Cylinder },
];

/**
 * Barra em coluna no alto, à esquerda do mapa (Mestre e jogadores): mover, medir (submenu à direita), zoom e
 * enquadrar. A lista de turnos do combate fica logo à direita dela (combat-tracker, left-16), sem se cobrirem. Só os
 * botões recebem clique; o resto do mapa continua livre. `onPin` aparece logo abaixo da barra enquanto se mede a reta:
 * no celular, um segundo dedo nele fixa o ponto da dobra (o equivalente ao botão direito).
 */
export function MapToolbar({
  tool,
  shape,
  onMove,
  onShape,
  onPin,
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  tool: MapTool;
  shape: MeasureShape;
  onMove: () => void;
  onShape: (s: MeasureShape) => void;
  onPin?: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Fecha com Esc ou ao tocar/clicar fora do botão e do submenu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const current = SHAPES.find((s) => s.id === shape)!;
  const CurrentIcon = current.icon;

  return (
    <div role="toolbar" aria-orientation="vertical" aria-label="Ferramentas do mapa" className="absolute top-3 left-3 z-20 flex flex-col gap-0.5 rounded-lg border border-border bg-card/95 p-0.5 shadow-lg">
      <ToolButton label="Mover o mapa" pressed={tool === "mover"} onClick={() => (setOpen(false), onMove())}>
        <Hand className="size-4" />
      </ToolButton>
      <div ref={boxRef} className="relative">
        <ToolButton label={`Medir (${current.label})`} pressed={tool === "medir"} expanded={open} onClick={() => setOpen(!open)}>
          <CurrentIcon className="size-4" />
        </ToolButton>
        {open && (
          <div role="menu" aria-label="O que medir" className="absolute top-0 left-full ml-2 flex w-max gap-1 rounded-lg border border-border bg-card p-1 shadow-xl">
            {SHAPES.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={shape === id}
                onClick={() => (onShape(id), setOpen(false))}
                className={cn(
                  "flex h-12 w-14 flex-col items-center justify-center gap-0.5 rounded-md text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground",
                  shape === id && "bg-primary/15 text-primary",
                )}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <span className="my-0.5 h-px self-stretch bg-border" aria-hidden />
      <ToolButton label="Aproximar" onClick={onZoomIn}>
        <Plus className="size-4" />
      </ToolButton>
      <ToolButton label="Afastar" onClick={onZoomOut}>
        <Minus className="size-4" />
      </ToolButton>
      <ToolButton label="Enquadrar a cena" onClick={onFit}>
        <Scan className="size-4" />
      </ToolButton>
      {onPin && (
        // pointerdown, e não click: fixa na hora do toque, com o outro dedo ainda medindo. Da largura da coluna (não invade a lista de turnos, que começa logo à direita da barra).
        <button
          type="button"
          aria-label="Fixar ponto"
          onPointerDown={(e) => (e.preventDefault(), onPin())}
          className="absolute top-full left-0 mt-2 flex w-full flex-col items-center justify-center gap-0.5 rounded-lg border border-primary/40 bg-card py-1.5 text-[10px] font-medium text-primary shadow-lg min-h-11"
        >
          <MapPin className="size-4" />
          Fixar
        </button>
      )}
    </div>
  );
}

function ToolButton({
  label,
  pressed,
  expanded,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  expanded?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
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
