"use client";

import type { CharacterSheet } from "@/lib/engine/character";
import { CARD_GRID, ExpandCard, Section, useOpenSet } from "./sheet-ficha";

type Item = { key: string; name: string; param: string | null; source: string; text: string; feat: boolean };

export function AbilitiesTab({ sheet }: { sheet: CharacterSheet }) {
  const benefits: Item[] = sheet.benefits.map((b) => ({ ...b, key: `b${b.slug}`, feat: b.isFeat }));
  const abilities: Item[] = sheet.abilities.map((a) => ({ ...a, key: `a${a.slug}${a.param ?? ""}`, feat: false }));

  return (
    <div className="space-y-7">
      <Section title="Benefícios de arquétipo" count={benefits.length}>
        <ItemList items={benefits} />
      </Section>
      <Section title="Habilidades" count={abilities.length}>
        <ItemList items={abilities} />
      </Section>

      <Section title="Mais">
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <Field label="Idiomas" value={knownLanguages(sheet)} />
          {sheet.connections.length > 0 && <Field label="Conexões" value={sheet.connections.join(", ")} />}
          <Field label="Dinheiro inicial" value={`${sheet.gold} CO`} />
          {sheet.startingGear.length > 0 && <Field label="Bens iniciais" value="Os escolhidos na criação estão na aba Equipamentos." />}
        </dl>
        {[...(sheet.race.features ? [`${sheet.race.name}: ${sheet.race.features}`] : []), ...sheet.notes].map((n) => (
          <p key={n} className="border-l-2 border-border pl-2.5 text-xs text-muted-foreground">
            {n}
          </p>
        ))}
      </Section>
    </div>
  );
}

/** Cartões em grade (2 colunas quando cabe): só nome e origem, todos do mesmo tamanho; clicar mostra o texto. */
function ItemList({ items }: { items: Item[] }) {
  const [open, toggle] = useOpenSet();
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Nenhum.</p>;
  return (
    <ul className={CARD_GRID}>
      {items.map((x) => (
        <li key={x.key}>
          <ExpandCard
            open={open.has(x.key)}
            onToggle={() => toggle(x.key)}
            aside={x.source}
            title={
              <>
                {x.name}
                {x.param && <span className="font-normal text-muted-foreground"> ({x.param})</span>}
                {x.feat && <span className="ml-2 text-xs font-normal text-primary">façanha</span>}
              </>
            }
          >
            {x.text.charAt(0).toUpperCase() + x.text.slice(1)}
          </ExpandCard>
        </li>
      ))}
    </ul>
  );
}

/**
 * Idiomas que o personagem fala: o nativo pela nacionalidade (regra da raça: "Llael = llaelês") e os da habilidade
 * Idioma (carreiras/XP). Se a raça dá idiomas à escolha que a ficha ainda não registra, avisa.
 */
function knownLanguages(sheet: CharacterSheet) {
  const nation = sheet.details.nationality.trim();
  const match = nation && sheet.languages.match(new RegExp(`(?:^|[.;:]\\s*)[^.;:=]*\\b${nation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b[^=;]*=\\s*([^;.]+)`, "i"));
  const native = match?.[1]?.trim();
  const learned = sheet.abilities.filter((a) => a.slug === "idioma" && a.param).map((a) => `${a.param} (${a.source})`);
  const known = [...(native ? [`${native.charAt(0).toUpperCase()}${native.slice(1)} (nativo)`] : []), ...learned];
  const extra = /\+\s*1 outro/i.test(sheet.languages) ? " · +1 idioma da raça à escolha" : "";
  return known.length ? `${known.join(", ")}${extra}` : sheet.languages;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}
