// Ficha de exemplo dos testes de banco: escolhas válidas pelo catálogo (o motor confere).
import { catalogFromFiles } from "@/lib/catalog/data";
import { chooseGroups, indexCatalog, languageSlots, type CareerPick, type CharacterChoices } from "@/lib/engine/character";

export const TAG = "TESTE-AUTO";
const idx = indexCatalog(catalogFromFiles);
export const pick = (career: string, over: Partial<CareerPick> = {}): CareerPick => {
  const c = idx.careers.get(career)!;
  return {
    career,
    skillChoices: chooseGroups(c).map((g) => g.options.slice(0, g.count).map((o) => o.skill)),
    languages: Array.from({ length: languageSlots(c) }, () => "Cygnarano"),
    variant: c.variants?.[0]?.slug,
    ...over,
  };
};
// Feiticeiro de fogo: conjura (tem Acender Fogo, ofensiva sem POD).
export const caster: CharacterChoices = {
  race: "humano",
  raceAttributeChoice: "AGI",
  archetype: "dotado",
  archetypeBenefit: "conjurador-rapido",
  careers: [pick("feiticeiro", { variant: "fogo" }), pick("soldado", { skillChoices: [["arma-de-mao", "pistola"]] })],
  attributePoints: { ARC: 1, INT: 1, FIS: 1 },
};
export const details = { name: TAG, age: "30", nationality: "Ordic", filiation: "", organization: "", crimes: "", height: "", weight: "", appearance: "" };
