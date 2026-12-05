"use client";

import { useEffect, useRef, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { TurnSpend } from "@/lib/engine/character";
import type { CharacterDetails } from "@/lib/engine/character";
import type { CharacterView } from "@/lib/mesas/characters";
import { updateCharacterStateAction } from "./character-actions";
import { AbilitiesTab } from "./sheet-abilities";
import { AdvanceBadge } from "./sheet-advance";
import { CombatTab } from "./sheet-combat";
import { EquipmentTab } from "./sheet-equipment";
import { SpellsTab } from "./sheet-spells";
import { FichaTab } from "./sheet-ficha";
import { NotesTab } from "./sheet-notes";
import { PersonalTab } from "./sheet-personal";
import { SkillsTab } from "./sheet-skills";

export const SHEET_TABS = [
  ["ficha", "Ficha"],
  ["combate", "Combate"],
  ["pericias", "Perícias"],
  ["habilidades", "Habilidades e benefícios"],
  ["equipamentos", "Equipamentos"],
  ["magias", "Magias"],
  ["notas", "Notas"],
  ["pessoal", "Pessoal"],
] as const;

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
  const [marks, setMarks] = useState(view.marks);
  const [actionsUsed, setActionsUsed] = useState(view.actionsUsed);
  const [imageUrl, setImageUrl] = useState(view.imageUrl);
  const [details, setDetails] = useState<CharacterDetails | undefined>(sheet?.details);
  const [saveError, setSaveError] = useState(false);
  // Fila: cada gravação só sai depois da anterior responder, então cliques rápidos na espiral não disputam entre si
  // (o servidor recusaria a segunda com "Mudou ao mesmo tempo"). A última resposta traz o estado gravado.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  // Espera de 400 ms: cliques seguidos na espiral/ações viram uma gravação só (o último valor de cada campo).
  type Patch = { marks?: number[]; actionsUsed?: TurnSpend[] };
  const draft = useRef<Patch>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function persist(patch: Patch) {
    pending.current++;
    const send = () =>
      updateCharacterStateAction(view.id, patch).then((r) => {
        setSaveError(!r.ok);
        if (--pending.current > 0) return; // mais cliques na fila: o estado local já está à frente
        if (r.ok && r.state) {
          if (r.state.marks) setMarks(r.state.marks);
          if (r.state.actionsUsed) setActionsUsed(r.state.actionsUsed);
        }
        if (r.ok) onChanged();
      });
    queue.current = queue.current.then(send, send);
  }
  function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = draft.current;
    draft.current = {};
    if (patch.marks || patch.actionsUsed) persist(patch);
  }
  // A versão mais recente de flush (com o onChanged atual), para o timer e para a saída da página.
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  function schedule(patch: Patch) {
    draft.current = { ...draft.current, ...patch };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => flushRef.current(), 400);
  }
  // O que está esperando é gravado na hora ao fechar/remontar a ficha, trocar de aba ou sair da página.
  useEffect(() => {
    const flushNow = () => flushRef.current();
    const onHidden = () => document.visibilityState === "hidden" && flushNow();
    window.addEventListener("pagehide", flushNow);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flushNow);
      document.removeEventListener("visibilitychange", onHidden);
      flushNow();
    };
  }, []);

  if (!sheet || !details) {
    return (
      <p className="text-sm text-muted-foreground">
        Não foi possível montar a ficha de {view.name}: as escolhas guardadas não batem mais com o catálogo do livro.
      </p>
    );
  }
  const changeMarks = (next: number[]) => {
    setMarks(next);
    schedule({ marks: next });
  };
  const changeActions = (next: TurnSpend[]) => {
    setActionsUsed(next);
    schedule({ actionsUsed: next });
  };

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
        <CombatTab characterId={view.id} sheet={sheet} actions={view.actions} marks={marks} onMarks={changeMarks} actionsUsed={actionsUsed} onActionsUsed={changeActions} />
      </TabsContent>
      <TabsContent value="equipamentos">
        <EquipmentTab characterId={view.id} money={view.money} equipment={view.equipment} onChanged={onChanged} />
      </TabsContent>
      <TabsContent value="pericias">
        <SkillsTab sheet={sheet} characterId={view.id} />
      </TabsContent>
      <TabsContent value="habilidades">
        <AbilitiesTab sheet={sheet} />
      </TabsContent>
      <TabsContent value="magias">
        <SpellsTab sheet={sheet} characterId={view.id} magic={view.magic} onChanged={onChanged} />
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
