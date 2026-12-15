// Gabaritos de área do livro (p. 207-208; modelos na p. 342; docs/regras-rajada-livro.md), em geometria pura. Hoje
// só a régua do mapa usa (destaque visual); a fatia 5 usa as mesmas funções para acertar os alvos de verdade.
// Unidades: casas (1 casa = 1″, p. 196). Toda base tem 1″ de diâmetro (plano-combate §2.1): o alvo conta se alguma
// parte da base está DENTRO do gabarito (sobreposição de verdade). Só encostar na borda (tangência) NÃO conta: na mesa,
// quem só roça a borda se livrou (decisão do usuário em 2026-12-10, substitui "encostar conta").

export type Pt = { x: number; y: number };
export type Circle = { kind: "circle"; center: Pt; diameter: number };
/** Gabarito: polígono convexo (cone, cilindro ou muro, pontas em ordem) ou círculo (explosão). */
export type Template = Pt[] | Circle;

export const BASE_RADIUS = 0.5;
/**
 * Folga para o erro de ponto flutuante (seno, cosseno, raiz): a sobreposição precisa passar de 1e-6″ (um milionésimo
 * de polegada) para contar. Assim a tangência exata nunca vira acerto por arredondamento.
 */
const OVERLAP_TOLERANCE = 1e-6;

/** Explosão / ADE: a base conta se a distância entre os centros é MENOR que o raio do círculo + o da base. */
export const baseInCircle = (base: Pt, center: Pt, diameter: number, r = BASE_RADIUS) =>
  Math.hypot(base.x - center.x, base.y - center.y) < diameter / 2 + r - OVERLAP_TOLERANCE;

/**
 * Raio (ADE) contado em casas: do centro da base até o cursor, menos a borda da base (0,5), em degraus de 0,5 casa;
 * tamanho = 2 × distância + 1, sempre inteiro (1,0 → 3″, 1,5 → 4″, 2,0 → 5″; o 3/4/5 do livro são degraus normais).
 */
export const blastDiameter = (fromEdge: number) => 2 * (Math.round(Math.max(0, fromEdge) * 2) / 2) + 1;

/** Explosão pelo arrasto: centro no meio da casa apertada, tamanho pela distância do cursor até a borda da base. */
export const blastTo = (center: Pt, cursor: Pt): Circle => ({
  kind: "circle",
  center,
  diameter: blastDiameter(Math.hypot(cursor.x - center.x, cursor.y - center.y) - BASE_RADIUS),
});

/** Largura da rajada a `d` polegadas da ponta: 0,4″ + 0,14″ por polegada (medido no modelo da p. 342). */
export const sprayWidth = (d: number) => 0.4 + 0.14 * d;

/** Ponto a `along` no eixo do ângulo e `side` para o lado, a partir de `o`. */
const at = (o: Pt, angle: number, along: number, side: number): Pt => ({
  x: o.x + along * Math.cos(angle) - side * Math.sin(angle),
  y: o.y + along * Math.sin(angle) + side * Math.cos(angle),
});

/** Rajada (RJ 6, 8 ou 10): trapézio com a ponta em `tip`, apontando no ângulo (radianos), comprimento a partir da ponta. */
export function sprayShape(tip: Pt, angle: number, length: number): Pt[] {
  const near = sprayWidth(0) / 2;
  const far = sprayWidth(length) / 2;
  return [at(tip, angle, 0, -near), at(tip, angle, length, -far), at(tip, angle, length, far), at(tip, angle, 0, near)];
}

/**
 * Onde fica a ponta da rajada: partindo de um token (`fromBase`), na borda da base dele, na direção do alvo (o livro
 * manda a ponta tocar a borda da base do ponto de origem); partindo de uma casa vazia, no próprio ponto.
 */
export function sprayTip(origin: Pt, toward: Pt, fromBase: boolean): Pt {
  if (!fromBase) return origin;
  const angle = Math.atan2(toward.y - origin.y, toward.x - origin.x);
  return at(origin, angle, BASE_RADIUS, 0);
}

const SPRAY_SIZES = [6, 8, 10];
/** Encaixe suave: a até 0,25″ de um tamanho do livro (RJ 6/8/10), gruda nele; fora disso, o comprimento é livre. */
export const snapSpray = (length: number) => SPRAY_SIZES.find((s) => Math.abs(length - s) <= 0.25 + 1e-9) ?? length;

/**
 * Rajada pelo arrasto: a ponta sai da borda da base (`fromBase`) ou do ponto do toque, aponta para o cursor, e o
 * comprimento é a distância da ponta até ele (com o encaixe). Null enquanto o cursor não saiu da ponta.
 */
export function coneTo(origin: Pt, cursor: Pt, fromBase: boolean) {
  const length = Math.hypot(cursor.x - origin.x, cursor.y - origin.y) - (fromBase ? BASE_RADIUS : 0);
  if (length < 0.1) return null;
  const angle = Math.atan2(cursor.y - origin.y, cursor.x - origin.x);
  const snapped = snapSpray(length);
  return { shape: sprayShape(sprayTip(origin, cursor, fromBase), angle, snapped), length: snapped };
}

/**
 * Cilindro: largura fixa de 0,75″ (o modelo de muro da p. 342 mede 4″ × 0,75″, a confirmar; Muralha de Fogo e de
 * Pedra, Sais Espirituais). Começa no ponto de pressão e estica até o cursor; só o comprimento cresce.
 */
export const CYLINDER_WIDTH = 0.75;
export function cylinderTo(start: Pt, cursor: Pt) {
  const length = Math.hypot(cursor.x - start.x, cursor.y - start.y);
  const angle = Math.atan2(cursor.y - start.y, cursor.x - start.x);
  const w = CYLINDER_WIDTH / 2;
  return { shape: [at(start, angle, 0, -w), at(start, angle, length, -w), at(start, angle, length, w), at(start, angle, 0, w)], length };
}

/**
 * Muro livre: retângulo alinhado ao grid, do canto da casa apertada ao canto oposto da casa do cursor (as duas casas
 * entram). Medidas inteiras; o comprimento é o lado maior.
 */
export function wallRect(a: Pt, b: Pt) {
  const x0 = Math.floor(Math.min(a.x, b.x));
  const y0 = Math.floor(Math.min(a.y, b.y));
  const x1 = Math.floor(Math.max(a.x, b.x)) + 1;
  const y1 = Math.floor(Math.max(a.y, b.y)) + 1;
  const shape = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { shape, length: Math.max(x1 - x0, y1 - y0), width: Math.min(x1 - x0, y1 - y0) };
}

function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Base contra polígono convexo: centro dentro, ou algum lado a MENOS de `r` do centro (a base cruza a borda). */
export function baseInShape(base: Pt, shape: Pt[], r = BASE_RADIUS) {
  let sign = 0;
  let inside = true;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    if (distToSegment(base, a, b) < r - OVERLAP_TOLERANCE) return true;
    const cross = (b.x - a.x) * (base.y - a.y) - (b.y - a.y) * (base.x - a.x);
    if (cross !== 0) {
      if (sign === 0) sign = Math.sign(cross);
      else if (Math.sign(cross) !== sign) inside = false;
    }
  }
  return inside;
}

/** Centro da base do token (casa x, y): o meio da casa. */
const baseOf = (t: { x: number; y: number }): Pt => ({ x: t.x + 0.5, y: t.y + 0.5 });

const isHit = (template: Template, base: Pt) =>
  Array.isArray(template) ? baseInShape(base, template) : baseInCircle(base, template.center, template.diameter);

/** Distância do centro da base até a borda do gabarito (por fora). */
const distToEdge = (template: Template, base: Pt) =>
  Array.isArray(template)
    ? Math.min(...template.map((a, i) => distToSegment(base, a, template[(i + 1) % template.length]!)))
    : Math.hypot(base.x - template.center.x, base.y - template.center.y) - template.diameter / 2;

/** Tokens com alguma parte da base sob o gabarito. */
export function tokensHit<T extends { id: string; x: number; y: number }>(template: Template, tokens: T[]): string[] {
  return tokens.filter((t) => isHit(template, baseOf(t))).map((t) => t.id);
}

/**
 * Tokens só encostando: a base toca a borda do gabarito (com a mesma folga de 1e-6″) sem nenhuma parte dentro. Importa
 * para muro e cilindro: Muralha de Fogo e de Pedra não podem encostar em base (p. 236); Sais Espirituais precisam (p. 285).
 */
export function tokensTouching<T extends { id: string; x: number; y: number }>(template: Template, tokens: T[]): string[] {
  return tokens
    .filter((t) => {
      const base = baseOf(t);
      return !isHit(template, base) && distToEdge(template, base) <= BASE_RADIUS + OVERLAP_TOLERANCE;
    })
    .map((t) => t.id);
}
