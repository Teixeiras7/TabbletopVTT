import { describe, expect, it } from "vitest";
import { GRID_SIZES, MAP_SIZE, boardCells, canControlToken, insideBoard, menuAnchor, relocate } from "./map";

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
