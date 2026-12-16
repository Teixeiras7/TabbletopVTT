"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { TurnSpend } from "@/lib/engine/character";
import type { CharacterDetails } from "@/lib/engine/character";
import type { CharacterView } from "@/lib/mesas/characters";
import { updateCharacterStateAction } from "./character-actions";
import { createSheetSync } from "./sheet-sync";
import { AbilitiesTab } from "./sheet-abilities";
import { AdvanceBadge } from "./sheet-advance";
import { seenOf } from "@/lib/mesas/seen-state";
import { CombatTab } from "./sheet-combat";
import { EquipmentTab } from "./sheet-equipment";
import { SpellsTab } from "./sheet-spells";
import { FichaTab } from "./sheet-ficha";
import { NotesTab } from "./sheet-notes";
import { PersonalTab } from "./sheet-personal";
import { SkillsTab } from "./sheet-skills";

const SHEET_TABS = [
  ["ficha", "Ficha"],
  ["combate", "Combate"],
  ["pericias", "Perícias"],
  ["habilidades", "Habilidades e benefícios"],
  ["equipamentos", "Equipamentos"],
  ["magias", "Magias"],
  ["notas", "Notas"],
  ["pessoal", "Pessoal"],
] as const;

/** Espiral e ações: espera de 400 ms, fila e proteção do valor clicado, fora do componente (ver sheet-sync.ts). */
const sync = createSheetSync((id, patch) =>
  updateCharacterStateAction(id, patch).then((r) => (r.ok ? { ok: true, state: r.state, savedAt: r.savedAt } : { ok: false })),
);
// Sair da página ou trocar de aba: grava na hora o que está esperando.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => sync.flushAll());
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && sync.flushAll());
}

/**
 * Ficha completa, em abas. Só o dono do personagem e o Mestre chegam aqui (o backend não entrega a ficha a
 * mais ninguém) e os dois podem editar. Cada mudança é salva na hora e `onChanged` avisa os outros.
 */
export function CharacterSheetView({
  view,
  tab,
  onTabChange,
  onChanged,
  onDeleted,
}: {
  view: CharacterView;
  tab: string;
  onTabChange: (tab: string) => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const sheet = view.sheet;
  // Aba Magias só para quem conjura (Dotado/ARC, ou com magias de carreira).
  const casts = !!sheet && (sheet.spellLimit !== null || sheet.spells.length > 0);
  // Espiral e ações: o que a tela mostra vem do sync (valor clicado enquanto pendente; depois, o do servidor).
  useSyncExternalStore(
    (fn) => sync.subscribe(view.id, fn),
    () => sync.version(view.id),
    () => 0,
  );
  const marks = sync.value(view.id, "marks", view);
  const actionsUsed = sync.value(view.id, "actionsUsed", view);
  useEffect(() => sync.receive(view.id, view), [view]);
  const [imageUrl, setImageUrl] = useState(view.imageUrl);
  const [details, setDetails] = useState<CharacterDetails | undefined>(sheet?.details);
  const [saveError, setSaveError] = useState(false);
  const hooks = {
    onResult: (ok: boolean, idle: boolean) => {
      setSaveError(!ok);
      if (!ok || idle) onChanged(); // avisa os outros quando terminou; se falhou, busca a ficha de novo
    },
  };

  if (!sheet || !details) {
    return (
      <p className="text-sm text-muted-foreground">
        Não foi possível montar a ficha de {view.name}: as escolhas guardadas não batem mais com o catálogo do livro.
      </p>
    );
  }
  const changeMarks = (next: number[]) => sync.set(view.id, "marks", next, hooks);
  const changeActions = (next: TurnSpend[]) => sync.set(view.id, "actionsUsed", next, hooks);
  // Equipar, sacar e recarregar: o servidor decide; a tela só mostra custo e motivo (mesmas regras, equip-view).
  const equipCtx = { ...view.combat, isMaster: view.isMaster, actionsUsed, actions: view.actions };
  const equipSeen = seenOf({ magic: null, actionsUsed, equipped: view.equipped });

  return (
    <Tabs value={tab} onValueChange={onTabChange} className="@container">
      <TabsList aria-label="Seções da ficha" className="sticky top-0 z-10 bg-card">
        {SHEET_TABS.filter(([id]) => id !== "magias" || casts).map(([id, label]) => (
          <TabsTrigger key={id} value={id}>
            {label}
          </TabsTrigger>
        ))}
        <AdvanceBadge characterId={view.id} next={view.advance} onChanged={onChanged} />
      </TabsList>
      {saveError && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível salvar a última mudança.
        </p>
      )}
      <TabsContent value="ficha">
        <FichaTab view={view} name={details.name} sheet={sheet} imageUrl={imageUrl} />
      </TabsContent>
      <TabsContent value="combate">
        <CombatTab
          characterId={view.id}
          sheet={sheet}
          actions={view.actions}
          marks={marks}
          onMarks={changeMarks}
          actionsUsed={actionsUsed}
          onActionsUsed={changeActions}
          gear={view}
          ctx={equipCtx}
          seen={equipSeen}
          onChanged={onChanged}
        />
      </TabsContent>
      <TabsContent value="equipamentos">
        <EquipmentTab characterId={view.id} money={view.money} equipment={view.equipment} equipped={view.equipped} ctx={equipCtx} seen={equipSeen} onChanged={onChanged} />
      </TabsContent>
      <TabsContent value="pericias">
        <SkillsTab sheet={sheet} characterId={view.id} />
      </TabsContent>
      <TabsContent value="habilidades">
        <AbilitiesTab sheet={sheet} />
      </TabsContent>
      <TabsContent value="magias">
        <SpellsTab sheet={sheet} characterId={view.id} magic={view.magic} actionsUsed={actionsUsed} onChanged={onChanged} />
      </TabsContent>
      <TabsContent value="notas">
        <NotesTab characterId={view.id} notes={view.notes} onChanged={onChanged} />
      </TabsContent>
      <TabsContent value="pessoal">
        <PersonalTab characterId={view.id} details={details} onDetails={setDetails} imageUrl={imageUrl} onImageUrl={setImageUrl} onChanged={onChanged} onDeleted={onDeleted} />
      </TabsContent>
    </Tabs>
  );
}
