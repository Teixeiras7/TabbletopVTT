/** Lado do mapa em pixels. Fixo: mudar o tamanho do quadrado só muda quantas casas cabem, nunca o espaço. */
export const MAP_SIZE = 1440;

// Só tamanhos que dividem MAP_SIZE exatamente (16 a 160 px), para o mapa
// fechar sem uma casa cortada na borda.
export const GRID_SIZES = [16, 18, 20, 24, 30, 32, 36, 40, 45, 48, 60, 72, 80, 90, 96, 120, 144, 160] as const;


/** Posição em GRID_SIZES do tamanho mais próximo (um valor antigo fora da lista ainda aparece no controle). */
export function nearestGridSizeIndex(size: number) {
  let best = 0;
  GRID_SIZES.forEach((candidate, index) => {
    if (Math.abs(candidate - size) < Math.abs((GRID_SIZES[best] ?? candidate) - size)) best = index;
  });
  return best;
}

/** Tamanho da imagem de fundo em pixels (lido do arquivo no servidor); null = sem imagem. */
export type BoardImage = { width: number; height: number } | null;

/**
 * Tamanho do tabuleiro em pixels: sem imagem, um quadrado de MAP_SIZE; com imagem, a proporção dela (o lado maior =
 * MAP_SIZE), cortado em casas inteiras para o grid fechar na borda. A imagem nunca é esticada. A mesma conta no
 * navegador (desenho) e no servidor (casa válida do token).
 */
export function boardArea(image: BoardImage, cell: number) {
  if (!image) return { width: MAP_SIZE, height: MAP_SIZE, imageWidth: 0, imageHeight: 0 };
  const scale = MAP_SIZE / Math.max(image.width, image.height);
  const imageWidth = image.width * scale;
  const imageHeight = image.height * scale;
  const fit = (px: number) => Math.max(cell, Math.floor(px / cell) * cell);
  return { width: fit(imageWidth), height: fit(imageHeight), imageWidth, imageHeight };
}

export type BoardCells = { cols: number; rows: number };

export function boardCells(image: BoardImage, cell: number): BoardCells {
  const area = boardArea(image, cell);
  return { cols: Math.round(area.width / cell), rows: Math.round(area.height / cell) };
}

export const insideBoard = (p: { x: number; y: number }, b: BoardCells) => p.x >= 0 && p.y >= 0 && p.x < b.cols && p.y < b.rows;

/**
 * Nova casa do token quando o grid ou o tabuleiro mudam: a casa sob o mesmo ponto do mapa (o centro da casa antiga),
 * e, se cair fora do tabuleiro, a casa válida mais próxima.
 */
export function relocate(p: { x: number; y: number }, fromCell: number, toCell: number, b: BoardCells) {
  const to = (v: number, max: number) => Math.min(max - 1, Math.max(0, Math.floor(((v + 0.5) * fromCell) / toCell)));
  return { x: to(p.x, b.cols), y: to(p.y, b.rows) };
}

/** Tipo do arrasto da lista de Fichas para o mapa (o dado é o id do personagem). */
export const CHARACTER_DRAG_TYPE = "application/x-personagem";
/** Criatura arrastada da aba Mestre para o mapa (o dado é o id da instância). */
export const CREATURE_DRAG_TYPE = "application/x-criatura";

/** Evento da página: o usuário mudou a cena fora do mapa (grid ou fundo, na aba Mestre); o mapa busca na hora. */
export const SCENE_CHANGED_EVENT = "vtt:cena-mudou";

/** Evento da página: algo do mapa mudou as fichas (ex.: no combate, as ações do personagem da vez zeram). */
export const SHEETS_CHANGED_EVENT = "vtt:fichas-mudaram";
/** O mesmo aviso para as janelas separadas da ficha (BroadcastChannel do navegador, mesmo site). */
export const SHEETS_CHANNEL = "vtt-fichas";
/** Aviso entre as janelas do Mestre quando uma criatura muda (dano, imagem, revelar, apagar): a lista da aba Mestre e
 * as fichas de criatura abertas em janela separada buscam de novo (BroadcastChannel do navegador, mesmo site). */
export const CREATURES_CHANNEL = "vtt-criaturas";

/**
 * Quem mexe no token pelo mapa (arrastar, menu do botão direito): o Mestre em todos; o jogador só nos personagens dele.
 * Criatura é só do Mestre. É só a tela: o servidor confere de novo em cada ação.
 */
export const canControlToken = (t: { kind: "personagem" | "criatura"; ownerId: string | null }, userId: string, isMaster: boolean) =>
  isMaster || (t.kind === "personagem" && t.ownerId === userId);

/** Ponto da tela (dentro do mapa) onde o menu do token abre: a borda direita da casa, na altura do meio. */
export function menuAnchor(cell: { x: number; y: number }, gridSize: number, scale: number, pos: { x: number; y: number }) {
  return { x: pos.x + (cell.x + 1) * gridSize * scale, y: pos.y + (cell.y + 0.5) * gridSize * scale };
}

/** Evento da página: abrir a ficha do token (lápis ou duplo clique no mapa). `detail`: { kind, id }. */
export const OPEN_SHEET_EVENT = "vtt:abrir-ficha";
export type OpenSheetDetail = { kind: "personagem" | "criatura"; id: string };

// Barra do mapa: zoom, enquadrar e régua (só visuais; nada vai ao banco).
export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 3;
export const clampZoom = (s: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s));

type Point = { x: number; y: number };
export type MapView = { scale: number; pos: Point };

/** Zoom em volta de um ponto da tela (ponteiro, centro da pinça ou da tela): o ponto do mapa sob ele não sai do lugar. */
export function zoomAt(view: MapView, pointer: Point, nextScale: number): MapView {
  const scale = clampZoom(nextScale);
  if (scale === view.scale) return view;
  return {
    scale,
    pos: {
      x: pointer.x - ((pointer.x - view.pos.x) / view.scale) * scale,
      y: pointer.y - ((pointer.y - view.pos.y) / view.scale) * scale,
    },
  };
}

/** Enquadrar: o tabuleiro inteiro na tela, centralizado, com uma margem pequena. */
export function fitView(area: { width: number; height: number }, screen: { width: number; height: number }, margin = 16): MapView {
  const scale = clampZoom(Math.min((screen.width - margin * 2) / area.width, (screen.height - margin * 2) / area.height));
  return { scale, pos: { x: (screen.width - area.width * scale) / 2, y: (screen.height - area.height * scale) / 2 } };
}

/**
 * Reta do Medir, com dobras: pontos (pixels do mapa) viram casas, e cada trecho é a reta entre os centros delas.
 * Ponto fora do tabuleiro conta como a casa da borda (as casas do boardCells); ponto repetido na mesma casa não cria
 * trecho. Cada trecho e o total com uma casa decimal; o total soma os trechos exatos e arredonda uma vez só. Só para
 * medir à vista: o movimento do combate (fatia 2) terá conta própria, de borda a borda da base (plano-combate §2.1).
 */
export function pathDistance(points: Point[], gridSize: number, board: BoardCells) {
  const cellOf = (p: Point) => ({
    x: Math.min(board.cols - 1, Math.max(0, Math.floor(p.x / gridSize))),
    y: Math.min(board.rows - 1, Math.max(0, Math.floor(p.y / gridSize))),
  });
  const cells: Point[] = [];
  for (const c of points.map(cellOf)) {
    const last = cells.at(-1);
    if (!last || last.x !== c.x || last.y !== c.y) cells.push(c);
  }
  const exact = cells.slice(1).map((c, i) => Math.hypot(c.x - cells[i]!.x, c.y - cells[i]!.y));
  const round = (n: number) => Math.round(n * 10) / 10;
  return { cells, legs: exact.map(round), total: round(exact.reduce((a, b) => a + b, 0)) };
}

/** Medida em polegadas (1 casa = 1″), com até uma casa decimal: "4″", "4,2″". */
export const formatInches = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString("pt-BR")}″`;
