-- Contração da fatia 1a (o código já lê o combate de `combates` e o mapa pelo sceneView desde a 0034):
-- a coluna antiga do combate sai, e tokens deixa de ser lido direto (REST/Realtime): só o servidor lê, pelo
-- sceneView, que confere quem é da mesa. Assim o mapa pode esconder tokens. A cena continua no Realtime (é o aviso).
-- Tokens fica com RLS ligado, sem policy e sem GRANT, como combates.
ALTER TABLE "cenas" DROP COLUMN "combate";--> statement-breakpoint
DROP POLICY "tokens_ler_membro" ON "tokens" CASCADE;--> statement-breakpoint
ALTER PUBLICATION supabase_realtime DROP TABLE "tokens";--> statement-breakpoint
-- REPLICA IDENTITY FULL só servia ao Realtime (DELETE com a linha inteira); volta ao padrão (chave primária).
ALTER TABLE "tokens" REPLICA IDENTITY DEFAULT;--> statement-breakpoint
REVOKE SELECT ON "tokens" FROM authenticated;
