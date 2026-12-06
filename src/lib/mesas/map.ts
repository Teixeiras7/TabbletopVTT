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
