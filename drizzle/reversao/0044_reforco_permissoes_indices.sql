-- Reversão da 0044 (rodar à mão, como superusuário postgres, se a 0044 precisar ser desfeita). Volta índices, UNIQUE e a
-- policy de UPDATE do perfil ao que eram na 0043. As permissões (REVOKE/GRANT e privilégios padrão) NÃO voltam: a 0044
-- só as escreveu por extenso, sem mudar o que já valia no banco (anon nada; authenticated só SELECT nas 8 tabelas;
-- privilégios padrão do postgres sem anon nem authenticated). Depois de rodar, a 0044 continua no registro
-- drizzle.__drizzle_migrations: apagar a linha dela só se for reaplicá-la.
BEGIN;
DROP INDEX IF EXISTS "personagens_dono_idx";
DROP INDEX IF EXISTS "mesas_dono_idx";
DROP INDEX IF EXISTS "tokens_personagem_idx";
ALTER TABLE "cenas" DROP CONSTRAINT IF EXISTS "cenas_mesa_unique";
CREATE POLICY "perfis_editar_proprio" ON "perfis" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((select auth.uid()) = "perfis"."id");
COMMIT;
