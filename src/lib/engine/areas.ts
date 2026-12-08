// Gabaritos de área do livro (p. 207-208; modelos na p. 342; docs/regras-rajada-livro.md), em geometria pura. Hoje
// só a régua do mapa usa (destaque visual); a fatia 5 usa as mesmas funções para acertar os alvos de verdade.
// Unidades: casas (1 casa = 1″, p. 196). Toda base tem 1″ de diâmetro (plano-combate §2.1): o alvo conta se QUALQUER
// parte da base cruza o gabarito, e encostar na borda já conta.

export type Pt = { x: number; y: number };
export type Circle = { kind: "circle"; center: Pt; diameter: number };
/** Gabarito: polígono convexo (cone ou muro, pontas em ordem) ou círculo (explosão). */
export type Template = Pt[] | Circle;

export const BASE_RADIUS = 0.5;
/** Folga de arredondamento das contas com seno e cosseno (encostar na borda conta). */
const EPS = 1e-9;

/** Explosão / ADE: a base conta se a distância entre os centros é no máximo o raio do círculo + o da base. */
export const baseInCircle = (base: Pt, center: Pt, diameter: number, r = BASE_RADIUS) =>
  Math.hypot(base.x - center.x, base.y - center.y) <= diameter / 2 + r + EPS;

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

/** Modelo de muro (p. 342): 4″ × 0,75″, medido na imagem (a confirmar). Muralha de Fogo e de Pedra, Sais Espirituais. */
export const WALL = { length: 4, width: 0.75 } as const;

/** Muro centrado em `center`, girado pelo ângulo (o comprimento ao longo dele). */
export function wallShape(center: Pt, angle: number): Pt[] {
  const l = WALL.length / 2;
  const w = WALL.width / 2;
  return [at(center, angle, -l, -w), at(center, angle, l, -w), at(center, angle, l, w), at(center, angle, -l, w)];
}

function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Base contra polígono convexo: centro dentro, ou a borda da base a até `r` de algum lado. */
export function baseInShape(base: Pt, shape: Pt[], r = BASE_RADIUS) {
  let sign = 0;
  let inside = true;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    if (distToSegment(base, a, b) <= r + EPS) return true;
    const cross = (b.x - a.x) * (base.y - a.y) - (b.y - a.y) * (base.x - a.x);
    if (cross !== 0) {
      if (sign === 0) sign = Math.sign(cross);
      else if (Math.sign(cross) !== sign) inside = false;
    }
  }
  return inside;
}

/** Tokens (casa x, y; o centro da base é o meio da casa) com alguma parte da base sob o gabarito. */
export function tokensHit<T extends { id: string; x: number; y: number }>(template: Template, tokens: T[]): string[] {
  return tokens
    .filter((t) => {
      const base = { x: t.x + 0.5, y: t.y + 0.5 };
      return Array.isArray(template) ? baseInShape(base, template) : baseInCircle(base, template.center, template.diameter);
    })
    .map((t) => t.id);
}
