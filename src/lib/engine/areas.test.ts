import { describe, expect, it } from "vitest";
import { WALL, baseInCircle, baseInShape, sprayShape, sprayTip, sprayWidth, tokensHit, wallShape, type Pt } from "./areas";

// Unidades: casas (1 casa = 1″, p. 196); toda base tem 1″ de diâmetro (raio 0,5″, plano-combate §2.1).
const DIRS = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);
const O = { x: 10, y: 10 };
/** Ponto no referencial do gabarito (x ao longo do eixo, y para o lado) girado pelo ângulo, a partir da origem O. */
const local = (angle: number, x: number, y: number): Pt => ({
  x: O.x + x * Math.cos(angle) - y * Math.sin(angle),
  y: O.y + x * Math.sin(angle) + y * Math.cos(angle),
});

describe("raio (explosão / ADE de 3″, 4″ e 5″, p. 207)", () => {
  it.each([3, 4, 5])("ADE %i″: base só encostando na borda conta; 0,1″ para dentro conta; 0,1″ para fora não", (d) => {
    for (const a of DIRS) {
      expect(baseInCircle(local(a, d / 2 + 0.5, 0), O, d)).toBe(true);
      expect(baseInCircle(local(a, d / 2 + 0.4, 0), O, d)).toBe(true);
      expect(baseInCircle(local(a, d / 2 + 0.6, 0), O, d)).toBe(false);
    }
  });
});

describe("cone (rajada RJ 6/8/10, p. 207-208 e modelo da p. 342)", () => {
  it("largura: 0,4″ na ponta + 0,14″ por polegada (1,24″ / 1,52″ / 1,8″ no fim)", () => {
    expect(sprayWidth(0)).toBeCloseTo(0.4);
    expect(sprayWidth(6)).toBeCloseTo(1.24);
    expect(sprayWidth(8)).toBeCloseTo(1.52);
    expect(sprayWidth(10)).toBeCloseTo(1.8);
  });

  it.each([6, 8, 10])("RJ %i: lado, fim e ponta, encostando, 0,1″ dentro e fora, nas 8 direções", (len) => {
    for (const a of DIRS) {
      const shape = sprayShape(O, a, len);
      const side = sprayWidth(len / 2) / 2; // meia largura no meio do gabarito
      // a borda comprida é inclinada: a distância até ela é medida na perpendicular, então andamos pela normal
      const tilt = Math.atan(0.07);
      const atSide = (gap: number) => local(a, len / 2 - gap * Math.sin(tilt), side + gap * Math.cos(tilt));
      expect(baseInShape(atSide(0.5), shape)).toBe(true);
      expect(baseInShape(atSide(0.4), shape)).toBe(true);
      expect(baseInShape(atSide(0.6), shape)).toBe(false);
      expect(baseInShape(local(a, len + 0.5, 0), shape)).toBe(true); // fim
      expect(baseInShape(local(a, len + 0.4, 0), shape)).toBe(true);
      expect(baseInShape(local(a, len + 0.6, 0), shape)).toBe(false);
      expect(baseInShape(local(a, -0.5, 0), shape)).toBe(true); // ponta
      expect(baseInShape(local(a, -0.6, 0), shape)).toBe(false);
      expect(baseInShape(local(a, -3, 0), shape)).toBe(false); // atrás de quem dispara
      expect(baseInShape(local(a, len / 2, 0), shape)).toBe(true); // no eixo
    }
  });

  it("partindo de um token, a ponta sai da borda da base dele (0,5″ do centro), na direção do arrasto", () => {
    const tip = sprayTip({ x: 3.5, y: 3.5 }, { x: 9.5, y: 3.5 }, true);
    expect(tip.x).toBeCloseTo(4);
    expect(tip.y).toBeCloseTo(3.5);
    expect(sprayTip({ x: 3.2, y: 3.7 }, { x: 9, y: 3.7 }, false)).toEqual({ x: 3.2, y: 3.7 }); // casa vazia: o ponto do toque
  });
});

describe("muro (4″ × 0,75″, medido no modelo da p. 342, a confirmar)", () => {
  it("lado comprido e lado curto, encostando, 0,1″ dentro e fora, nas 8 direções (gira em volta do centro)", () => {
    expect(WALL).toEqual({ length: 4, width: 0.75 });
    for (const a of DIRS) {
      const shape = wallShape(O, a);
      const halfW = WALL.width / 2;
      const halfL = WALL.length / 2;
      expect(baseInShape(local(a, 0, halfW + 0.5), shape)).toBe(true);
      expect(baseInShape(local(a, 0, halfW + 0.4), shape)).toBe(true);
      expect(baseInShape(local(a, 0, halfW + 0.6), shape)).toBe(false);
      expect(baseInShape(local(a, halfL + 0.5, 0), shape)).toBe(true);
      expect(baseInShape(local(a, -halfL - 0.4, 0), shape)).toBe(true);
      expect(baseInShape(local(a, halfL + 0.6, 0), shape)).toBe(false);
    }
  });
});

describe("tokens atingidos", () => {
  it("o centro da base é o meio da casa; girar o gabarito e os tokens juntos não muda quem é atingido", () => {
    const tokens = [
      { id: "a", x: 5, y: 3 },
      { id: "b", x: 8, y: 3 },
      { id: "c", x: 5, y: 6 },
      { id: "d", x: 1, y: 3 },
    ];
    const origin = { x: 3.5, y: 3.5 };
    expect(tokensHit(sprayShape(sprayTip(origin, { x: 9.5, y: 3.5 }, true), 0, 8), tokens)).toEqual(["a", "b"]);
    expect(tokensHit({ kind: "circle", center: { x: 5.5, y: 3.5 }, diameter: 3 }, tokens)).toEqual(["a"]);
    // girar 90° em volta da origem: (x, y) → (−y, x) em relação a ela
    const turn = (t: { id: string; x: number; y: number }) => {
      const cx = t.x + 0.5 - origin.x;
      const cy = t.y + 0.5 - origin.y;
      return { id: t.id, x: origin.x - cy - 0.5, y: origin.y + cx - 0.5 };
    };
    expect(tokensHit(sprayShape(sprayTip(origin, { x: 3.5, y: 9.5 }, true), Math.PI / 2, 8), tokens.map(turn))).toEqual(["a", "b"]);
  });
});
