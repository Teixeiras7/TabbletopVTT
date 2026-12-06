ALTER TABLE "tokens" ALTER COLUMN "personagem_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tokens" ADD COLUMN "instancia_id" uuid;--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_instancia_id_criaturas_instancias_id_fk" FOREIGN KEY ("instancia_id") REFERENCES "public"."criaturas_instancias"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tokens_instancia_idx" ON "tokens" USING btree ("instancia_id");--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_cena_instancia" UNIQUE("cena_id","instancia_id");--> statement-breakpoint
ALTER TABLE "tokens" ADD CONSTRAINT "tokens_personagem_ou_criatura" CHECK (num_nonnulls("tokens"."personagem_id", "tokens"."instancia_id") = 1);--> statement-breakpoint
-- Revelar ou ocultar uma criatura muda o que cada um vê no mapa: sobe a versão das cenas onde ela tem token (o aviso
-- do Realtime). Por linha, só quando `oculta` muda (dano marcado pelo Mestre não avisa ninguém). Roda como o dono,
-- como tocar_cena (0035): quem grava não precisa de UPDATE em cenas. Ninguém de fora executa a função.
CREATE OR REPLACE FUNCTION public.tocar_cena_criatura() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.cenas SET versao = versao + 1 WHERE id IN (SELECT cena_id FROM public.tokens WHERE instancia_id = NEW.id);
  RETURN NULL;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.tocar_cena_criatura() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "criaturas_revelar" AFTER UPDATE OF "oculta" ON "criaturas_instancias" FOR EACH ROW
WHEN (OLD.oculta IS DISTINCT FROM NEW.oculta) EXECUTE FUNCTION public.tocar_cena_criatura();
