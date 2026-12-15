"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Circle, Group, Image as KonvaImage, Label, Layer, Line, Rect, Shape, Stage, Tag, Text } from "react-konva";
import Konva from "konva";
import { Pencil, Trash2 } from "lucide-react";
import { createAuthedRealtimeClient } from "@/lib/supabase/client";
import {
  CHARACTER_DRAG_TYPE,
  CREATURE_DRAG_TYPE,
  OPEN_SHEET_EVENT,
  SCENE_CHANGED_EVENT,
  SHEETS_CHANGED_EVENT,
  SHEETS_CHANNEL,
  boardArea,
  canControlToken,
  fitView,
  menuAnchor,
  formatInches,
  pathDistance,
  relocate,
  zoomAt,
  type MapView,
  type OpenSheetDetail,
} from "@/lib/mesas/map";
import type { CombatState } from "@/lib/engine/combat";
import type { TokenView } from "@/lib/mesas/tokens";
import { safe } from "@/lib/offline";
import { initialSync, onNotice, onOwnWrite, onRefresh, onResponse, sheetsChanged } from "@/lib/mesas/scene-sync";
import { placeCreatureTokenAction, placeTokenAction, removeCreatureTokenAction, removeTokenAction, sceneViewAction } from "./actions";
import { CombatTracker } from "./combat-tracker";
import { MapToolbar, SHAPES, type MapTool, type MeasureShape } from "./map-toolbar";
import { blastTo, coneTo, cylinderTo, tokensHit, tokensTouching, wallRect, type Template } from "@/lib/engine/areas";

// Pinça com dois dedos mesmo se um deles começou um arrasto (exemplo de multitoque do próprio Konva).
Konva.hitOnDragEnabled = true;

/** Carrega uma imagem para o Konva desenhar (sem a lib `use-image`: são poucas linhas). */
function useImage(url: string | null) {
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

/** O grid num desenho só (não um nó por linha: até 182 no grid de 16): leve no zoom e na pinça. */
function GridLines({ width, height, cell }: { width: number; height: number; cell: number }) {
  return (
    <Shape
      sceneFunc={(ctx, shape) => {
        ctx.beginPath();
        for (let x = 0; x <= width; x += cell) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
        }
        for (let y = 0; y <= height; y += cell) {
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
        ctx.strokeShape(shape);
      }}
      stroke="#2a2a2a"
      strokeWidth={1}
      opacity={0.6}
      listening={false}
      perfectDrawEnabled={false}
    />
  );
}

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

export function TableCanvas({
  sceneId,
  gridSize: initialGridSize,
  backgroundUrl: initialBackgroundUrl,
  currentUserId,
  isMaster,
  combat: initialCombat,
  initialTokens,
  initialVersion,
}: {
  sceneId: string;
  gridSize: number;
  backgroundUrl: string | null;
  currentUserId: string;
  isMaster: boolean;
  combat: CombatState | null;
  initialTokens: TokenView[];
  initialVersion: number;
}) {
  const [combat, setCombat] = useState(initialCombat);
  const [gridSize, setGridSize] = useState(initialGridSize);
  const [backgroundUrl, setBackgroundUrl] = useState(initialBackgroundUrl);
  const [tokens, setTokens] = useState(initialTokens);
  const backgroundImage = useImage(backgroundUrl);
  const [view, setView] = useState<MapView>({ scale: 1, pos: { x: 0, y: 0 } });
  const { scale, pos } = view;
  // null até medir a tela de verdade (o enquadramento espera por ela).
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
  const size = measured ?? { width: 800, height: 600 };
  const [tool, setTool] = useState<MapTool>("mover");
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  // Menu do token (botão direito ou toque longo): o id do token, ou null fechado.
  const [menu, setMenu] = useState<string | null>(null);
  // Aviso curto sobre o mapa (token que não pôde ser movido ou tirado); some sozinho.
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const menuRef = useRef<HTMLDivElement>(null);
  // Tabuleiro: a mesma conta do servidor (lib/mesas/map.ts), com o tamanho da imagem carregada.
  const area = boardArea(backgroundImage && { width: backgroundImage.width, height: backgroundImage.height }, gridSize);
  const cols = Math.round(area.width / gridSize);
  const rows = Math.round(area.height / gridSize);
  // Grid e tokens chegam juntos (sceneView, uma leitura só); a recolocação pela mesma conta do servidor fica como
  // garantia para um token de grid antigo (ex.: movido na hora pelo próprio usuário) não pular nem piscar.
  const shownTokens = tokens.map((t) => ({ ...t, ...relocate(t, t.grid, gridSize, { cols, rows }) }));

  // Abre enquadrado na cena (a mesma conta do botão Enquadrar): ao entrar, ao recarregar e ao trocar a cena ou o fundo,
  // depois de medir a tela e de a imagem nova carregar. Mudar o grid no meio do jogo não mexe na vista.
  const fitKey = measured && (!backgroundUrl || backgroundImage?.dataset.src === backgroundUrl) ? `${sceneId}|${backgroundUrl}` : null;
  const [fittedKey, setFittedKey] = useState<string | null>(null);
  if (fitKey && fitKey !== fittedKey) {
    setFittedKey(fitKey);
    setView(fitView(area, measured!));
  }
  // O Realtime da cena só traz o número da versão; o mapa busca o resto (sceneView, já conferido no servidor) e
  // aplica. Uma busca por vez, resposta velha descartada (lib/mesas/scene-sync.ts).
  const sync = useRef(initialSync(initialVersion));
  const shownCombat = useRef(initialCombat);
  const load = useCallback(
    async function run() {
      const view = await sceneViewAction(sceneId).catch(() => null);
      const r = onResponse(sync.current, view?.version ?? null);
      sync.current = r.state;
      if (r.apply && view) {
        setGridSize(view.gridSize);
        setBackgroundUrl(view.background?.url ?? null);
        setTokens(view.tokens);
        setCombat(view.combat);
        // A vez mudou: as ações do personagem da vez zeraram no servidor; as fichas abertas buscam de novo.
        if (sheetsChanged(shownCombat.current, view.combat)) {
          window.dispatchEvent(new Event(SHEETS_CHANGED_EVENT));
          const others = new BroadcastChannel(SHEETS_CHANNEL); // e as janelas separadas da ficha
          others.postMessage("changed");
          others.close();
        }
        shownCombat.current = view.combat;
      }
      if (r.fetch) void run();
    },
    [sceneId],
  );
  const step = useCallback(
    (next: ReturnType<typeof onRefresh>) => {
      sync.current = next.state;
      if (next.fetch) void load();
    },
    [load],
  );
  /** Depois de uma ação própria (deu certo ou não): busca na hora, sem depender do aviso. */
  const ownWrite = useCallback(() => step(onOwnWrite(sync.current)), [step]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setMeasured({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Aviso da cena pelo Realtime (filtrado no servidor: só esta cena, e o RLS só entrega a quem é da mesa): só o
  // número da versão. Ao conectar ou reconectar, e ao voltar para a aba, busca mesmo sem aviso (um pode ter se perdido).
  useEffect(() => {
    let cleanup = () => {};
    let cancelled = false;
    void createAuthedRealtimeClient().then((supabase) => {
      if (cancelled) return;
      const channel = supabase
        // wait: o SUBSCRIBED só chega com as mudanças do banco já ativas (sem isso, o servidor pode responder antes e
        // uma mudança feita logo depois se perde; a busca do SUBSCRIBED não a pegaria).
        .channel(`scene:${sceneId}`, { config: { postgres_changes_options: { wait: true } } })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cenas", filter: `id=eq.${sceneId}` }, (payload) => {
          step(onNotice(sync.current, (payload.new as { versao: number }).versao));
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") step(onRefresh(sync.current));
        });
      cleanup = () => void supabase.removeChannel(channel);
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") step(onRefresh(sync.current));
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(SCENE_CHANGED_EVENT, ownWrite);
    return () => {
      cancelled = true;
      cleanup();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(SCENE_CHANGED_EVENT, ownWrite);
    };
  }, [sceneId, step, ownWrite]);

  // Menu aberto: fecha com Esc ou ao tocar/clicar fora dele (arrastar o mapa ou um token e o zoom também fecham).
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    const onDown = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [menu]);

  const handleWheel = useCallback((e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    setMenu(null);
    const pointer = e.target.getStage()?.getPointerPosition();
    if (!pointer) return;
    const direction = e.evt.deltaY > 0 ? -1 : 1;
    setView((v) => zoomAt(v, pointer, v.scale * (1 + direction * 0.08)));
  }, []);

  /** Botões + e −: zoom em volta do centro da tela. */
  const zoomBy = (factor: number) => {
    setMenu(null);
    setView((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, v.scale * factor));
  };

  // Pinça (dois dedos): aplicada direto no Konva a cada quadro, sem passar pelo React; só o resultado vai para o estado
  // quando os dedos saem. O ponto do mapa entre os dedos acompanha o centro deles (zoom e arrasto juntos).
  const pinch = useRef<{ dist: number; center: { x: number; y: number }; view: MapView } | null>(null);
  function handleTouchMove(e: Konva.KonvaEventObject<TouchEvent>) {
    const stage = stageRef.current;
    const [a, b] = [e.evt.targetTouches[0], e.evt.targetTouches[1]]; // só dedos no mapa: o do "Fixar ponto" não conta
    if (!stage || !a || !b) return;
    e.evt.preventDefault();
    const box = stage.container().getBoundingClientRect();
    const p1 = { x: a.clientX - box.left, y: a.clientY - box.top };
    const p2 = { x: b.clientX - box.left, y: b.clientY - box.top };
    const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
    if (stage.isDragging()) stage.stopDrag();
    hideMeasure();
    const last = pinch.current;
    if (!last) {
      setMenu(null);
      pinch.current = { dist, center, view: { scale: stage.scaleX(), pos: stage.position() } };
      return;
    }
    const zoomed = zoomAt(last.view, last.center, last.view.scale * (dist / last.dist));
    const next = { scale: zoomed.scale, pos: { x: zoomed.pos.x + center.x - last.center.x, y: zoomed.pos.y + center.y - last.center.y } };
    stage.scale({ x: next.scale, y: next.scale });
    stage.position(next.pos);
    stage.batchDraw();
    pinch.current = { dist, center, view: next };
  }
  function handleTouchEnd(e: Konva.KonvaEventObject<TouchEvent>) {
    if (!pinch.current || e.evt.targetTouches.length >= 2) return;
    setView(pinch.current.view);
    pinch.current = null;
  }

  // Medir (reta com dobras, cone, raio, muro e cilindro): só visual e privado, numa camada própria atualizada direto
  // no Konva (sem redesenhar o mapa pelo React). Os tamanhos saem do arrasto. Some ao soltar, ao trocar de ferramenta
  // e com Esc. Nada vai ao banco nem ao Realtime. O jogador não recebe as criaturas ocultas, então elas nunca aparecem
  // destacadas para ele.
  const [shape, setShape] = useState<MeasureShape>(loadShape);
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
      const r = pathDistance([...run.points, p], g, { cols, rows });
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
        const origin = cell && shownTokens.some((t) => t.x === cell.x && t.y === cell.y);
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
      const hit = new Set(tokensHit(template, shownTokens));
      const wallLike = shape === "muro" || shape === "cilindro";
      const touching = new Set(wallLike ? tokensTouching(template, shownTokens) : []);
      for (const t of shownTokens) {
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
    if (tool !== "medir" || !e.evt.isPrimary || e.evt.button !== 0) return;
    const start = mapPoint(e.evt);
    measureRun.current = { pointerId: e.evt.pointerId, points: [start], cursor: start };
    setMeasuring(true);
    drawMeasure();
  }
  function handlePointerMove(e: Konva.KonvaEventObject<PointerEvent>) {
    const run = measureRun.current;
    if (!run || run.pointerId !== e.evt.pointerId || pinch.current) return;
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
  function chooseTool(next: MapTool) {
    hideMeasure();
    setMenu(null);
    setTool(next);
  }
  function chooseShape(next: MeasureShape) {
    setShape(next);
    saveShape(next);
    chooseTool("medir");
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hideMeasure();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Casa sob um ponto do mapa (null fora do grid). */
  const cellAt = (p: { x: number; y: number }) => {
    const x = Math.floor(p.x / gridSize);
    const y = Math.floor(p.y / gridSize);
    return x >= 0 && y >= 0 && x < cols && y < rows ? { x, y } : null;
  };

  /** Personagem ou criatura (instância) colocados ou movidos para a casa. */
  async function place(ref: TokenRef, cell: { x: number; y: number }) {
    const before = tokens.find((t) => refOf(t)?.id === ref.id); // undefined: token novo, vindo da lateral
    setTokens((prev) => prev.map((t) => (refOf(t)?.id === ref.id ? { ...t, ...cell, grid: gridSize } : t))); // move na hora
    const call = ref.kind === "personagem" ? placeTokenAction(sceneId, ref.id, cell.x, cell.y) : placeCreatureTokenAction(sceneId, ref.id, cell.x, cell.y);
    settle(await safe(call, null), before, "mover");
  }

  /**
   * Depois de pôr, mover ou tirar: busca em seguida (aceito, mostra o token; um token novo não tem como aparecer
   * antes). Recusado (false) ou sem rede (null): só aquele token volta a como estava (os outros, movidos no meio ou
   * vindos do Realtime, ficam) e um aviso diz o que houve.
   */
  function settle(ok: boolean | null, before: TokenView | undefined, what: "mover" | "tirar") {
    if (!ok) {
      if (before) setTokens((prev) => [...prev.filter((t) => t.id !== before.id), before]);
      setNotice(ok === null ? `Sem conexão: não deu para ${what} o token.` : `Não deu para ${what} o token.`);
    }
    ownWrite();
  }

  /** Tira do mapa (lixeira do menu do token): sem confirmação, o botão direito + lixeira já são duas etapas. */
  async function remove(t: TokenView) {
    const ref = refOf(t);
    if (!ref) return;
    const before = t;
    setTokens((prev) => prev.filter((x) => x.id !== t.id));
    const call = ref.kind === "personagem" ? removeTokenAction(sceneId, ref.id) : removeCreatureTokenAction(sceneId, ref.id);
    settle(await safe(call, null), before, "tirar");
  }

  /** Abre a ficha do token: a barra lateral (Fichas) ou a ficha da criatura (aba Mestre) ouvem o aviso. */
  function openSheet(t: TokenView) {
    const ref = refOf(t);
    if (ref) window.dispatchEvent(new CustomEvent<OpenSheetDetail>(OPEN_SHEET_EVENT, { detail: ref }));
  }

  const canControl = (t: TokenView) => canControlToken(t, currentUserId, isMaster);
  const menuToken = shownTokens.find((t) => t.id === menu && canControl(t));
  const anchor = menuToken && menuAnchor(menuToken, gridSize, scale, pos);

  // Personagem arrastado da lista de Fichas (ou criatura da aba Mestre) e solto no mapa: entra na casa onde foi solto.
  function handleDrop(event: React.DragEvent) {
    const characterId = event.dataTransfer.getData(CHARACTER_DRAG_TYPE);
    const instanceId = event.dataTransfer.getData(CREATURE_DRAG_TYPE);
    const stage = stageRef.current;
    if ((!characterId && !instanceId) || !stage) return;
    event.preventDefault();
    stage.setPointersPositions(event.nativeEvent);
    const p = stage.getRelativePointerPosition();
    const cell = p && cellAt(p);
    if (cell) void place(characterId ? { kind: "personagem", id: characterId } : { kind: "criatura", id: instanceId }, cell);
  }

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full touch-none bg-background"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(CHARACTER_DRAG_TYPE) || e.dataTransfer.types.includes(CREATURE_DRAG_TYPE)) e.preventDefault();
      }}
      onDrop={handleDrop}
    >
      {notice && (
        <p role="alert" className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive shadow-lg">
          {notice}
        </p>
      )}
      <CombatTracker sceneId={sceneId} combat={combat} tokens={tokens} currentUserId={currentUserId} isMaster={isMaster} onChanged={ownWrite} />
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        scaleX={scale}
        scaleY={scale}
        x={pos.x}
        y={pos.y}
        draggable={tool === "mover"}
        onDragStart={() => setMenu(null)} // o mapa ou um token começou a ser arrastado
        onDragEnd={(e) => {
          if (e.target === e.target.getStage()) setView((v) => ({ ...v, pos: { x: e.target.x(), y: e.target.y() } }));
        }}
        onWheel={handleWheel}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={handlePointerEnd}
        // Botão direito com o esquerdo apertado: o navegador não manda pointerdown (botões juntos), mas manda mousedown.
        onMouseDown={(e) => e.evt.button === 2 && pinPoint()}
        onContextMenu={(e) => tool === "medir" && e.evt.preventDefault()} // medindo, nem o menu do navegador
      >
        <Layer listening={false}>
          <Group clipX={0} clipY={0} clipWidth={area.width} clipHeight={area.height}>
            <Rect width={area.width} height={area.height} fill="#171717" />
            {backgroundImage && <KonvaImage image={backgroundImage} width={area.imageWidth} height={area.imageHeight} />}
            <GridLines width={area.width} height={area.height} cell={gridSize} />
          </Group>
        </Layer>
        {/* Medindo, os tokens não respondem: arrastar mede, não move. */}
        <Layer listening={tool === "mover"}>
          {shownTokens.map((t) => (
            <TokenNode
              key={t.id}
              token={t}
              cell={gridSize}
              canMove={canControl(t)}
              onMove={(node) => {
                const cell = cellAt({ x: node.x() + gridSize / 2, y: node.y() + gridSize / 2 });
                node.position({ x: (cell?.x ?? t.x) * gridSize, y: (cell?.y ?? t.y) * gridSize }); // encaixa na casa
                const ref = refOf(t);
                if (cell && ref) void place(ref, cell);
              }}
              onMenu={() => setMenu(t.id)}
              onOpen={() => openSheet(t)}
            />
          ))}
        </Layer>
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
      </Stage>
      <MapToolbar
        tool={tool}
        shape={shape}
        onMove={() => chooseTool("mover")}
        onShape={chooseShape}
        onPin={measuring && shape === "reta" ? pinPoint : undefined}
        onZoomIn={() => zoomBy(1.25)}
        onZoomOut={() => zoomBy(1 / 1.25)}
        onFit={() => (setMenu(null), setView(fitView(area, size)))}
      />
      {menuToken && anchor && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Ações de ${menuToken.name}`}
          className="absolute z-20 flex -translate-y-1/2 gap-1.5"
          style={{ left: anchor.x + 6, top: anchor.y }}
        >
          <button
            type="button"
            role="menuitem"
            autoFocus
            title="Tirar do mapa"
            aria-label={`Tirar ${menuToken.name} do mapa`}
            onClick={() => {
              setMenu(null);
              void remove(menuToken);
            }}
            className="flex size-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11"
          >
            <Trash2 className="size-4" />
          </button>
          <button
            type="button"
            role="menuitem"
            title="Abrir a ficha"
            aria-label={`Abrir a ficha de ${menuToken.name}`}
            onClick={() => {
              setMenu(null);
              openSheet(menuToken);
            }}
            className="flex size-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11"
          >
            <Pencil className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

type TokenRef = { kind: TokenView["kind"]; id: string };
/** O personagem ou a criatura (instância) do token. */
const refOf = (t: TokenView): TokenRef | null =>
  t.kind === "personagem" ? (t.characterId ? { kind: "personagem", id: t.characterId } : null) : t.instanceId ? { kind: "criatura", id: t.instanceId } : null;

/**
 * Token no mapa: a imagem num círculo do tamanho da casa (sem imagem: a inicial) e o nome embaixo. Criatura: borda
 * vermelha; oculta (só o Mestre a recebe) fica translúcida e tracejada. Quem controla o token: botão direito ou toque
 * longo (~0,5 s parado) abre o menu; duplo clique ou toque duplo abre a ficha. O menu do navegador nunca abre em cima
 * do token. Arrastar só começa depois de 8 px, para o tremor do dedo no toque longo não virar arrasto.
 */
function TokenNode({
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
