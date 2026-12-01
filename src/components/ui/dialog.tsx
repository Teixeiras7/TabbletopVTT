"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { XIcon } from "lucide-react";
import { cn } from "@/lib/utils";

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger(props: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/60 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className,
      )}
      {...props}
    />
  );
}

// Janela flutuante: arrastar por qualquer parte move a janela, exceto sobre controles e barras de rolagem.
const INTERACTIVE = "button,input,select,textarea,a,label,[role=tab],[role=button],[contenteditable],[data-no-drag]";
const MIN_SIZE = { w: 320, h: 240 };

/** O ponteiro está sobre letras? Aí o clique é para selecionar texto, não para mover a janela. */
function overText(x: number, y: number) {
  const node = document.caretPositionFromPoint?.(x, y)?.offsetNode ?? document.caretRangeFromPoint?.(x, y)?.startContainer;
  if (!node || node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) return false;
  const range = document.createRange();
  range.selectNodeContents(node);
  return [...range.getClientRects()].some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
}

/**
 * `floating`: janela solta da mesa (use com `<Dialog modal={false}>`). Não escurece nem bloqueia o fundo,
 * não fecha ao clicar fora (só no X ou Esc), é arrastada por qualquer parte vazia e muda de tamanho pelo canto
 * de baixo à direita quando `resizable` (o canto de cima fica parado).
 */
function DialogContent({
  className,
  children,
  showCloseButton = true,
  floating = false,
  resizable = false,
  style,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  floating?: boolean;
  /** Só com `floating`: canto para mudar o tamanho (ficha do personagem). */
  resizable?: boolean;
}) {
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null);

  /** Segue o ponteiro até soltar. */
  function follow(onMove: (e: PointerEvent) => void) {
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
  }

  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    // Clique na barra de rolagem de um painel: deixa rolar.
    const onScrollbar = event.nativeEvent.offsetX > target.clientWidth || event.nativeEvent.offsetY > target.clientHeight;
    if (event.button !== 0 || onScrollbar || target.closest(INTERACTIVE) || overText(event.clientX, event.clientY)) return;
    const start = { x: event.clientX - offset.x, y: event.clientY - offset.y };
    follow((e) => setOffset({ x: e.clientX - start.x, y: e.clientY - start.y }));
    event.preventDefault();
  }

  // A janela é centralizada (translate -50%): ao crescer d, o deslocamento anda d/2 para o canto de cima ficar parado.
  function startResize(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY, w: box.width, h: box.height, off: offset };
    follow((e) => {
      const w = Math.min(window.innerWidth - 16, Math.max(MIN_SIZE.w, start.w + e.clientX - start.x));
      const h = Math.min(window.innerHeight - 16, Math.max(MIN_SIZE.h, start.h + e.clientY - start.y));
      setSize({ w, h });
      setOffset({ x: start.off.x + (w - start.w) / 2, y: start.off.y + (h - start.h) / 2 });
    });
  }

  return (
    <DialogPrimitive.Portal data-slot="dialog-portal">
      {!floating && <DialogOverlay />}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        onInteractOutside={floating ? (e) => e.preventDefault() : undefined}
        onPointerDown={floating ? startDrag : undefined}
        style={
          floating
            ? {
                ...style,
                left: `calc(50% + ${offset.x}px)`,
                top: `calc(50% + ${offset.y}px)`,
                // Nunca maior que a tela, mesmo se a janela do navegador diminuir ou o celular girar.
                ...(size && { width: `min(${size.w}px, calc(100vw - 1rem))`, height: `min(${size.h}px, calc(100dvh - 1rem))`, maxWidth: "none", maxHeight: "none" }),
              }
            : style
        }
        className={cn(
          "fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border border-border bg-card p-6 text-card-foreground shadow-2xl shadow-black/40 duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-md",
          floating && "[&>header]:cursor-move",
          className,
        )}
        {...props}
      >
        {children}
        {floating && resizable && (
          <div
            aria-hidden
            title="Arraste para mudar o tamanho"
            onPointerDown={startResize}
            className="absolute right-0 bottom-0 z-20 hidden size-4 cursor-nwse-resize touch-none pointer-coarse:size-7 sm:block bg-[linear-gradient(135deg,transparent_50%,var(--border)_50%,var(--border)_60%,transparent_60%,transparent_75%,var(--border)_75%,var(--border)_85%,transparent_85%)]"
          />
        )}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:outline-hidden disabled:pointer-events-none"
          >
            <XIcon className="size-4" />
            <span className="sr-only">Fechar</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="dialog-header" className={cn("flex flex-col gap-2 text-left", className)} {...props} />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
};
