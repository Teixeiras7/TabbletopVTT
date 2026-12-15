"use client";

// Token no mapa (TokenNode) e a imagem carregada para o Konva. Separado do table-canvas.tsx sem mudar o comportamento.
import { useEffect, useRef, useState } from "react";
import { Circle, Group, Image as KonvaImage, Rect, Text } from "react-konva";
import type Konva from "konva";
import type { TokenView } from "@/lib/mesas/tokens";

/** Carrega uma imagem para o Konva desenhar (sem a lib `use-image`: são poucas linhas). */
export function useImage(url: string | null) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  // Limpa já na renderização quando a URL vira null; o efeito só carrega URLs de verdade.
  const [prevUrl, setPrevUrl] = useState(url);
  if (url !== prevUrl) {
    setPrevUrl(url);
    if (!url) setImage(null);
  }
  useEffect(() => {
    if (!url) return;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      img.dataset.src = url; // de qual endereço é (o mapa só enquadra com a imagem nova carregada)
      setImage(img);
    };
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [url]);
  return image;
}

export type TokenRef = { kind: TokenView["kind"]; id: string };
/** O personagem ou a criatura (instância) do token. */
export const refOf = (t: TokenView): TokenRef | null =>
  t.kind === "personagem" ? (t.characterId ? { kind: "personagem", id: t.characterId } : null) : t.instanceId ? { kind: "criatura", id: t.instanceId } : null;

/**
 * Token no mapa: a imagem num círculo do tamanho da casa (sem imagem: a inicial) e o nome embaixo. Criatura: borda
 * vermelha; oculta (só o Mestre a recebe) fica translúcida e tracejada. Quem controla o token: botão direito ou toque
 * longo (~0,5 s parado) abre o menu; duplo clique ou toque duplo abre a ficha. O menu do navegador nunca abre em cima
 * do token. Arrastar só começa depois de 8 px, para o tremor do dedo no toque longo não virar arrasto.
 */
export function TokenNode({
  token,
  cell,
  canMove,
  onMove,
  onMenu,
  onOpen,
}: {
  token: TokenView;
  cell: number;
  canMove: boolean;
  onMove: (node: Konva.Group) => void;
  onMenu: () => void;
  onOpen: () => void;
}) {
  const press = useRef<number | null>(null);
  const cancelPress = () => {
    if (press.current !== null) window.clearTimeout(press.current);
    press.current = null;
  };
  useEffect(() => cancelPress, []);
  const image = useImage(token.imageUrl);
  // Recorte central quadrado da imagem (como object-fit: cover), para não esticar.
  const side = image ? Math.min(image.width, image.height) : 0;
  const crop = image ? { x: (image.width - side) / 2, y: (image.height - side) / 2, width: side, height: side } : undefined;
  const c = cell / 2;
  const r = cell * 0.46;
  return (
    <Group
      x={token.x * cell}
      y={token.y * cell}
      draggable={canMove}
      dragDistance={8}
      onDragStart={cancelPress}
      onDragEnd={(e) => {
        e.cancelBubble = true; // não move o mapa junto
        onMove(e.target as unknown as Konva.Group);
      }}
      onContextMenu={(e) => {
        e.evt.preventDefault();
        e.cancelBubble = true;
        if (canMove) onMenu();
      }}
      onTouchStart={() => {
        if (!canMove) return;
        cancelPress();
        press.current = window.setTimeout(() => {
          press.current = null;
          onMenu();
        }, 500);
      }}
      onTouchMove={(e) => e.evt.touches.length > 1 && cancelPress()} // pinça por cima do token: não é toque longo
      onTouchEnd={cancelPress}
      onDblClick={canMove ? onOpen : undefined}
      onDblTap={canMove ? onOpen : undefined}
      onMouseEnter={(e) => canMove && (e.target.getStage()!.container().style.cursor = "grab")}
      onMouseLeave={(e) => (e.target.getStage()!.container().style.cursor = "")}
      opacity={token.hidden ? 0.5 : 1}
    >
      <Group clipFunc={(ctx) => ctx.arc(c, c, r, 0, Math.PI * 2)}>
        <Rect width={cell} height={cell} fill="#262626" />
        {image ? (
          <KonvaImage image={image} crop={crop} x={c - r} y={c - r} width={r * 2} height={r * 2} />
        ) : (
          <Text y={cell * 0.3} width={cell} align="center" text={token.name.trim().charAt(0).toUpperCase()} fontSize={cell * 0.4} fontStyle="bold" fill="#e5e5e5" />
        )}
      </Group>
      <Circle
        x={c}
        y={c}
        radius={r}
        stroke={token.kind === "criatura" ? "#c0504d" : "#d6a04a"}
        strokeWidth={Math.max(1, cell * 0.04)}
        dash={token.hidden ? [cell * 0.12, cell * 0.08] : undefined}
        listening={false}
      />
      {token.number !== null && (
        // Selo com o número da instância: distingue criaturas que usam a mesma imagem ("Thrullg #1", "#2").
        <Group x={c + r * 0.72} y={c - r * 0.72} listening={false}>
          <Circle radius={Math.max(6, cell * 0.17)} fill="#c0504d" stroke="#171717" strokeWidth={Math.max(1, cell * 0.025)} />
          <Text
            x={-cell * 0.2}
            y={-Math.max(6, cell * 0.17) * 0.62}
            width={cell * 0.4}
            align="center"
            text={String(token.number)}
            fontSize={Math.max(8, cell * 0.2)}
            fontStyle="bold"
            fill="#fafafa"
          />
        </Group>
      )}
      <Text x={-cell / 2} y={cell} width={cell * 2} align="center" text={token.name} fontSize={Math.max(8, cell * 0.22)} fill="#e5e5e5" shadowColor="#000" shadowBlur={3} listening={false} />
    </Group>
  );
}
