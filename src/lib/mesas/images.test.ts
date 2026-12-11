import { describe, expect, it } from "vitest";
import { IMAGE_KINDS, fitWithin, imageProblem, imageSize, sniffImageType, storagePath } from "./images";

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

describe("largura e altura lidas do arquivo (tamanho do tabuleiro, no servidor)", () => {
  const hex = (s: string) => Uint8Array.from(s.split(" ").map((x) => parseInt(x, 16)));
  const pad = (b: Uint8Array) => Uint8Array.from([...b, ...new Array(32).fill(0)]);
  // Começo de arquivos gerados pelo canvas do Chrome (o mesmo que reduz as imagens antes do envio), 321 × 123.
  const chromePng = "89 50 4e 47 0d 0a 1a 0a 00 00 00 0d 49 48 44 52 00 00 01 41 00 00 00 7b 08 06 00 00 00 ea 98 32 4e";
  const chromeWebp = "52 49 46 46 7a 02 00 00 57 45 42 50 56 50 38 58 0a 00 00 00 20 00 00 00 40 01 00 7a 00 00 49 43 43 50 c8 01 00 00 00 00";
  const chromeJpeg = "ff d8 ff e0 00 10 4a 46 49 46 00 01 01 00 00 01 00 01 00 00 ff c0 00 11 08 00 7b 01 41 03 01 22 00 02 11 01 03 11 01";
  // WebP simples (outros navegadores), montados pela especificação.
  const vp8 = "52 49 46 46 00 00 00 00 57 45 42 50 56 50 38 20 00 00 00 00 00 00 00 9d 01 2a 41 01 7b 00";
  const vp8l = "52 49 46 46 00 00 00 00 57 45 42 50 56 50 38 4c 00 00 00 00 2f 40 81 1e 00 00 00 00 00 00";

  it("PNG, JPEG e WebP (VP8X, VP8, VP8L)", () => {
    for (const file of [chromePng, chromeWebp, chromeJpeg, vp8, vp8l]) expect(imageSize(pad(hex(file)))).toEqual({ width: 321, height: 123 });
  });

  it("cabeçalho que não é imagem ou está cortado: null", () => {
    expect(imageSize(new TextEncoder().encode("<svg width='10'></svg>"))).toBeNull();
    expect(imageSize(hex(chromePng).slice(0, 20))).toBeNull();
    expect(imageSize(hex("ff d8 ff e0 00 10"))).toBeNull();
  });
});

describe("imagem recebida pelo servidor (imageProblem): tipo, cabeçalho legível e maior lado do tipo", () => {
  // PNG só com o cabeçalho (assinatura + IHDR com largura e altura): é o que o servidor lê, sem decodificar.
  const png = (w: number, h: number) => {
    const b = new Uint8Array(33);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii("IHDR")]);
    new DataView(b.buffer).setUint32(16, w);
    new DataView(b.buffer).setUint32(20, h);
    return b;
  };

  it("aceita até o maior lado de cada tipo (o navegador reduz para caber)", () => {
    expect(imageProblem(png(512, 300), "character")).toBeNull();
    expect(imageProblem(png(1600, 1600), "info")).toBeNull();
    expect(imageProblem(png(2880, 1000), "background")).toBeNull();
  });

  it("recusa o que passa do maior lado: um PNG pequeno em bytes pode ter 30000 × 30000 px e travar quem abrir", () => {
    expect(imageProblem(png(513, 10), "character")).toMatch(/512 px/);
    expect(imageProblem(png(10, 30000), "info")).toMatch(/1600 px/);
    expect(imageProblem(png(2881, 2881), "background")).toMatch(/2880 px/);
  });

  it("recusa o que não é PNG/JPEG/WebP e o cabeçalho que não dá para ler", () => {
    expect(imageProblem(new TextEncoder().encode("<svg></svg>"), "character")).toMatch(/PNG, JPEG ou WEBP/);
    expect(imageProblem(png(100, 100).slice(0, 20), "character")).toMatch(/tamanho/);
  });
});
