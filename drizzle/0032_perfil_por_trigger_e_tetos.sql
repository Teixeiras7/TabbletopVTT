-- Etapa 2E (relatorio-fase1, N14, N16, N22, item 8). Fora do schema.ts do drizzle: auth.users, triggers e Storage.

-- ---------- perfil = conta do Supabase Auth ----------
-- Apagar a conta apaga o perfil (e, pelas FKs da 0031, mesas, membros e personagens dele; mensagens e infos ficam sem autor).
ALTER TABLE "perfis" ADD CONSTRAINT "perfis_id_auth_users_fk" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;--> statement-breakpoint

-- O perfil nasce junto com a conta, com o apelido do cadastro (user_metadata.display_name). Apelido inválido (CHECK
-- perfis_nome_valido) ou repetido (índice perfis_apelido_unico, 0028) dá erro aqui, e o Supabase Auth desfaz a conta
-- inteira: nunca sobra conta sem perfil. SECURITY DEFINER com search_path vazio: só nomes qualificados.
CREATE OR REPLACE FUNCTION public.criar_perfil() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.perfis (id, nome) VALUES (NEW.id, btrim(coalesce(NEW.raw_user_meta_data->>'display_name', '')));
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.criar_perfil() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "criar_perfil" AFTER INSERT ON "auth"."users" FOR EACH ROW EXECUTE FUNCTION public.criar_perfil();--> statement-breakpoint

-- ---------- tetos de quantidade (src/lib/mesas/limits.ts) ----------
-- Trava a linha "pai" e só então conta: dois inserts juntos esperam um pelo outro, e o segundo já vê o primeiro
-- (cada comando da função lê o banco de novo). Erro TE001: o servidor mostra a mensagem como está.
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
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teto_de_quantidade() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "teto_mesas" BEFORE INSERT ON "mesas" FOR EACH ROW EXECUTE FUNCTION public.teto_de_quantidade();--> statement-breakpoint
CREATE TRIGGER "teto_personagens" BEFORE INSERT ON "personagens" FOR EACH ROW EXECUTE FUNCTION public.teto_de_quantidade();--> statement-breakpoint
CREATE TRIGGER "teto_infos" BEFORE INSERT ON "infos" FOR EACH ROW EXECUTE FUNCTION public.teto_de_quantidade();--> statement-breakpoint

-- ---------- imagem de info: só o arquivo de uma info de imagem que já existe (N16) ----------
-- Nome exato <mesa>/<info>, com a info criada antes do envio: o número de arquivos fica preso ao teto de infos.
DROP POLICY IF EXISTS "info_images_insert_master" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "info_images_update_master" ON storage.objects;--> statement-breakpoint
CREATE POLICY "info_images_insert_master" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'info-images'
  AND EXISTS (
    SELECT 1 FROM public.infos i JOIN public.mesas g ON g.id = i.mesa_id
    WHERE objects.name = i.mesa_id::text || '/' || i.id::text AND i.tipo = 'image' AND g.dono_id = (SELECT auth.uid())
  )
);--> statement-breakpoint
CREATE POLICY "info_images_update_master" ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id = 'info-images'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
) WITH CHECK (
  bucket_id = 'info-images'
  AND EXISTS (
    SELECT 1 FROM public.infos i JOIN public.mesas g ON g.id = i.mesa_id
    WHERE objects.name = i.mesa_id::text || '/' || i.id::text AND i.tipo = 'image' AND g.dono_id = (SELECT auth.uid())
  )
);
