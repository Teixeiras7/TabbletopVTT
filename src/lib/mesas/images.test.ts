import { describe, expect, it } from "vitest";
import { IMAGE_KINDS, fitWithin, sniffImageType, storagePath } from "./images";

const bytes = (...b: number[]) => new Uint8Array(b);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, ...ascii("JFIF"));
const WEBP = bytes(...ascii("RIFF"), 0x24, 0, 0, 0, ...ascii("WEBP"), ...ascii("VP8 "));

describe("tipo da imagem pelo conteúdo (não pelo tipo informado)", () => {
  it("reconhece PNG, JPEG e WebP pelos primeiros bytes", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(WEBP)).toBe("image/webp");
  });
  it("recusa GIF, SVG, texto, RIFF que não é WebP e arquivo vazio", () => {
    expect(sniffImageType(bytes(...ascii("GIF89a"), 0, 0, 0, 0, 0, 0))).toBeNull();
    expect(sniffImageType(bytes(...ascii('<svg xmlns="http://www.w3.org/2000/svg">')))).toBeNull();
    expect(sniffImageType(bytes(...ascii("isto não é imagem")))).toBeNull();
    expect(sniffImageType(bytes(...ascii("RIFF"), 0x24, 0, 0, 0, ...ascii("WAVE")))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe("tamanho final da imagem reduzida", () => {
  it("cabe no maior lado, mantendo a proporção", () => {
    expect(fitWithin(4000, 3000, 512)).toEqual({ width: 512, height: 384 });
    expect(fitWithin(1000, 4000, 512)).toEqual({ width: 128, height: 512 });
    expect(fitWithin(5000, 5000, 2880)).toEqual({ width: 2880, height: 2880 });
  });
  it("não aumenta imagem pequena", () => {
    expect(fitWithin(300, 200, 512)).toEqual({ width: 300, height: 200 });
  });
  it("limites por tipo: personagem 512 px, info 1600 px, fundo 2880 px", () => {
    expect([IMAGE_KINDS.character.maxSide, IMAGE_KINDS.info.maxSide, IMAGE_KINDS.background.maxSide]).toEqual([512, 1600, 2880]);
  });
});

describe("caminhos no Storage (os mesmos que as policies exigem)", () => {
  const mesa = "11111111-1111-1111-1111-111111111111";
  const outro = "22222222-2222-2222-2222-222222222222";
  it("personagem em <mesa>/<personagem>/image, info em <mesa>/<info>, fundo em <mesa>/background", () => {
    expect(storagePath.character(mesa, outro)).toBe(`${mesa}/${outro}/image`);
    expect(storagePath.characterFolder(mesa, outro)).toBe(`${mesa}/${outro}`);
    expect(storagePath.info(mesa, outro)).toBe(`${mesa}/${outro}`);
    expect(storagePath.background(mesa)).toBe(`${mesa}/background`);
  });
});
