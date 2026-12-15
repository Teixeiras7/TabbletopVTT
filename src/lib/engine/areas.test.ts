import { describe, expect, it } from "vitest";
import {
  CYLINDER_WIDTH,
  baseInCircle,
  baseInShape,
  blastDiameter,
  blastTo,
  coneTo,
  cylinderTo,
  snapSpray,
  sprayShape,
  sprayTip,
  sprayWidth,
  tokensHit,
  tokensTouching,
  wallRect,
  type Pt,
} from "./areas";

// Unidades: casas (1 casa = 1″, p. 196); toda base tem 1″ de diâmetro (raio 0,5″, plano-combate §2.1).
// Atingido = parte da base DENTRO do gabarito (sobreposição de verdade); só encostar na borda NÃO conta.
const DIRS = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);
const O = { x: 10.5, y: 10.5 }; // meio de uma casa
/** Ponto no referencial do gabarito (x ao longo do eixo, y para o lado) girado pelo ângulo, a partir da origem O. */
const local = (angle: number, x: number, y: number): Pt => ({
  x: O.x + x * Math.cos(angle) - y * Math.sin(angle),
  y: O.y + x * Math.sin(angle) + y * Math.cos(angle),
});
const token = (id: string, dx: number, dy: number) => ({ id, x: 10 + dx, y: 10 + dy }); // casa relativa à de O

describe("raio (ADE), contado em casas a partir da borda da base", () => {
  it("tamanho = 2 × distância + 1, com a distância em degraus de 0,5 casa", () => {
    expect(blastDiameter(1.24)).toBe(3);
    expect(blastDiameter(1.26)).toBe(4);
    expect([0, 0.5, 1, 1.5, 2, 2.5, 3].map(blastDiameter)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(blastDiameter(-0.3)).toBe(1); // cursor ainda dentro da base
  });

  it("pelo cursor: o centro é o meio da casa e a distância é medida da borda da base, nas 8 direções", () => {
    for (const a of DIRS) {
      expect(blastTo(O, local(a, 0.5 + 1, 0)).diameter).toBe(3);
      expect(blastTo(O, local(a, 0.5 + 1.5, 0)).diameter).toBe(4);
      expect(blastTo(O, local(a, 0.5 + 2, 0)).diameter).toBe(5);
      expect(blastTo(O, local(a, 0.5 + 2, 0)).center).toEqual(O);
    }
  });

  it.each([3, 4, 5])("ADE %i″: base só encostando na borda NÃO conta; 0,1″ para dentro conta; 0,1″ para fora não", (d) => {
    for (const a of DIRS) {
      expect(baseInCircle(local(a, d / 2 + 0.5, 0), O, d)).toBe(false);
      expect(baseInCircle(local(a, d / 2 + 0.4, 0), O, d)).toBe(true);
      expect(baseInCircle(local(a, d / 2 + 0.6, 0), O, d)).toBe(false);
    }
  });

  it("3″ pega as 8 vizinhas (a da diagonal tem parte da base dentro) e não a base a 2 casas em linha reta (só encosta); 5″ pega", () => {
    const around = [token("diagonal", 1, 1), token("lado", 1, 0), token("reta2", 2, 0), token("2x1", 2, 1)];
    const neighbors = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].filter((dy) => dx || dy).map((dy) => token(`${dx},${dy}`, dx, dy)));
    expect(tokensHit({ kind: "circle", center: O, diameter: 3 }, neighbors)).toHaveLength(8);
    expect(tokensHit({ kind: "circle", center: O, diameter: 3 }, around)).toEqual(["diagonal", "lado"]);
    expect(tokensHit({ kind: "circle", center: O, diameter: 5 }, around)).toEqual(["diagonal", "lado", "reta2", "2x1"]);
  });
});

describe("cone (rajada, p. 207-208 e modelo da p. 342)", () => {
  it("largura: 0,4″ na ponta + 0,14″ por polegada (1,24″ / 1,52″ / 1,8″ no fim)", () => {
    expect(sprayWidth(0)).toBeCloseTo(0.4);
    expect(sprayWidth(6)).toBeCloseTo(1.24);
    expect(sprayWidth(8)).toBeCloseTo(1.52);
    expect(sprayWidth(10)).toBeCloseTo(1.8);
  });

  it("encaixe suave de 0,25″ nos tamanhos do livro (RJ 6/8/10); fora disso, livre", () => {
    expect(snapSpray(7.8)).toBe(8);
    expect(snapSpray(7.7)).toBe(7.7);
    expect(snapSpray(6.25)).toBe(6);
    expect(snapSpray(10.2)).toBe(10);
    expect(snapSpray(10.3)).toBe(10.3);
    expect(snapSpray(3.1)).toBe(3.1);
  });

  it("pelo cursor: comprimento medido da borda da base de onde começa, nas 8 direções", () => {
    for (const a of DIRS) {
      expect(coneTo(O, local(a, 0.5 + 7.1, 0), true)!.length).toBeCloseTo(7.1);
      expect(coneTo(O, local(a, 0.5 + 7.8, 0), true)!.length).toBe(8); // encaixa
      expect(coneTo(O, local(a, 5.3, 0), false)!.length).toBeCloseTo(5.3); // casa vazia: do ponto do toque
    }
    expect(coneTo(O, local(0, 0.55, 0), true)).toBeNull(); // ainda sem direção
  });

  it.each([6, 8, 10])("RJ %i: lado, fim e ponta: encostando não conta, 0,1″ dentro conta, 0,1″ fora não, nas 8 direções", (len) => {
    for (const a of DIRS) {
      const shape = sprayShape(O, a, len);
      const side = sprayWidth(len / 2) / 2; // meia largura no meio do gabarito
      // a borda comprida é inclinada: a distância até ela é medida na perpendicular, então andamos pela normal
      const tilt = Math.atan(0.07);
      const atSide = (gap: number) => local(a, len / 2 - gap * Math.sin(tilt), side + gap * Math.cos(tilt));
      expect(baseInShape(atSide(0.5), shape)).toBe(false);
      expect(baseInShape(atSide(0.4), shape)).toBe(true);
      expect(baseInShape(atSide(0.6), shape)).toBe(false);
      expect(baseInShape(local(a, len + 0.5, 0), shape)).toBe(false); // fim
      expect(baseInShape(local(a, len + 0.4, 0), shape)).toBe(true);
      expect(baseInShape(local(a, len + 0.6, 0), shape)).toBe(false);
      expect(baseInShape(local(a, -0.5, 0), shape)).toBe(false); // ponta
      expect(baseInShape(local(a, -0.4, 0), shape)).toBe(true);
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

describe("cilindro (largura fixa de 0,75″; o modelo da p. 342 tem 4″, a confirmar)", () => {
  it("começa no ponto de pressão e estica até o cursor: só o comprimento cresce; encostar não conta; 8 direções", () => {
    for (const a of DIRS) {
      for (const len of [1.5, 4, 6.3]) {
        const { shape, length } = cylinderTo(O, local(a, len, 0));
        expect(length).toBeCloseTo(len);
        const w = CYLINDER_WIDTH / 2;
        expect(baseInShape(local(a, len / 2, w + 0.5), shape)).toBe(false); // lado comprido, encostando
        expect(baseInShape(local(a, len / 2, -w - 0.4), shape)).toBe(true);
        expect(baseInShape(local(a, len / 2, w + 0.6), shape)).toBe(false);
        expect(baseInShape(local(a, len + 0.5, 0), shape)).toBe(false); // ponta do cursor, encostando
        expect(baseInShape(local(a, len + 0.4, 0), shape)).toBe(true);
        expect(baseInShape(local(a, len + 0.6, 0), shape)).toBe(false);
        expect(baseInShape(local(a, -0.5, 0), shape)).toBe(false); // ponta da pressão, encostando
        expect(baseInShape(local(a, -0.4, 0), shape)).toBe(true);
        expect(baseInShape(local(a, -0.6, 0), shape)).toBe(false);
        expect(baseInShape(O, shape)).toBe(true); // a base onde apertou
      }
    }
    expect(CYLINDER_WIDTH).toBe(0.75);
  });
});

describe("muro (retângulo livre, canto a canto, alinhado ao grid)", () => {
  it("cantos nas linhas do grid, em qualquer ordem; o comprimento é o lado maior", () => {
    const a = wallRect({ x: 2.3, y: 5.9 }, { x: 4.6, y: 4.1 });
    const b = wallRect({ x: 4.6, y: 4.1 }, { x: 2.3, y: 5.9 });
    expect(a).toEqual(b);
    expect(a.shape).toEqual([
      { x: 2, y: 4 },
      { x: 5, y: 4 },
      { x: 5, y: 6 },
      { x: 2, y: 6 },
    ]);
    expect([a.length, a.width]).toEqual([3, 2]);
    expect(wallRect({ x: 1, y: 1 }, { x: 1.9, y: 6.5 })).toMatchObject({ length: 6, width: 1 });
  });

  it("arrastar sem sair da casa dá um muro de 1″ × 1″", () => {
    expect(wallRect({ x: 3.2, y: 3.2 }, { x: 3.8, y: 3.7 })).toMatchObject({ length: 1, width: 1 });
  });

  it("base encostando em cada lado NÃO conta; 0,1″ dentro conta; 0,1″ fora não", () => {
    const { shape } = wallRect({ x: 2, y: 4 }, { x: 4.5, y: 5.5 }); // x 2..5, y 4..6
    for (const [touching, inside, outside] of [
      [{ x: 1.5, y: 5 }, { x: 1.6, y: 5 }, { x: 1.4, y: 5 }], // esquerda
      [{ x: 5.5, y: 5 }, { x: 5.4, y: 5 }, { x: 5.6, y: 5 }], // direita
      [{ x: 3, y: 3.5 }, { x: 3, y: 3.6 }, { x: 3, y: 3.4 }], // cima
      [{ x: 3, y: 6.5 }, { x: 3, y: 6.4 }, { x: 3, y: 6.6 }], // baixo
    ] as const) {
      expect(baseInShape(touching, shape)).toBe(false);
      expect(baseInShape(inside, shape)).toBe(true);
      expect(baseInShape(outside, shape)).toBe(false);
    }
  });
});

describe("tolerância da sobreposição (1e-6″, só para o erro de ponto flutuante)", () => {
  it("sobreposição de 1e-7″ não conta; de 1e-3″ conta (círculo e polígono)", () => {
    expect(baseInCircle({ x: O.x + 2 - 1e-7, y: O.y }, O, 3)).toBe(false);
    expect(baseInCircle({ x: O.x + 2 - 1e-3, y: O.y }, O, 3)).toBe(true);
    const { shape } = wallRect({ x: 2, y: 4 }, { x: 2.5, y: 4.5 }); // x 2..3
    expect(baseInShape({ x: 1.5 + 1e-7, y: 4.5 }, shape)).toBe(false);
    expect(baseInShape({ x: 1.5 + 1e-3, y: 4.5 }, shape)).toBe(true);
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

describe("encostando (muro e cilindro): a base toca a borda sem nenhuma parte dentro", () => {
  // Muralha de Fogo e de Pedra não podem encostar em base (p. 236); Sais Espirituais precisam encostar (p. 285).
  const tok = (id: string, x: number, y: number) => ({ id, x, y });

  it("muro: a vizinha de lado encosta; a da diagonal não encosta (o canto fica a 0,71″); quem está dentro é atingido, não encostando", () => {
    const { shape } = wallRect({ x: 2, y: 4 }, { x: 4.5, y: 5.5 }); // x 2..5, y 4..6
    const tokens = [tok("dentro", 3, 4), tok("esquerda", 1, 4), tok("baixo", 3, 6), tok("diagonal", 1, 3), tok("longe", 0, 4)];
    expect(tokensHit(shape, tokens)).toEqual(["dentro"]);
    expect(tokensTouching(shape, tokens)).toEqual(["esquerda", "baixo"]);
  });

  it("cilindro, nas 8 direções: encostando no lado comprido e nas pontas; 0,1″ fora ou dentro não é encostar", () => {
    for (const a of DIRS) {
      const { shape } = cylinderTo(O, local(a, 4, 0));
      const w = CYLINDER_WIDTH / 2;
      const at = (along: number, side: number) => ({ id: `${along}:${side}`, x: local(a, along, side).x - 0.5, y: local(a, along, side).y - 0.5 });
      const tokens = [at(2, w + 0.5), at(4.5, 0), at(-0.5, 0), at(2, w + 0.6), at(2, -w - 0.4)];
      expect(tokensTouching(shape, tokens)).toEqual([`2:${w + 0.5}`, "4.5:0", "-0.5:0"]);
    }
  });

  it("raio: a base a 2 casas em linha reta de um raio de 3″ encosta", () => {
    expect(tokensTouching({ kind: "circle", center: O, diameter: 3 }, [tok("reta2", O.x + 2 - 0.5, O.y - 0.5)])).toEqual(["reta2"]);
  });
});
