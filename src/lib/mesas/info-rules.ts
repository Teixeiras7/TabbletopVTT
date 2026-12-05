// Regras da aba Infos. Sem "server-only" de propósito: o backend decide, e a
// tela usa as mesmas funções só para mostrar ou esconder botões.

export type InfoKind = "image" | "note";

export type InfoView = {
  id: string;
  kind: InfoKind;
  name: string;
  description: string | null;
  imageUrl: string | null;
  /** Null: o autor apagou a conta. Vale como do Mestre (nunca vira nota de jogador). */
  createdBy: string | null;
  hidden: boolean;
};

const byMaster = (info: { createdBy: string | null }, ownerId: string) => (info.createdBy ?? ownerId) === ownerId;

/** Imagem: só o Mestre. Nota: qualquer participante. */
export function canCreateInfo(kind: InfoKind, userId: string, ownerId: string) {
  return kind === "note" || userId === ownerId;
}

/** Info criada pelo Mestre (ou sem autor): só ele edita/exclui. Criada por jogador: qualquer participante. */
export function canEditInfo(info: { createdBy: string | null }, userId: string, ownerId: string) {
  return byMaster(info, ownerId) ? userId === ownerId : true;
}

/** Só o Mestre oculta/mostra, e só o que é dele (criou ou ficou sem autor). */
export function canHideInfo(info: { createdBy: string | null }, userId: string, ownerId: string) {
  return userId === ownerId && byMaster(info, ownerId);
}
