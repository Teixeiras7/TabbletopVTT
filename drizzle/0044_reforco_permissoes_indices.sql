-- Reforço de segurança e índices (auditoria, A6 e B médio 7). Nada muda para quem usa o app:
-- 1. Índices das buscas por dono (mesas, personagens) e por personagem no mapa (tokens), e uma cena por mesa (UNIQUE;
--    createTable já cria só uma).
-- 2. Sai a policy perfis_editar_proprio: o apelido muda só pelo servidor (authenticated nunca teve GRANT de UPDATE).
-- 3. Permissões escritas por extenso: anon nada; authenticated só SELECT nas 8 tabelas com policy de leitura (o
--    Realtime e a policy do Storage dependem delas); tabela, sequência ou função criada depois pelo postgres não dá
--    nada a anon nem a authenticated. Hoje o banco já está assim: isto fixa o estado para um banco novo também.
-- Reversão: drizzle/reversao/0044_reforco_permissoes_indices.sql
CREATE INDEX "personagens_dono_idx" ON "personagens" USING btree ("dono_id");--> statement-breakpoint
CREATE INDEX "mesas_dono_idx" ON "mesas" USING btree ("dono_id");--> statement-breakpoint
CREATE INDEX "tokens_personagem_idx" ON "tokens" USING btree ("personagem_id");--> statement-breakpoint
ALTER TABLE "cenas" ADD CONSTRAINT "cenas_mesa_unique" UNIQUE("mesa_id");--> statement-breakpoint
DROP POLICY IF EXISTS "perfis_editar_proprio" ON "perfis";--> statement-breakpoint
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;--> statement-breakpoint
GRANT SELECT ON public.cenas, public.imagens_criaturas_reservas, public.infos, public.membros, public.mensagens, public.mesas, public.perfis, public.personagens TO authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
