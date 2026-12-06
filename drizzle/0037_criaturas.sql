CREATE TABLE "criaturas_instancias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mesa_id" uuid NOT NULL,
	"criatura_id" text NOT NULL,
	"numero" integer NOT NULL,
	"oculta" boolean DEFAULT true NOT NULL,
	"estado" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "criaturas_instancias_numero" UNIQUE("mesa_id","criatura_id","numero"),
	CONSTRAINT "criaturas_instancias_numero_positivo" CHECK ("criaturas_instancias"."numero" > 0),
	CONSTRAINT "criaturas_instancias_estado_tamanho" CHECK (octet_length("criaturas_instancias"."estado"::text) <= 4096)
);
--> statement-breakpoint
ALTER TABLE "criaturas_instancias" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "criaturas" (
	"id" text PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"pagina" integer NOT NULL,
	"pe" integer NOT NULL,
	"ficha" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "criaturas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "criaturas_instancias" ADD CONSTRAINT "criaturas_instancias_mesa_id_mesas_id_fk" FOREIGN KEY ("mesa_id") REFERENCES "public"."mesas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Só o servidor lê e grava (a conexão privilegiada): nada de acesso direto pela REST nem pelo Realtime. As duas
-- tabelas ficam fora da publicação supabase_realtime (não é FOR ALL TABLES).
REVOKE ALL ON "criaturas", "criaturas_instancias" FROM anon, authenticated;--> statement-breakpoint
-- Teto de criaturas por mesa (src/lib/mesas/limits.ts): mesmo esquema das outras linhas (trava a mesa e conta; num
-- INSERT de várias linhas, a trigger de cada linha já vê as anteriores do mesmo comando).
CREATE OR REPLACE FUNCTION public.teto_de_quantidade() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'mesas' THEN
    PERFORM 1 FROM public.perfis WHERE id = NEW.dono_id FOR NO KEY UPDATE;
    IF (SELECT count(*) FROM public.mesas WHERE dono_id = NEW.dono_id) >= 10 THEN
      RAISE EXCEPTION 'Limite de 10 mesas criadas por usuário.' USING ERRCODE = 'TE001';
    END IF;
  ELSE
    PERFORM 1 FROM public.mesas WHERE id = NEW.mesa_id FOR NO KEY UPDATE;
    IF TG_TABLE_NAME = 'personagens' AND (SELECT count(*) FROM public.personagens WHERE mesa_id = NEW.mesa_id) >= 30 THEN
      RAISE EXCEPTION 'Limite de 30 personagens por mesa.' USING ERRCODE = 'TE001';
    END IF;
    IF TG_TABLE_NAME = 'infos' AND (SELECT count(*) FROM public.infos WHERE mesa_id = NEW.mesa_id) >= 100 THEN
      RAISE EXCEPTION 'Limite de 100 infos por mesa.' USING ERRCODE = 'TE001';
    END IF;
    IF TG_TABLE_NAME = 'criaturas_instancias' AND (SELECT count(*) FROM public.criaturas_instancias WHERE mesa_id = NEW.mesa_id) >= 50 THEN
      RAISE EXCEPTION 'Limite de 50 criaturas por mesa.' USING ERRCODE = 'TE001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "teto_criaturas" BEFORE INSERT ON "criaturas_instancias" FOR EACH ROW EXECUTE FUNCTION public.teto_de_quantidade();
