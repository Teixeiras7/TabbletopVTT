// Só no navegador: reduz a imagem antes de enviar (menos tráfego e Storage, e o servidor aceita no máximo
// IMAGE_KINDS[kind].maxBytes). WebP 0,85; se o navegador não gerar WebP (Safari antigo), cai para JPEG 0,85.
import { IMAGE_KINDS, MAX_ORIGINAL_BYTES, fitWithin, megabytes, type ImageKind } from "./images";

export type PreparedImage = { ok: true; file: File } | { ok: false; message: string };

function toBlob(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
}

export async function prepareImage(file: File, kind: ImageKind): Promise<PreparedImage> {
  if (file.size > MAX_ORIGINAL_BYTES) return { ok: false, message: `Imagem muito grande (máximo ${megabytes(MAX_ORIGINAL_BYTES)}).` };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, message: "Não foi possível ler a imagem. Envie PNG, JPEG ou WEBP." };
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, IMAGE_KINDS[kind].maxSide);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let blob = await toBlob(canvas, "image/webp");
  if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg");
  if (!blob) return { ok: false, message: "Não foi possível preparar a imagem." };
  if (blob.size > IMAGE_KINDS[kind].maxBytes) return { ok: false, message: `Imagem muito grande mesmo reduzida (máximo ${megabytes(IMAGE_KINDS[kind].maxBytes)}).` };
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  return { ok: true, file: new File([blob], `imagem.${ext}`, { type: blob.type }) };
}

/** Texto de ajuda das telas de envio. */
export const IMAGE_HINT: Record<ImageKind, string> = {
  character: `PNG, JPEG ou WEBP (até ${megabytes(MAX_ORIGINAL_BYTES)}); é reduzida para ${IMAGE_KINDS.character.maxSide} px.`,
  info: `PNG, JPEG ou WEBP (até ${megabytes(MAX_ORIGINAL_BYTES)}); é reduzida para ${IMAGE_KINDS.info.maxSide} px.`,
  background: `PNG, JPEG ou WEBP (até ${megabytes(MAX_ORIGINAL_BYTES)}); é reduzida para ${IMAGE_KINDS.background.maxSide} px.`,
};
