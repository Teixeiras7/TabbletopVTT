ALTER TABLE "personagens" DROP CONSTRAINT "personagens_dono_id_perfis_id_fk";
--> statement-breakpoint
ALTER TABLE "mensagens" DROP CONSTRAINT "mensagens_autor_id_perfis_id_fk";
--> statement-breakpoint
ALTER TABLE "membros" DROP CONSTRAINT "membros_usuario_id_perfis_id_fk";
--> statement-breakpoint
ALTER TABLE "mesas" DROP CONSTRAINT "mesas_dono_id_perfis_id_fk";
--> statement-breakpoint
ALTER TABLE "infos" DROP CONSTRAINT "infos_criado_por_perfis_id_fk";
--> statement-breakpoint
ALTER TABLE "mensagens" ALTER COLUMN "autor_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "infos" ALTER COLUMN "criado_por" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_dono_id_perfis_id_fk" FOREIGN KEY ("dono_id") REFERENCES "public"."perfis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_autor_id_perfis_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."perfis"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membros" ADD CONSTRAINT "membros_usuario_id_perfis_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."perfis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mesas" ADD CONSTRAINT "mesas_dono_id_perfis_id_fk" FOREIGN KEY ("dono_id") REFERENCES "public"."perfis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "infos" ADD CONSTRAINT "infos_criado_por_perfis_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."perfis"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_nome_tamanho" CHECK (char_length("personagens"."nome") <= 80);--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_xp_faixa" CHECK ("personagens"."xp" between 0 and 1000);--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_dinheiro_faixa" CHECK ("personagens"."dinheiro" between 0 and 1000000);--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_notas_quantidade" CHECK (jsonb_array_length("personagens"."notas") <= 30);--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_itens_texto_quantidade" CHECK (jsonb_array_length(jsonb_path_query_array("personagens"."inventario", '$[*] ? (exists(@.custom))')) <= 50);--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_notas_bytes" CHECK (octet_length("personagens"."notas"::text) <= 524288);--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_inventario_bytes" CHECK (octet_length("personagens"."inventario"::text) <= 393216);--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_detalhes_bytes" CHECK (octet_length("personagens"."detalhes"::text) <= 12288);--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_texto_tamanho" CHECK (char_length("mensagens"."texto") <= 2000);--> statement-breakpoint
ALTER TABLE "mesas" ADD CONSTRAINT "mesas_nome_tamanho" CHECK (char_length("mesas"."nome") <= 60);--> statement-breakpoint
ALTER TABLE "mesas" ADD CONSTRAINT "mesas_descricao_tamanho" CHECK (char_length("mesas"."descricao") <= 300);--> statement-breakpoint
ALTER TABLE "infos" ADD CONSTRAINT "infos_nome_tamanho" CHECK (char_length("infos"."nome") <= 60);--> statement-breakpoint
ALTER TABLE "infos" ADD CONSTRAINT "infos_descricao_tamanho" CHECK (char_length("infos"."descricao") <= 5000);--> statement-breakpoint
ALTER TABLE "perfis" ADD CONSTRAINT "perfis_nome_valido" CHECK (char_length("perfis"."nome") between 2 and 60 and "perfis"."nome" = btrim("perfis"."nome") and position('@' in "perfis"."nome") = 0);--> statement-breakpoint
ALTER TABLE "cenas" ADD CONSTRAINT "cenas_nome_tamanho" CHECK (char_length("cenas"."nome") <= 60);--> statement-breakpoint
ALTER TABLE "cenas" ADD CONSTRAINT "cenas_grid_valido" CHECK ("cenas"."tamanho_grid" in (16, 18, 20, 24, 30, 32, 36, 40, 45, 48, 60, 72, 80, 90, 96, 120, 144, 160));--> statement-breakpoint
ALTER TABLE "cenas" ADD CONSTRAINT "cenas_fundo_tamanho" CHECK (("cenas"."fundo_largura" is null and "cenas"."fundo_altura" is null) or ("cenas"."fundo_largura" > 0 and "cenas"."fundo_altura" > 0));--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_casa_faixa" CHECK ("tokens"."x" between 0 and 1000 and "tokens"."y" between 0 and 1000);--> statement-breakpoint
DROP POLICY "cenas_editar_mestre" ON "cenas" CASCADE;