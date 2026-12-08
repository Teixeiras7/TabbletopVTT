"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrickWall, CircleDashed, Cone, Hand, Minus, Plus, Ruler, Scan, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type MapTool = "mover" | "medir";
export type MeasureShape = "reta" | "cone" | "raio" | "muro";
/** O que o botão Medir mede: a forma e o tamanho escolhido para o cone (RJ 6/8/10) e o raio (ADE 3/4/5). */
export type Measure = { shape: MeasureShape; cone: 6 | 8 | 10; raio: 3 | 4 | 5 };

export const SHAPES: { id: MeasureShape; label: string; icon: LucideIcon }[] = [
  { id: "reta", label: "Reta", icon: Ruler },
  { id: "cone", label: "Cone", icon: Cone },
  { id: "raio", label: "Raio", icon: CircleDashed },
  { id: "muro", label: "Muro", icon: BrickWall },
];
const SIZES = { cone: [6, 8, 10], raio: [3, 4, 5] } as const;

/**
 * Barra pequena no canto de baixo do mapa (Mestre e jogadores): mover, medir (reta, cone, raio ou muro, num submenu),
 * zoom e enquadrar. Só os botões recebem clique; o resto do mapa continua livre embaixo dela.
 */
export function MapToolbar({
  tool,
  measure,
  onMove,
  onMeasure,
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  tool: MapTool;
  measure: Measure;
  onMove: () => void;
  onMeasure: (m: Measure) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Cone ou raio escolhido no submenu, esperando o tamanho (segunda linha).
  const [sizing, setSizing] = useState<"cone" | "raio" | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const close = () => (setOpen(false), setSizing(null));

  // Fecha com Esc ou ao tocar/clicar fora do botão e do submenu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  function pick(shape: MeasureShape) {
    if (shape === "cone" || shape === "raio") return setSizing(shape);
    onMeasure({ ...measure, shape });
    close();
  }

  const current = SHAPES.find((s) => s.id === measure.shape)!;
  const CurrentIcon = current.icon;
  const sizeOf = (s: MeasureShape) => (s === "cone" ? ` ${measure.cone}″` : s === "raio" ? ` ${measure.raio}″` : "");

  return (
    <div role="toolbar" aria-label="Ferramentas do mapa" className="absolute bottom-3 left-3 z-10 flex gap-0.5 rounded-lg border border-border bg-card/95 p-0.5 shadow-lg">
      <ToolButton label="Mover o mapa" pressed={tool === "mover"} onClick={() => (close(), onMove())}>
        <Hand className="size-4" />
      </ToolButton>
      <div ref={boxRef} className="relative">
        <ToolButton label={`Medir (${current.label}${sizeOf(current.id)})`} pressed={tool === "medir"} expanded={open} onClick={() => (open ? close() : setOpen(true))}>
          <CurrentIcon className="size-4" />
        </ToolButton>
        {open && (
          <div role="menu" aria-label="O que medir" className="absolute bottom-full left-0 mb-2 w-max space-y-1 rounded-lg border border-border bg-card p-1 shadow-xl">
            <div className="flex gap-1">
              {SHAPES.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={(sizing ?? measure.shape) === id}
                  onClick={() => pick(id)}
                  className={cn(
                    "flex h-12 w-14 flex-col items-center justify-center gap-0.5 rounded-md text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground",
                    (sizing ?? measure.shape) === id && "bg-primary/15 text-primary",
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                </button>
              ))}
            </div>
            {sizing && (
              <div className="flex gap-1 border-t border-border pt-1" aria-label={sizing === "cone" ? "Comprimento da rajada" : "Diâmetro da explosão"}>
                {SIZES[sizing].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="menuitemradio"
                    aria-checked={measure.shape === sizing && measure[sizing] === n}
                    onClick={() => {
                      onMeasure({ ...measure, shape: sizing, [sizing]: n });
                      close();
                    }}
                    className={cn(
                      "flex h-11 min-w-11 flex-1 items-center justify-center rounded-md text-sm font-medium tabular-nums text-muted-foreground hover:bg-accent hover:text-foreground",
                      measure.shape === sizing && measure[sizing] === n && "bg-primary/15 text-primary",
                    )}
                  >
                    {n}″
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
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
