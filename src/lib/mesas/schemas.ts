import { z } from "zod";
import { INVITE_CODE_LENGTH, normalizeInviteCode } from "./invite-code";
import { GRID_SIZES } from "./map";

export const createMesaSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "O nome precisa ter pelo menos 3 caracteres.")
    .max(60, "Nome muito longo (máximo 60 caracteres)."),
  description: z
    .string()
    .trim()
    .max(300, "Descrição muito longa (máximo 300 caracteres).")
    .transform((value) => (value === "" ? null : value)),
});

export const updateMesaSchema = createMesaSchema;

export const joinMesaSchema = z.object({
  code: z
    .string()
    .transform(normalizeInviteCode)
    .pipe(
      z
        .string()
        .length(INVITE_CODE_LENGTH, `O código tem ${INVITE_CODE_LENGTH} caracteres.`),
    ),
});

export const mesaIdSchema = z.uuid();

export const chatMessageSchema = z
  .string()
  .trim()
  .min(1, "Escreva uma mensagem.")
  .max(1000, "Mensagem muito longa (máximo 1000 caracteres).");

export const gridSizeSchema = z.coerce
  .number()
  .int()
  .refine((size) => (GRID_SIZES as readonly number[]).includes(size), "Tamanho de quadrado inválido.");

export const infoNameSchema = z
  .string()
  .trim()
  .min(1, "Dê um nome.")
  .max(60, "Nome muito longo (máximo 60 caracteres).");

export const infoDescriptionSchema = z
  .string()
  .trim()
  .min(1, "Escreva a descrição.")
  .max(5000, "Descrição muito longa (máximo 5000 caracteres).");

// Imagens: limites, tipo pelo conteúdo e caminhos em ./images.ts (puro) e ./storage.ts (servidor).
