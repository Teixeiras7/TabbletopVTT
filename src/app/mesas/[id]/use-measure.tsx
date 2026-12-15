"use client";

// Medir (reta com dobras, cone, raio, muro e cilindro) do mapa: estado, desenho numa camada própria do Konva e os
// eventos do ponteiro. Separado do table-canvas.tsx sem mudar o comportamento.
import { useEffect, useRef, useState, type RefObject } from "react";
import { Circle, Group, Label, Layer, Line, Tag, Text } from "react-konva";
import Konva from "konva";
import { formatInches, pathDistance } from "@/lib/mesas/map";
import type { TokenView } from "@/lib/mesas/tokens";
import { blastTo, coneTo, cylinderTo, tokensHit, tokensTouching, wallRect, type Template } from "@/lib/engine/areas";
import { SHAPES, type MeasureShape } from "./map-toolbar";

/** A última forma do Medir fica lembrada nesta aba do navegador (sessionStorage). */
const MEASURE_KEY = "vtt:medir";
function loadShape(): MeasureShape {
  try {
    const saved = sessionStorage.getItem(MEASURE_KEY);
    return SHAPES.find((s) => s.id === saved)?.id ?? "reta";
  } catch {
    return "reta";
  }
}
const saveShape = (shape: MeasureShape) => {
  try {
    sessionStorage.setItem(MEASURE_KEY, shape);
  } catch {
    // aba anônima sem armazenamento: só não lembra
  }
};

/**
 * `enabled`: a ferramenta Medir está escolhida. `pinching`: há uma pinça em curso (o arrasto não mede). `cellAt`: casa
 * sob um ponto do mapa (null fora do grid). `tokens`: os tokens como aparecem no mapa.
 */
export function useMeasure({
  stageRef,
  gridSize,
  board,
  cellAt,
  tokens,
  enabled,
  pinching,
}: {
  stageRef: RefObject<Konva.Stage | null>;
  gridSize: number;
  board: { cols: number; rows: number };
  cellAt: (p: { x: number; y: number }) => { x: number; y: number } | null;
  tokens: TokenView[];
  enabled: boolean;
  pinching: () => boolean;
}) {
  // Medir (reta com dobras, cone, raio, muro e cilindro): só visual e privado, numa camada própria atualizada direto
  // no Konva (sem redesenhar o mapa pelo React). Os tamanhos saem do arrasto. Some ao soltar, ao trocar de ferramenta
  // e com Esc. Nada vai ao banco nem ao Realtime. O jogador não recebe as criaturas ocultas, então elas nunca aparecem
  // destacadas para ele.
  const [shape, setShapeState] = useState<MeasureShape>(loadShape);
  const [measuring, setMeasuring] = useState(false); // mostra o "Fixar ponto" enquanto se mede a reta
  const measureLayer = useRef<Konva.Layer>(null);
  const measureLine = useRef<Konva.Line>(null);
  const measureArea = useRef<Konva.Line>(null);
  const measureCircle = useRef<Konva.Circle>(null);
  const measureRings = useRef<Konva.Group>(null);
  const measureLabel = useRef<Konva.Label>(null);
  const measureText = useRef<Konva.Text>(null);
  // Medição em curso: o dedo/ponteiro que mede, os pontos fixados (o 1º é o da pressão) e o cursor, em pixels do mapa.
  const measureRun = useRef<{ pointerId: number; points: { x: number; y: number }[]; cursor: { x: number; y: number } } | null>(null);
  function hideMeasure() {
    measureRun.current = null;
    setMeasuring(false);
    for (const node of [measureLine.current, measureArea.current, measureCircle.current, measureLabel.current]) node?.visible(false);
    measureRings.current?.destroyChildren();
    measureLayer.current?.batchDraw();
  }
  /** Ponto do mapa sob o evento (pelo próprio evento: com dois dedos, cada um tem o seu). */
  function mapPoint(evt: PointerEvent) {
    const stage = stageRef.current!;
    const box = stage.container().getBoundingClientRect();
    return stage.getAbsoluteTransform().copy().invert().point({ x: evt.clientX - box.left, y: evt.clientY - box.top });
  }
  function drawMeasure() {
    const stage = stageRef.current;
    const run = measureRun.current;
    if (!stage || !run) return;
    const p = run.cursor;
    const start = run.points[0]!;
    const k = 1 / stage.scaleX(); // traço e texto do mesmo tamanho em qualquer zoom
    const g = gridSize;
    const inCells = (q: { x: number; y: number }) => ({ x: q.x / g, y: q.y / g });
    const toPx = (pts: { x: number; y: number }[]) => pts.flatMap((q) => [q.x * g, q.y * g]);
    let text = "";
    let template: Template | null = null;
    measureLine.current?.visible(false);
    measureArea.current?.visible(false);
    measureCircle.current?.visible(false);
    if (shape === "reta") {
      const r = pathDistance([...run.points, p], g, board);
      measureLine.current?.setAttrs({ points: r.cells.flatMap((c) => [(c.x + 0.5) * g, (c.y + 0.5) * g]), strokeWidth: 3 * k, visible: true });
      text = formatInches(r.total);
      if (r.legs.length > 1 && r.legs.length <= 4) text += ` (${r.legs.map(formatInches).join(" + ")})`;
    } else if (shape === "raio") {
      // O centro é o meio da casa apertada: a ADE é centrada na base (p. 207).
      const cell = cellAt(start);
      const center = cell ? { x: cell.x + 0.5, y: cell.y + 0.5 } : inCells(start);
      template = blastTo(center, inCells(p));
      measureCircle.current?.setAttrs({ x: center.x * g, y: center.y * g, radius: (template.diameter / 2) * g, strokeWidth: 2 * k, visible: true });
      text = `Raio ${template.diameter}″`;
    } else {
      let area: { x: number; y: number }[] | null = null;
      if (shape === "cone") {
        // Começou num token: a ponta sai da borda da base dele (p. 207); senão, do ponto do toque.
        const cell = cellAt(start);
        const origin = cell && tokens.some((t) => t.x === cell.x && t.y === cell.y);
        const cone = coneTo(origin ? { x: cell.x + 0.5, y: cell.y + 0.5 } : inCells(start), inCells(p), !!origin);
        if (cone) {
          area = cone.shape;
          text = `Cone ${formatInches(cone.length)}`;
        }
      } else if (shape === "cilindro") {
        const cylinder = cylinderTo(inCells(start), inCells(p));
        area = cylinder.shape;
        text = `Cilindro ${formatInches(cylinder.length)}`;
      } else {
        const wall = wallRect(inCells(start), inCells(p));
        area = wall.shape;
        text = `Muro ${formatInches(wall.length)} × ${formatInches(wall.width)}`;
      }
      if (area) measureArea.current?.setAttrs({ points: toPx(area), strokeWidth: 2 * k, visible: true });
      template = area;
    }
    // Anel amarelo: alguma parte da base sob o gabarito (atingido). No muro e no cilindro, anel azul tracejado: só
    // encostando (Muralha de Fogo e de Pedra não podem encostar em base; Sais Espirituais precisam). Só visual.
    const rings = measureRings.current;
    rings?.destroyChildren();
    if (template) {
      const hit = new Set(tokensHit(template, tokens));
      const wallLike = shape === "muro" || shape === "cilindro";
      const touching = new Set(wallLike ? tokensTouching(template, tokens) : []);
      for (const t of tokens) {
        const ring = { x: (t.x + 0.5) * g, y: (t.y + 0.5) * g, radius: g * 0.56, strokeWidth: 3 * k, listening: false, perfectDrawEnabled: false };
        if (hit.has(t.id)) rings?.add(new Konva.Circle({ ...ring, stroke: "#facc15" }));
        else if (touching.has(t.id)) rings?.add(new Konva.Circle({ ...ring, stroke: "#38bdf8", dash: [6 * k, 4 * k] }));
      }
      text += ` · ${hit.size} ${hit.size === 1 ? "atingido" : "atingidos"}`;
      if (wallLike) text += ` · ${touching.size} encostando`;
    }
    measureText.current?.setAttrs({ text, fontSize: 14 * k, padding: 5 * k });
    measureLabel.current?.setAttrs({ x: p.x + 14 * k, y: p.y + 14 * k, visible: text !== "" });
    measureLayer.current?.batchDraw();
  }
  function handlePointerDown(e: Konva.KonvaEventObject<PointerEvent>) {
    if (!enabled || !e.evt.isPrimary || e.evt.button !== 0) return;
    const start = mapPoint(e.evt);
    measureRun.current = { pointerId: e.evt.pointerId, points: [start], cursor: start };
    setMeasuring(true);
    drawMeasure();
  }
  function handlePointerMove(e: Konva.KonvaEventObject<PointerEvent>) {
    const run = measureRun.current;
    if (!run || run.pointerId !== e.evt.pointerId || pinching()) return;
    run.cursor = mapPoint(e.evt);
    drawMeasure();
  }
  function handlePointerEnd(e: Konva.KonvaEventObject<PointerEvent>) {
    if (measureRun.current?.pointerId === e.evt.pointerId) hideMeasure();
  }
  /** Fixa o ponto da dobra da reta onde o cursor está (botão direito no computador, "Fixar ponto" no celular). */
  function pinPoint() {
    const run = measureRun.current;
    if (!run || shape !== "reta") return;
    run.points.push(run.cursor);
    drawMeasure();
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hideMeasure();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Troca a forma e a lembra nesta aba. */
  function setShape(next: MeasureShape) {
    setShapeState(next);
    saveShape(next);
  }

  const layer = (
    <Layer ref={measureLayer} listening={false}>
      <Line ref={measureArea} visible={false} closed fill="rgba(214,160,74,0.22)" stroke="#d6a04a" perfectDrawEnabled={false} />
      <Circle ref={measureCircle} visible={false} fill="rgba(214,160,74,0.22)" stroke="#d6a04a" perfectDrawEnabled={false} />
      <Group ref={measureRings} />
      <Line ref={measureLine} visible={false} stroke="#d6a04a" lineCap="round" dash={[10, 6]} perfectDrawEnabled={false} />
      <Label ref={measureLabel} visible={false}>
        <Tag fill="#171717" opacity={0.9} cornerRadius={4} />
        <Text ref={measureText} fill="#fafafa" fontStyle="bold" />
      </Label>
    </Layer>
  );
  return {
    shape,
    setShape,
    measuring,
    hide: hideMeasure,
    pin: pinPoint,
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerEnd: handlePointerEnd,
    layer,
  };
}
