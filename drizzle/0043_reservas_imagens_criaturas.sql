CREATE TABLE "imagens_criaturas_reservas" (
	"caminho" text PRIMARY KEY NOT NULL,
	"mesa_id" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "imagens_criaturas_reservas_caminho" CHECK ("imagens_criaturas_reservas"."caminho" ~ ('^' || "imagens_criaturas_reservas"."mesa_id"::text || '/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
);
--> statement-breakpoint
ALTER TABLE "imagens_criaturas_reservas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "imagens_criaturas_reservas" ADD CONSTRAINT "imagens_criaturas_reservas_mesa_id_mesas_id_fk" FOREIGN KEY ("mesa_id") REFERENCES "public"."mesas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "imagens_criaturas_reservas_mesa_idx" ON "imagens_criaturas_reservas" USING btree ("mesa_id");--> statement-breakpoint
CREATE POLICY "imagens_criaturas_reservas_ler_mestre" ON "imagens_criaturas_reservas" AS PERMISSIVE FOR SELECT TO "authenticated" USING (exists (select 1 from public.mesas g where g.id = "imagens_criaturas_reservas"."mesa_id" and g.dono_id = (select auth.uid())));--> statement-breakpoint
-- O Mestre só LÊ as reservas da própria mesa (a policy do Storage abaixo roda como ele e precisa enxergá-las); gravar,
-- só o servidor. Substitui o teto da 0042, que contava arquivos dentro da própria policy de storage.objects e dava
-- "infinite recursion detected in policy" em todo envio (desfeita à mão no banco; ver drizzle/reversao/).
REVOKE ALL ON "imagens_criaturas_reservas" FROM anon, authenticated;--> statement-breakpoint
GRANT SELECT ON "imagens_criaturas_reservas" TO authenticated;--> statement-breakpoint
-- Os arquivos que já estão em uso ganham reserva (continuam podendo ser reenviados e contam no teto).
INSERT INTO "imagens_criaturas_reservas" ("caminho", "mesa_id") SELECT "caminho", "mesa_id" FROM "imagens_criaturas" ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Storage: só o nome exato de uma reserva da mesa de que o usuário é o Mestre (como as imagens de info na 0032). O
-- formato do nome continua conferido; a consulta é na tabela de reservas, nunca em storage.objects (sem recursão).
ALTER POLICY "creature_images_insert_master" ON storage.objects WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1 FROM public.imagens_criaturas_reservas r JOIN public.mesas g ON g.id = r.mesa_id
    WHERE r.caminho = objects.name AND g.dono_id = (SELECT auth.uid())
  )
);--> statement-breakpoint
ALTER POLICY "creature_images_update_master" ON storage.objects WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1 FROM public.imagens_criaturas_reservas r JOIN public.mesas g ON g.id = r.mesa_id
    WHERE r.caminho = objects.name AND g.dono_id = (SELECT auth.uid())
  )
);
--> statement-breakpoint
-- Teto de reservas por mesa (LIMITS.creatureImagesPerTable), como os outros tetos (0032/0037): trava a linha da mesa
-- antes de contar, então pedidos juntos não passam dele. Mesma função, com um ramo a mais (CREATE OR REPLACE mantém o
-- REVOKE da 0032).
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
    IF TG_TABLE_NAME = 'imagens_criaturas_reservas' AND (SELECT count(*) FROM public.imagens_criaturas_reservas WHERE mesa_id = NEW.mesa_id) >= 30 THEN
      RAISE EXCEPTION 'Limite de 30 imagens de criatura nesta mesa.' USING ERRCODE = 'TE001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "teto_reservas_imagens_criaturas" BEFORE INSERT ON "imagens_criaturas_reservas" FOR EACH ROW EXECUTE FUNCTION public.teto_de_quantidade();
