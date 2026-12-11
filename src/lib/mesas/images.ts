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
  /** Imagem de um tipo de criatura na mesa: nome novo e aleatório a cada envio (a criatura pode estar oculta). */
  creature: (tableId: string, fileId: string) => `${tableId}/criaturas/${fileId}`,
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

/**
 * Largura e altura lidas do cabeçalho do próprio arquivo (PNG, JPEG ou WebP), sem decodificar a imagem. Usado no
 * servidor para o tamanho do tabuleiro: não depende do que o navegador disser. Null se o cabeçalho não for lido.
 */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (at: number) => (b[at]! << 8) | b[at + 1]!;
  const u16le = (at: number) => b[at]! | (b[at + 1]! << 8);
  const u24le = (at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
  const u32 = (at: number) => ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;
  const ok = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  const type = sniffImageType(b);
  if (type === "image/png" && b.length >= 24 && startsWith(b, ascii("IHDR"), 12)) return ok(u32(16), u32(20));
  if (type === "image/jpeg") {
    // Percorre os segmentos até o SOF (C0–CF, exceto C4 = tabela Huffman, C8 = reservado, CC = aritmética).
    for (let at = 2; at + 9 < b.length; ) {
      if (b[at] !== 0xff) return null;
      const marker = b[at + 1]!;
      if (marker === 0xff) {
        at++;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return ok(u16(at + 7), u16(at + 5));
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2;
        continue;
      }
      at += 2 + u16(at + 2);
    }
    return null;
  }
  if (type === "image/webp" && b.length >= 30) {
    if (startsWith(b, ascii("VP8 "), 12)) return ok(u16le(26) & 0x3fff, u16le(28) & 0x3fff);
    if (startsWith(b, ascii("VP8L"), 12) && b[20] === 0x2f) {
      const [b0, b1, b2, b3] = [b[21]!, b[22]!, b[23]!, b[24]!];
      return ok(1 + (((b1 & 0x3f) << 8) | b0), 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)));
    }
    if (startsWith(b, ascii("VP8X"), 12)) return ok(1 + u24le(24), 1 + u24le(27));
  }
  return null;
}

/** Tamanho que cabe em `max` no maior lado, mantendo a proporção; nunca aumenta. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const megabytes = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;

/**
 * O que há de errado com a imagem que chegou ao servidor (null se nada): tipo real, cabeçalho legível e maior lado do
 * tipo. O navegador já reduz antes de enviar; isto é a trava para quem chama a ação direto (um PNG de poucos KB pode
 * dizer 30000 × 30000 px e travar o navegador de quem abrir a ficha ou o mapa).
 */
export function imageProblem(b: Uint8Array, kind: ImageKind): string | null {
  if (!sniffImageType(b)) return "Envie uma imagem PNG, JPEG ou WEBP.";
  const size = imageSize(b);
  if (!size) return "Não foi possível ler o tamanho da imagem.";
  const max = IMAGE_KINDS[kind].maxSide;
  return Math.max(size.width, size.height) > max ? `Imagem grande demais (máximo ${max} px no maior lado).` : null;
}
