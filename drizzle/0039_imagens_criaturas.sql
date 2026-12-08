CREATE TABLE "imagens_criaturas" (
	"mesa_id" uuid NOT NULL,
	"criatura_id" text NOT NULL,
	"caminho" text NOT NULL,
	"imagem_url" text NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "imagens_criaturas_mesa_id_criatura_id_pk" PRIMARY KEY("mesa_id","criatura_id")
);
--> statement-breakpoint
ALTER TABLE "imagens_criaturas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "imagens_criaturas" ADD CONSTRAINT "imagens_criaturas_mesa_id_mesas_id_fk" FOREIGN KEY ("mesa_id") REFERENCES "public"."mesas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Só o servidor lê e grava (como criaturas_instancias): sem GRANT, sem policy, fora do Realtime.
REVOKE ALL ON "imagens_criaturas" FROM anon, authenticated;--> statement-breakpoint

-- Trocar a imagem de um tipo muda o mapa só de quem vê uma criatura revelada desse tipo: sobe a versão apenas das
-- cenas com token de instância REVELADA dele (trocar a de uma criatura só oculta não avisa os jogadores). Roda como o
-- dono, como tocar_cena_criatura (0038). Ninguém de fora executa a função.
CREATE OR REPLACE FUNCTION public.tocar_cena_imagem_criatura() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.cenas SET versao = versao + 1 WHERE id IN (
    SELECT t.cena_id FROM public.tokens t JOIN public.criaturas_instancias i ON i.id = t.instancia_id
    WHERE i.mesa_id = NEW.mesa_id AND i.criatura_id = NEW.criatura_id AND NOT i.oculta);
  RETURN NULL;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.tocar_cena_imagem_criatura() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "imagens_criaturas_tocar" AFTER INSERT OR UPDATE ON "imagens_criaturas" FOR EACH ROW EXECUTE FUNCTION public.tocar_cena_imagem_criatura();--> statement-breakpoint

-- Storage: o arquivo da imagem de criatura vai no bucket do personagem (mesmo tamanho e limpeza ao apagar a mesa),
-- com o nome exato <mesa>/criaturas/<uuid>, e só o Mestre da mesa escreve. Ler, listar e apagar já são do Mestre
-- pela pasta inteira da mesa (0025); o jogador só alcança a pasta do próprio personagem ("criaturas" não é um).
CREATE POLICY "creature_images_insert_master" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint
CREATE POLICY "creature_images_update_master" ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
) WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);
