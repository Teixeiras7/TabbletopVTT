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
type Book = { spells: Record<string, string>; abilities: Record<string, string>; equipment: Record<string, unknown> };
const BOOK = "manual/textos-livro.json";
const fromDb = async (): Promise<Book> => {
  const db = drizzle(client);
  const [spells, abilities, equipment] = await Promise.all([
    db.select({ slug: s.spells.slug, text: s.spells.text }).from(s.spells),
    db.select({ slug: s.abilities.slug, text: s.abilities.text }).from(s.abilities),
    db.select({ slug: s.equipment.slug, details: s.equipment.details }).from(s.equipment),
  ]);
  return {
    spells: Object.fromEntries(spells.map((r) => [r.slug, r.text])),
    abilities: Object.fromEntries(abilities.map((r) => [r.slug, r.text])),
    equipment: Object.fromEntries(equipment.filter((r) => r.details).map((r) => [r.slug, r.details])),
  };
};
const book: Book = existsSync(BOOK) ? JSON.parse(readFileSync(BOOK, "utf8")) : await fromDb();
const withText = (rows: { slug: string; text: string }[], texts: Record<string, string>) => rows.map((r) => ({ ...r, text: texts[r.slug] ?? r.text }));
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
