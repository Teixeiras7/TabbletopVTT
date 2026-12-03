// Imagens enviadas ao Storage: tamanhos, caminhos e o tipo real do arquivo. Puro (sem rede): usado pelo navegador
// (reduzir antes de enviar) e pelo servidor (conferir o que chegou). Os caminhos e limites são os mesmos que as
// policies e os buckets exigem (migration 0025).

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/** Por tipo de imagem: bucket, maior lado depois de reduzir e tamanho máximo aceito (igual ao `file_size_limit`). */
export const IMAGE_KINDS = {
  character: { bucket: "character-images", maxSide: 512, maxBytes: 1024 * 1024 },
  info: { bucket: "info-images", maxSide: 1600, maxBytes: 2 * 1024 * 1024 },
  background: { bucket: "scene-backgrounds", maxSide: 2880, maxBytes: 3 * 1024 * 1024 },
} as const;
export type ImageKind = keyof typeof IMAGE_KINDS;

/** Arquivo original aceito na tela antes de reduzir (só para não travar o navegador com algo enorme). */
export const MAX_ORIGINAL_BYTES = 20 * 1024 * 1024;

export const storagePath = {
  character: (tableId: string, characterId: string) => `${tableId}/${characterId}/image`,
  characterFolder: (tableId: string, characterId: string) => `${tableId}/${characterId}`,
  info: (tableId: string, infoId: string) => `${tableId}/${infoId}`,
  background: (tableId: string) => `${tableId}/background`,
};

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** Tipo real pelos primeiros bytes (PNG, JPEG ou WebP); null para qualquer outra coisa, mesmo com `type` de imagem. */
export function sniffImageType(b: Uint8Array): ImageType | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WEBP"), 8)) return "image/webp";
  return null;
}

/** Tamanho que cabe em `max` no maior lado, mantendo a proporção; nunca aumenta. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const megabytes = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
