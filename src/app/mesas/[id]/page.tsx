import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getProfile } from "@/lib/db/profiles";
import { listChatForMember } from "@/lib/mesas/chat";
import { listCharacters } from "@/lib/mesas/characters";
import { listInfosForMember } from "@/lib/mesas/infos";
import { getSceneForMember, getTableForMember } from "@/lib/mesas/queries";
import { sceneView } from "@/lib/mesas/tokens";
import { mesaIdSchema } from "@/lib/mesas/schemas";
import { siteUrl } from "@/lib/site-url";
import { TableCanvas } from "./table-canvas-loader";
import { MesaSidebar } from "./mesa-sidebar";

export default async function MesaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!mesaIdSchema.safeParse(id).success) notFound();

  const lobby = await getTableForMember(id, user.id);
  if (!lobby) notFound();
  const { table, role, members } = lobby;

  const origin = siteUrl();
  const [scene, profile, chatMessages, infoList, characterList] = await Promise.all([
    // Cena e, logo em seguida, o mapa dela (a mesma leitura que o mapa refaz a cada aviso; confere que é membro).
    getSceneForMember(id, user.id).then(async (s) => (s ? { ...s, view: await sceneView(s.scene.id, user.id) } : null)),
    getProfile(user.id),
    listChatForMember(id, user.id),
    listInfosForMember(id, user.id),
    listCharacters(id, user.id),
  ]);

  const displayName = profile?.displayName ?? user.email ?? "Jogador";
  const inviteLink = `${origin}/mesas?codigo=${table.inviteCode}`;

  return (
    <div className="flex h-dvh">
      <div className="relative min-w-0 flex-1">
        {scene ? (
          <TableCanvas
            sceneId={scene.scene.id}
            gridSize={scene.scene.gridSize}
            backgroundUrl={scene.scene.backgroundUrl}
            currentUserId={user.id}
            isMaster={role === "master"}
            combat={scene.view?.combat ?? null}
            initialTokens={scene.view?.tokens ?? []}
            initialVersion={scene.view?.version ?? 0}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Mapa indisponível para esta mesa.
          </div>
        )}
      </div>

      {scene && (
        <MesaSidebar
          table={table}
          role={role}
          members={members}
          currentUserId={user.id}
          displayName={displayName}
          inviteLink={inviteLink}
          scene={{
            id: scene.scene.id,
            gridSize: scene.scene.gridSize,
            backgroundUrl: scene.scene.backgroundUrl,
          }}
          initialMessages={chatMessages ?? []}
          initialInfos={infoList ?? []}
          initialCharacters={characterList ?? []}
        />
      )}
    </div>
  );
}
