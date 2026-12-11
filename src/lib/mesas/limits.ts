// Tetos de quantidade por conta (Etapa 2E): uma conta hostil não enche o plano gratuito. Os mesmos números estão no
// banco (migration 0031: CHECK nas listas jsonb e triggers para as linhas), que é quem garante com dois cliques juntos.
export const LIMITS = {
  tablesPerUser: 10,
  charactersPerTable: 30,
  notesPerCharacter: 30,
  textItemsPerCharacter: 50,
  infosPerTable: 100,
  creaturesPerTable: 50,
  /** Reservas de imagem de criatura (0043): um arquivo por tipo com imagem (17 no Bestiário) + folga para trocas. */
  creatureImagesPerTable: 30,
} as const;

/** Mensagem do teto vinda do banco (erro TE001 das triggers da 0032), ou null se o erro é outro. */
export function limitMessage(error: unknown): string | null {
  for (let e = error as { code?: string; message?: string; cause?: unknown } | null; e; e = e.cause as typeof e) {
    if (e.code === "TE001") return e.message ?? null;
  }
  return null;
}
