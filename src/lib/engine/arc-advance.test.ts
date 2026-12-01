import { describe, expect, it } from "vitest";
import { catalogFromFiles } from "@/lib/catalog/data";
import { chooseGroups, evaluateCharacter, indexCatalog, languageSlots, nextAdvance, type CareerPick, type CharacterChoices } from "./character";

const idx = indexCatalog(catalogFromFiles);
const pick = (career: string, over: Partial<CareerPick> = {}): CareerPick => {
  const c = idx.careers.get(career)!;
  return {
    career,
    skillChoices: chooseGroups(c).map((g) => g.options.slice(0, g.count).map((o) => o.skill)),
    languages: Array.from({ length: languageSlots(c) }, () => "Cygnarano"),
    variant: c.variants?.[0]?.slug,
    ...over,
  };
};

describe("progressão +1 atributo de conjurador (Dotado)", () => {
  it("ARC aparece entre os atributos que podem subir", () => {
    const choices: CharacterChoices = {
      race: "humano",
      raceAttributeChoice: "INT",
      archetype: "dotado",
      archetypeBenefit: "conjurador-rapido",
      careers: [pick("arcanista"), pick("soldado", { skillChoices: [["arma-de-mao", "pistola"]] })],
      attributePoints: { INT: 1, PER: 1, AGI: 1 },
      advances: [
        { xp: 2, grant: "professional-points", skills: [{ skill: "nadar" }, { skill: "nadar" }] },
        { xp: 4, grant: "choose-one", kind: "military", skills: [{ skill: "arma-de-mao" }] },
      ],
    };
    const details = { name: "Teste", age: "", nationality: "Cygnar", filiation: "", organization: "", crimes: "", height: "", weight: "", appearance: "" };
    const ev = evaluateCharacter(idx, choices, details, { xp: 6 });
    expect(ev.errors).toEqual([]);
    const next = nextAdvance(idx, choices, details, { xp: 6 });
    expect(next?.row.grant).toBe("attribute");
    expect(next?.options.attributes.find((a) => a.attribute === "ARC")?.value).toBeLessThan(next!.options.attributes.find((a) => a.attribute === "ARC")!.max);
  });
});
