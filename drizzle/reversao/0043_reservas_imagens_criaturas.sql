-- REVERSÃO da 0043 (rodar à mão, só se a 0043 quebrar algo): volta as duas policies de imagem de criatura do Storage
-- exatamente à versão da 0039 e apaga a tabela de reservas. Não mexe em arquivos nem em imagens_criaturas. Depois,
-- tirar a linha da 0043 de drizzle.__drizzle_migrations só se a migration for reescrita (senão o migrate a pula).
--
-- Histórico: a 0042 (teto contando arquivos dentro da policy de storage.objects) deu "infinite recursion detected in
-- policy for relation objects" em todo envio; foi desfeita à mão em 2026-12-11 com o mesmo ALTER POLICY do INSERT
-- abaixo. A 0042 continua no registro como aplicada; a 0043 redefine as policies.
BEGIN;
ALTER POLICY "creature_images_insert_master" ON storage.objects WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);
ALTER POLICY "creature_images_update_master" ON storage.objects WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);
DROP TABLE IF EXISTS "imagens_criaturas_reservas";
-- a função do teto volta à versão da 0037 (sem o ramo das reservas; o trigger saiu junto com a tabela)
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
$$;
COMMIT;
