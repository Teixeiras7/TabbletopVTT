import { z } from "zod";
import { ATTRIBUTES } from "@/lib/catalog/schemas";

// Formato do que o cliente envia ao criar/editar personagem. Limites de tamanho de propósito:
// o conteúdo de verdade (existe? é permitido?) é validado pelo engine contra o catálogo.
const slug = z.string().min(1).max(80);
const attribute = z.enum(ATTRIBUTES);

export const careerPickSchema = z.object({
  career: slug,
  variant: slug.optional(),
  skillChoices: z.array(z.array(slug).max(8)).max(6),
  languages: z.array(z.string().max(40)).max(4),
  /** Opção escolhida em cada escolha de bens da carreira (ex.: Pistoleiro: canhão de mão ou par de pistolas). */
  gear: z.array(z.number().int().min(0).max(10)).max(4).optional(),
});

const skillPick = z.object({ skill: slug, specialty: z.string().trim().max(60).optional() });

/** Uma progressão escolhida com XP (livro, p. 152). O motor confere se cabe nas regras. */
export const advanceSchema = z.object({
  xp: z.number().int().min(1).max(200),
  grant: z.enum(["professional-points", "choose-one", "attribute", "archetype-benefit", "archetype-benefit-or-career"]),
  /** choose-one: o que foi escolhido. */
  kind: z.enum(["military", "ability", "connection", "spell"]).optional(),
  /** +2 perícias profissionais (2 pontos, podem ir na mesma perícia) ou +1 perícia militar (1). */
  skills: z.array(skillPick).max(2).optional(),
  ability: slug.optional(),
  param: z.string().trim().max(60).optional(),
  connection: z.string().max(120).optional(),
  spell: slug.optional(),
  attribute: attribute.optional(),
  benefit: slug.optional(),
  career: slug.optional(),
  variant: slug.optional(),
});
export type AdvanceInput = z.infer<typeof advanceSchema>;

const itemText = {
  name: z.string().trim().min(1, "Dê um nome ao item.").max(80, "Nome muito longo (máximo 80)."),
  description: z.string().trim().max(2000, "Descrição muito longa (máximo 2000)."),
};
/** Valor de venda do item de texto (CO, meia coroa); vazio = sem valor. */
const itemPrice = z.number().min(0, "Valor inválido.").max(1_000_000).nullable().optional();
const qty = z.number().int().min(0, "Quantidade inválida.").max(9999, "Quantidade grande demais.");

/** Mudanças no inventário/dinheiro pela aba Equipamentos. `qty` 0 tira o item. */
export const inventoryOpSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add-catalog"), id: slug, qty: qty.min(1) }),
  z.object({ type: z.literal("add-custom"), ...itemText, qty: qty.min(1), price: itemPrice }),
  z.object({ type: z.literal("edit"), key: z.string().max(80), ...itemText, price: itemPrice }),
  z.object({ type: z.literal("qty"), key: z.string().max(80), qty }),
  z.object({ type: z.literal("money"), money: z.number().min(0, "Dinheiro não pode ser negativo.").max(1_000_000) }),
]);

export const choicesSchema = z.object({
  race: slug,
  raceAttributeChoice: attribute.optional(),
  archetype: slug,
  archetypeBenefit: slug,
  archetypeBenefitParam: slug.optional(),
  careers: z.array(careerPickSchema).max(2),
  extraAbility: slug.optional(),
  attributePoints: z.partialRecord(attribute, z.number().int().min(0).max(10)),
  /** Progressões já escolhidas com XP, na ordem da tabela. */
  advances: z.array(advanceSchema).max(40).optional(),
});

const text = (max: number) => z.string().max(max).default("");
export const detailsSchema = z.object({
  name: text(80),
  age: text(40),
  nationality: text(80),
  filiation: text(160),
  organization: text(160),
  height: text(40),
  weight: text(40),
  crimes: text(700),
  appearance: text(1500),
});

export const characterIdSchema = z.uuid();

// Estado de jogo (muda na sessão): dano marcado por ramo da espiral vital e ações já gastas no turno.
export const characterStateSchema = z.object({
  /** Foco (focalizador) / fadiga (tecelão) e rodadas de exaustão; só o servidor muda (conjurar, ampliar, nova rodada). */
  magic: z.object({ focus: z.number().int().min(0).max(30), fatigue: z.number().int().min(0).max(60), exhausted: z.number().int().min(0).max(5) }).optional(),
  marks: z.array(z.number().int().min(0).max(10)).length(6).optional(),
  // Ações do turno + ações extras de habilidade ("extra:recarregar"); o servidor confere com as ações da ficha.
  actionsUsed: z.array(z.union([z.enum(["quick", "attack", "full"]), z.templateLiteral(["extra:", z.string().regex(/^[a-z0-9-]{1,60}$/)])])).max(10).optional(),
});

export const noteSchema = z.object({
  title: z.string().trim().min(1, "Dê um título à nota.").max(80, "Título muito longo (máximo 80)."),
  content: z.string().trim().min(1, "Escreva a nota.").max(5000, "Nota muito longa (máximo 5000)."),
});

/**
 * Estado gravado + mudança feita pelo servidor (início do turno, conjurar, ampliar). Se um campo gravado não passar na
 * validação, os outros não se perdem: ficam os campos do estado como estavam (só a mudança é aplicada por cima), em vez
 * de gravar só a mudança e apagar a espiral, a magia ou as ações.
 */
export function mergeState(state: unknown, patch: Record<string, unknown>): Record<string, unknown> {
  const parsed = characterStateSchema.safeParse(state ?? {});
  if (parsed.success) return { ...parsed.data, ...patch };
  const raw = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
  const kept = Object.fromEntries(Object.keys(characterStateSchema.shape).filter((k) => k in raw).map((k) => [k, raw[k]]));
  return { ...kept, ...patch };
}
