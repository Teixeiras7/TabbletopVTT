// Carrega data/catalog/*.json nas tabelas do catálogo (apaga e recarrega tudo numa transação).
// Uso: npm run db:seed (Node 24 roda TypeScript direto). Usa DIRECT_URL, como as migrations.
// O formato dos JSON é validado por src/lib/catalog/catalog.test.ts — rode `npm test` antes.
// Textos do livro (fora do git: o repositório é público): o banco é a cópia oficial. Se existir
// manual/textos-livro.json (gerado por scripts/textos-livro.py a partir do PDF), ele atualiza os textos; se não existir
// (outro computador, só com o GitHub), o seed mantém os textos que já estão no banco em vez de voltar aos resumos.
import { existsSync, readFileSync } from "node:fs";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as s from "../src/lib/db/schema.ts";

config({ path: ".env.local", quiet: true });
if (!process.env.DIRECT_URL) throw new Error("DIRECT_URL não definida (.env.local).");

const client = postgres(process.env.DIRECT_URL, { prepare: false, max: 1 });
const read = (file: string) => JSON.parse(readFileSync(`data/catalog/${file}`, "utf8"));
type CreatureTexts = { abilities: Record<string, string>; families: Record<string, { loot?: string; knowledge?: string }> };
type Book = { spells: Record<string, string>; abilities: Record<string, string>; equipment: Record<string, unknown>; creatures?: CreatureTexts };
const BOOK = "manual/textos-livro.json";
const fromDb = async (): Promise<Book> => {
  const db = drizzle(client);
  const [spells, abilities, equipment, creatures] = await Promise.all([
    db.select({ slug: s.spells.slug, text: s.spells.text }).from(s.spells),
    db.select({ slug: s.abilities.slug, text: s.abilities.text }).from(s.abilities),
    db.select({ slug: s.equipment.slug, details: s.equipment.details }).from(s.equipment),
    db.select({ sheet: s.creatures.sheet }).from(s.creatures),
  ]);
  return {
    spells: Object.fromEntries(spells.map((r) => [r.slug, r.text])),
    abilities: Object.fromEntries(abilities.map((r) => [r.slug, r.text])),
    equipment: Object.fromEntries(equipment.filter((r) => r.details).map((r) => [r.slug, r.details])),
    creatures: {
      abilities: Object.fromEntries(creatures.flatMap((r) => r.sheet.abilities.map((a) => [a.slug, a.text]))),
      families: Object.fromEntries(creatures.map((r) => [r.sheet.family, { loot: r.sheet.loot, knowledge: r.sheet.knowledge }])),
    },
  };
};
const book: Book = existsSync(BOOK) ? JSON.parse(readFileSync(BOOK, "utf8")) : await fromDb();
const withText = (rows: { slug: string; text: string }[], texts: Record<string, string>) => rows.map((r) => ({ ...r, text: texts[r.slug] ?? r.text }));
// Bestiário: a ficha de cada criatura com Espólios e Conhecimento da família; textos do livro quando houver.
const bestiary = read("creatures.json") as { families: { slug: string; loot: string; knowledge: string }[]; creatures: { slug: string; name: string; family: string; sourcePage: number; pe: number; abilities: { slug: string; name: string; text: string }[] }[] };
const ct = book.creatures ?? { abilities: {}, families: {} };
const creatureRows = bestiary.creatures.map((c) => {
  const f = bestiary.families.find((x) => x.slug === c.family)!;
  const sheet = {
    ...c,
    abilities: withText(c.abilities, ct.abilities),
    loot: ct.families[c.family]?.loot ?? f.loot,
    knowledge: ct.families[c.family]?.knowledge ?? f.knowledge,
  };
  return { slug: c.slug, name: c.name, sourcePage: c.sourcePage, pe: c.pe, sheet };
});
const tables = [
  [s.races, read("races.json")],
  [s.archetypes, read("archetypes.json")],
  [s.careers, read("careers.json")],
  [s.skills, read("skills.json")],
  [s.abilities, withText(read("abilities.json"), book.abilities)],
  [s.spells, withText(read("spells.json"), book.spells)],
  [s.spellLists, read("spell-lists.json")],
  [s.connections, read("connections.json")],
  [s.actions, read("actions.json")],
  [s.progression, [{ id: "padrao", ...read("progression.json") }]],
  [s.equipment, read("equipment.json").map((e: { slug: string }) => ({ ...e, details: book.equipment[e.slug] ?? null }))],
  [s.creatures, creatureRows],
] as const;

try {
  await drizzle(client).transaction(async (tx) => {
    for (const [table, rows] of tables) {
      await tx.delete(table);
      await tx.insert(table).values(rows);
    }
  });
  if (!existsSync(BOOK)) console.warn(`${BOOK} não encontrado: textos do livro mantidos do próprio banco.`);
  console.log("catálogo carregado:", tables.map(([, rows]) => rows.length).join(" + "), "linhas (o `npm run dev` lê o novo em até 1 minuto).");
} finally {
  await client.end();
}
