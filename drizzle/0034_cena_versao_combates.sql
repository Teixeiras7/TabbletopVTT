CREATE TABLE "combates" (
	"cena_id" uuid PRIMARY KEY NOT NULL,
	"estado" jsonb NOT NULL,
	CONSTRAINT "combates_estado_tamanho" CHECK (octet_length("combates"."estado"::text) <= 65536)
);
--> statement-breakpoint
ALTER TABLE "combates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cenas" ADD COLUMN "versao" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "combates" ADD CONSTRAINT "combates_cena_id_cenas_id_fk" FOREIGN KEY ("cena_id") REFERENCES "public"."cenas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Combates em andamento passam de cenas.combate para combates (a coluna antiga sai na 0035, depois do teste manual).
INSERT INTO "combates" ("cena_id", "estado") SELECT "id", "combate" FROM "cenas" WHERE "combate" IS NOT NULL;--> statement-breakpoint
-- Aviso do mapa: cenas.versao sobe a cada mudança, no mesmo comando que a grava (o Realtime de cenas só leva o
-- número; o cliente busca o resto filtrado no servidor). Por comando, não por linha: mover 10 tokens = 1 aviso.
CREATE OR REPLACE FUNCTION public.tocar_cena() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.cenas SET versao = versao + 1 WHERE id IN (SELECT DISTINCT cena_id FROM linhas_antigas);
  ELSE
    UPDATE public.cenas SET versao = versao + 1 WHERE id IN (SELECT DISTINCT cena_id FROM linhas_novas);
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.tocar_cena() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "tokens_tocar_cena_ins" AFTER INSERT ON "tokens" REFERENCING NEW TABLE AS linhas_novas FOR EACH STATEMENT EXECUTE FUNCTION public.tocar_cena();--> statement-breakpoint
CREATE TRIGGER "tokens_tocar_cena_upd" AFTER UPDATE ON "tokens" REFERENCING NEW TABLE AS linhas_novas FOR EACH STATEMENT EXECUTE FUNCTION public.tocar_cena();--> statement-breakpoint
CREATE TRIGGER "tokens_tocar_cena_del" AFTER DELETE ON "tokens" REFERENCING OLD TABLE AS linhas_antigas FOR EACH STATEMENT EXECUTE FUNCTION public.tocar_cena();--> statement-breakpoint
CREATE TRIGGER "combates_tocar_cena_ins" AFTER INSERT ON "combates" REFERENCING NEW TABLE AS linhas_novas FOR EACH STATEMENT EXECUTE FUNCTION public.tocar_cena();--> statement-breakpoint
CREATE TRIGGER "combates_tocar_cena_upd" AFTER UPDATE ON "combates" REFERENCING NEW TABLE AS linhas_novas FOR EACH STATEMENT EXECUTE FUNCTION public.tocar_cena();--> statement-breakpoint
CREATE TRIGGER "combates_tocar_cena_del" AFTER DELETE ON "combates" REFERENCING OLD TABLE AS linhas_antigas FOR EACH STATEMENT EXECUTE FUNCTION public.tocar_cena();--> statement-breakpoint
-- Grid ou fundo mudados pelo Mestre: a própria linha sobe a versão (sem um UPDATE a mais).
CREATE OR REPLACE FUNCTION public.cena_versao() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.versao := OLD.versao + 1;
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.cena_versao() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "cena_versao" BEFORE UPDATE ON "cenas" FOR EACH ROW
WHEN (OLD.tamanho_grid IS DISTINCT FROM NEW.tamanho_grid OR OLD.fundo_url IS DISTINCT FROM NEW.fundo_url
  OR OLD.fundo_largura IS DISTINCT FROM NEW.fundo_largura OR OLD.fundo_altura IS DISTINCT FROM NEW.fundo_altura)
EXECUTE FUNCTION public.cena_versao();
