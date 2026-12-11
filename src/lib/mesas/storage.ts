import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_KINDS, imageProblem, megabytes, sniffImageType, storagePath, type ImageKind, type ImageType } from "./images";

// Envio e remoção de imagens no Storage, sempre como o próprio usuário: quem pode é decidido pelas policies de
// storage.objects (migration 0025), não por este código. Aqui só se confere o arquivo e se organiza o caminho.

type Image = { ok: true; bytes: Uint8Array; type: ImageType } | { ok: false; message: string };

/**
 * Confere o que chegou do navegador: tamanho em bytes, tipo REAL pelos primeiros bytes (o `type` do arquivo é só o
 * que o navegador disse) e maior lado do tipo, lido do cabeçalho. A tela já reduz antes de enviar; isto é a trava do servidor.
 */
export async function readImage(file: unknown, kind: ImageKind): Promise<Image> {
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Escolha uma imagem." };
  const max = IMAGE_KINDS[kind].maxBytes;
  if (file.size > max) return { ok: false, message: `Imagem muito grande (máximo ${megabytes(max)} depois de reduzida).` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = imageProblem(bytes, kind); // tipo real, cabeçalho legível e maior lado do tipo
  return problem ? { ok: false, message: problem } : { ok: true, bytes, type: sniffImageType(bytes)! };
}

/**
 * Envia (sobrescreve o caminho fixo) com o tipo detectado e devolve a URL pública com `?v=`: o CDN guarda o
 * caminho por 1 hora, então sem a versão quem já viu continuaria vendo a imagem antiga.
 */
export async function uploadImage(supabase: SupabaseClient, kind: ImageKind, path: string, image: { bytes: Uint8Array; type: ImageType }) {
  const bucket = supabase.storage.from(IMAGE_KINDS[kind].bucket);
  const { error } = await bucket.upload(path, image.bytes, { upsert: true, contentType: image.type });
  if (error) return null;
  return `${bucket.getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
}

const PAGE = 100;

/** Todos os arquivos sob `prefix` (desce nas subpastas), página a página. Lança se o Storage falhar. */
async function listFiles(supabase: SupabaseClient, bucket: string, prefix: string): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: PAGE, offset });
    if (error || !data) throw new Error(`Storage: não foi possível listar ${bucket}/${prefix}`);
    for (const item of data) {
      const path = `${prefix}/${item.name}`;
      if (item.id === null) files.push(...(await listFiles(supabase, bucket, path))); // pasta
      else files.push(path);
    }
    if (data.length < PAGE) break;
  }
  return files;
}

/**
 * Apaga tudo sob `prefix` no bucket (em lotes). Devolve false se algo falhou: quem chama NÃO deve apagar a linha
 * do banco nesse caso, senão os arquivos ficam órfãos (as policies dependem da linha para deixar listar e apagar).
 */
export async function removeFolder(supabase: SupabaseClient, kind: ImageKind, prefix: string): Promise<boolean> {
  const bucket = IMAGE_KINDS[kind].bucket;
  try {
    const files = await listFiles(supabase, bucket, prefix);
    for (let i = 0; i < files.length; i += PAGE) {
      const batch = files.slice(i, i + PAGE);
      const { data, error } = await supabase.storage.from(bucket).remove(batch);
      if (error || (data?.length ?? 0) < batch.length) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Apaga as imagens da mesa nos três buckets. Chamar ANTES de apagar a mesa: as policies conferem o Mestre nela. */
export async function removeTableImages(supabase: SupabaseClient, tableId: string): Promise<boolean> {
  const results = await Promise.all([
    removeFolder(supabase, "background", tableId),
    removeFolder(supabase, "info", tableId),
    removeFolder(supabase, "character", tableId),
  ]);
  return results.every(Boolean);
}

export { storagePath };
