-- Reversão da 0045 (equipamento): apaga as duas colunas e o teto. Perde o equipamento gravado dos personagens.
-- Rodar à mão; não mexe em drizzle.__drizzle_migrations nem no journal (apagar a linha da 0045 lá, se for reaplicar).
ALTER TABLE "personagens" DROP CONSTRAINT IF EXISTS "personagens_equipamento_bytes";
ALTER TABLE "personagens" DROP COLUMN IF EXISTS "equipamento";
ALTER TABLE "equipamentos" DROP COLUMN IF EXISTS "numeros";
