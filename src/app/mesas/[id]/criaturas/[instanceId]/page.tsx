import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { creatureWindowSheet } from "@/lib/mesas/creatures";
import { mesaIdSchema } from "@/lib/mesas/schemas";
import { CreatureSheetContent } from "../../creatures-panel";

export const metadata = { title: "Ficha da criatura" };

// Ficha da criatura numa janela separada (aberta pela lista da aba Mestre ou pelo lápis do token), para ficar ao lado
// do mapa no combate. Só o Mestre da mesa; as mudanças feitas em outra janela chegam pelo canal das criaturas.
export default async function CreatureWindowPage({ params }: { params: Promise<{ id: string; instanceId: string }> }) {
  const user = await requireUser();
  const { id, instanceId } = await params;
  if (!mesaIdSchema.safeParse(id).success || !mesaIdSchema.safeParse(instanceId).success) notFound();
  const sheet = await creatureWindowSheet(id, instanceId, user.id);
  if (!sheet) notFound();

  return (
    <main className="min-h-dvh bg-card">
      <div className="mx-auto w-full max-w-3xl">
        <CreatureSheetContent id={instanceId} initial={sheet} page />
      </div>
    </main>
  );
}
