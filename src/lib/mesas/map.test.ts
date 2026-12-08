import { describe, expect, it } from "vitest";
import { GRID_SIZES, MAP_SIZE, ZOOM_MAX, ZOOM_MIN, boardArea, boardCells, canControlToken, clampZoom, fitView, formatInches, insideBoard, menuAnchor, pathDistance, relocate, zoomAt } from "./map";

// Tabuleiro real: sem imagem, a área padrão (MAP_SIZE²); com imagem, a proporção dela (lado maior = MAP_SIZE).
const narrow = { width: 1000, height: 1440 }; // retrato, mais estreito que o padrão (o caso do bug)

describe("casas do tabuleiro", () => {
  it("sem imagem: MAP_SIZE / grid; com imagem: a proporção dela", () => {
    expect(boardCells(null, 45)).toEqual({ cols: 32, rows: 32 });
    expect(boardCells(narrow, 45)).toEqual({ cols: 22, rows: 32 });
    expect(boardCells(narrow, 80)).toEqual({ cols: 12, rows: 18 });
    expect(boardCells({ width: 2880, height: 1200 }, 45)).toEqual({ cols: 32, rows: 13 }); // reduzida a MAP_SIZE de largura
  });

  it("borda: última coluna e última linha aceitas, uma casa além recusada, em todos os grids", () => {
    for (const bg of [null, narrow, { width: 1440, height: 600 }]) {
      for (const cell of GRID_SIZES) {
        const { cols, rows } = boardCells(bg, cell);
        expect(insideBoard({ x: cols - 1, y: rows - 1 }, { cols, rows })).toBe(true);
        expect(insideBoard({ x: cols, y: rows - 1 }, { cols, rows })).toBe(false);
        expect(insideBoard({ x: cols - 1, y: rows }, { cols, rows })).toBe(false);
        expect(insideBoard({ x: -1, y: 0 }, { cols, rows })).toBe(false);
        expect(cols * cell).toBeLessThanOrEqual(MAP_SIZE);
      }
    }
  });
});

describe("recolocar os tokens", () => {
  it("imagem estreita, grid 45 → 80 → 45: token no meio e perto da borda terminam dentro do mapa", () => {
    const at45 = boardCells(narrow, 45);
    const at80 = boardCells(narrow, 80);
    const middle = { x: 11, y: 16 };
    const edge = { x: at45.cols - 1, y: at45.rows - 1 };
    for (const start of [middle, edge]) {
      const big = relocate(start, 45, 80, at80);
      expect(insideBoard(big, at80)).toBe(true);
      const back = relocate(big, 80, 45, at45);
      expect(insideBoard(back, at45)).toBe(true);
    }
    expect(relocate(middle, 45, 80, at80)).toEqual({ x: 6, y: 9 }); // fica sob o mesmo ponto do mapa
    expect(relocate(edge, 45, 80, at80)).toEqual({ x: 11, y: 17 }); // caiu fora: casa válida mais próxima
  });

  it("trocar ou remover a imagem (mesmo grid): fica onde está, ou vai para a casa válida mais próxima", () => {
    const wide = boardCells({ width: 1440, height: 600 }, 45); // 32 × 13
    expect(relocate({ x: 11, y: 16 }, 45, 45, wide)).toEqual({ x: 11, y: 12 });
    expect(relocate({ x: 21, y: 31 }, 45, 45, boardCells(null, 45))).toEqual({ x: 21, y: 31 }); // removeu: área maior
  });
});

describe("menu do token (botão direito / toque longo)", () => {
  const mine = { kind: "personagem" as const, ownerId: "eu" };
  const theirs = { kind: "personagem" as const, ownerId: "outro" };
  const creature = { kind: "criatura" as const, ownerId: null };

  it("o Mestre controla todos; o jogador só os próprios personagens, nunca criatura", () => {
    expect([mine, theirs, creature].map((t) => canControlToken(t, "mestre", true))).toEqual([true, true, true]);
    expect([mine, theirs, creature].map((t) => canControlToken(t, "eu", false))).toEqual([true, false, false]);
  });

  it("o menu fica à direita do token, na altura do meio, com o zoom e o deslocamento do mapa", () => {
    expect(menuAnchor({ x: 2, y: 3 }, 40, 1, { x: 0, y: 0 })).toEqual({ x: 120, y: 140 });
    expect(menuAnchor({ x: 2, y: 3 }, 40, 2, { x: 10, y: -20 })).toEqual({ x: 250, y: 260 });
    expect(menuAnchor({ x: 0, y: 0 }, 40, 0.5, { x: 0, y: 0 })).toEqual({ x: 20, y: 10 });
  });
});

describe("zoom e enquadrar (barra do mapa)", () => {
  it("o zoom fica entre o mínimo e o máximo", () => {
    expect(clampZoom(0.01)).toBe(ZOOM_MIN);
    expect(clampZoom(99)).toBe(ZOOM_MAX);
    expect(clampZoom(1.3)).toBe(1.3);
  });

  it("zoom em volta de um ponto: o ponto do mapa sob ele não sai do lugar", () => {
    const view = { scale: 1, pos: { x: 40, y: -20 } };
    const pointer = { x: 300, y: 200 };
    const before = { x: (pointer.x - view.pos.x) / view.scale, y: (pointer.y - view.pos.y) / view.scale };
    const next = zoomAt(view, pointer, 2);
    expect(next.scale).toBe(2);
    expect(next.pos.x + before.x * next.scale).toBeCloseTo(pointer.x);
    expect(next.pos.y + before.y * next.scale).toBeCloseTo(pointer.y);
  });

  it("zoom já no limite: nada se move", () => {
    const view = { scale: ZOOM_MAX, pos: { x: 10, y: 10 } };
    expect(zoomAt(view, { x: 100, y: 100 }, ZOOM_MAX * 2)).toEqual(view);
  });

  it("enquadrar: o tabuleiro inteiro cabe na tela, centralizado (largo em tela alta, alto em tela larga)", () => {
    for (const [area, screen] of [
      [{ width: 1440, height: 600 }, { width: 400, height: 800 }],
      [boardArea(narrow, 45), { width: 1200, height: 500 }],
    ] as const) {
      const { scale, pos } = fitView(area, screen);
      expect(area.width * scale).toBeLessThanOrEqual(screen.width);
      expect(area.height * scale).toBeLessThanOrEqual(screen.height);
      expect(pos.x + (area.width * scale) / 2).toBeCloseTo(screen.width / 2);
      expect(pos.y + (area.height * scale) / 2).toBeCloseTo(screen.height / 2);
      expect(scale).toBeGreaterThanOrEqual(ZOOM_MIN);
    }
  });
});

describe("reta do Medir (entre os centros das casas, com dobras)", () => {
  const board = boardCells(null, 45); // 32 × 32
  const at = (cx: number, cy: number) => ({ x: cx * 45 + 10, y: cy * 45 + 30 }); // um ponto qualquer dentro da casa

  it("mesma casa = 0; reta de 4 casas = 4; diagonal 3 × 4 = 5; uma casa decimal", () => {
    expect(pathDistance([at(2, 2), at(2, 2)], 45, board).total).toBe(0);
    expect(pathDistance([at(1, 1), at(5, 1)], 45, board).total).toBe(4);
    expect(pathDistance([at(0, 0), at(3, 4)], 45, board).total).toBe(5);
    expect(pathDistance([at(0, 0), at(4, 1)], 45, board).total).toBe(4.1); // √17 = 4,12…
  });

  it("com dobras: um L de 3 + 4 dá 7; um Z soma os três trechos", () => {
    const l = pathDistance([at(0, 0), at(3, 0), at(3, 4)], 45, board);
    expect(l.legs).toEqual([3, 4]);
    expect(l.total).toBe(7);
    const z = pathDistance([at(0, 0), at(4, 0), at(0, 3), at(4, 3)], 45, board);
    expect(z.legs).toEqual([4, 5, 4]);
    expect(z.total).toBe(13);
  });

  it("ponto fixado na mesma casa do anterior não cria trecho de 0", () => {
    const r = pathDistance([at(0, 0), at(3, 0), at(3, 0), at(3, 4)], 45, board);
    expect(r.legs).toEqual([3, 4]);
    expect(r.cells).toHaveLength(3);
  });

  it("o total soma os trechos exatos e arredonda uma vez só no fim", () => {
    // dois trechos de √5 = 2,236…: cada um mostra 2,2, mas o total é 4,47… = 4,5 (e não 4,4)
    const r = pathDistance([at(0, 0), at(2, 1), at(4, 2)], 45, board);
    expect(r.legs).toEqual([2.2, 2.2]);
    expect(r.total).toBe(4.5);
  });

  it("ponto fora do tabuleiro conta como a casa da borda, pelas mesmas casas do boardCells", () => {
    const b = boardCells(narrow, 45); // 22 × 32
    const r = pathDistance([{ x: 10, y: 10 }, { x: 99999, y: 10 }], 45, b);
    expect(r.cells.at(-1)).toEqual({ x: b.cols - 1, y: 0 });
    expect(r.total).toBe(b.cols - 1);
    expect(pathDistance([{ x: -50, y: -50 }, at(0, 0)], 45, b).total).toBe(0);
  });

  it("medidas em polegadas (1 casa = 1″), com uma casa decimal", () => {
    expect(formatInches(4)).toBe("4″");
    expect(formatInches(4.2)).toBe("4,2″");
    expect(formatInches(0)).toBe("0″");
  });
});
