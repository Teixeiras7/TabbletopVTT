-- Storage seguro (Etapa 2A, docs/relatorio-fase1.md itens 1-2, N16, D1).
-- 1) Limites nos buckets (tamanho e tipos) iguais aos do servidor (src/lib/mesas/images.ts).
-- 2) Sem leitura anônima: as policies "*_public_read" não tinham TO e deixavam a chave pública LISTAR as pastas
--    (ids de mesas, personagens e as imagens das infos ocultas). A leitura passa a ser só de quem tem direito.
--    Os buckets continuam públicos: a URL pública (/object/public/...) não passa por RLS e segue funcionando.
--    O SELECT restrito ainda é preciso para o upsert, a listagem e a remoção feitos por quem tem direito.
-- 3) Escrita só no caminho exato: <mesa>/background, <mesa>/<info>, <mesa>/<personagem>/image.
-- Nomes atuais das tabelas (migration 0015): mesas(dono_id), personagens(mesa_id, dono_id), membros.

UPDATE storage.buckets SET file_size_limit = 3145728, allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'] WHERE id = 'scene-backgrounds';--> statement-breakpoint
UPDATE storage.buckets SET file_size_limit = 2097152, allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'] WHERE id = 'info-images';--> statement-breakpoint
UPDATE storage.buckets SET file_size_limit = 1048576, allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'] WHERE id = 'character-images';--> statement-breakpoint

DROP POLICY IF EXISTS "scene_backgrounds_public_read" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "scene_backgrounds_master_write" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "scene_backgrounds_master_update" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "scene_backgrounds_master_delete" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "info_images_public_read" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "info_images_master_write" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "info_images_master_update" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "info_images_master_delete" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "character_images_public_read" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "character_images_write" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "character_images_update" ON storage.objects;--> statement-breakpoint
DROP POLICY IF EXISTS "character_images_delete" ON storage.objects;--> statement-breakpoint

-- ---------- fundo do mapa: só o Mestre; arquivo único <mesa>/background ----------
CREATE POLICY "scene_backgrounds_select_master" ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'scene-backgrounds'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint
CREATE POLICY "scene_backgrounds_insert_master" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'scene-backgrounds'
  AND objects.name = (storage.foldername(objects.name))[1] || '/background'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint
CREATE POLICY "scene_backgrounds_update_master" ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id = 'scene-backgrounds'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
) WITH CHECK (
  bucket_id = 'scene-backgrounds'
  AND objects.name = (storage.foldername(objects.name))[1] || '/background'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint
CREATE POLICY "scene_backgrounds_delete_master" ON storage.objects FOR DELETE TO authenticated USING (
  bucket_id = 'scene-backgrounds'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint

-- ---------- imagens das infos: só o Mestre; arquivo <mesa>/<info> (dois uuids, nada mais) ----------
-- A info é criada depois do envio (o id nasce no servidor), então a escrita confere o formato do caminho, não a linha.
CREATE POLICY "info_images_select_master" ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'info-images'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint
CREATE POLICY "info_images_insert_master" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'info-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint
CREATE POLICY "info_images_update_master" ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id = 'info-images'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
) WITH CHECK (
  bucket_id = 'info-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint
CREATE POLICY "info_images_delete_master" ON storage.objects FOR DELETE TO authenticated USING (
  bucket_id = 'info-images'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
);--> statement-breakpoint

-- ---------- imagem do personagem: dono (ainda membro da mesa) ou Mestre; arquivo <mesa>/<personagem>/image ----------
-- SELECT e DELETE: o Mestre alcança a pasta inteira da mesa (inclusive arquivo de personagem que já não existe),
-- para limpar órfãos e apagar a mesa; o dono comum precisa do personagem e de ainda ser membro.
CREATE POLICY "character_images_select_owner_master" ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'character-images'
  AND (EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid())) OR EXISTS (
    SELECT 1 FROM public.personagens c
    WHERE c.mesa_id::text = (storage.foldername(objects.name))[1] AND c.id::text = (storage.foldername(objects.name))[2]
      AND (
        (c.dono_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.membros m WHERE m.mesa_id = c.mesa_id AND m.usuario_id = (SELECT auth.uid())))
        OR EXISTS (SELECT 1 FROM public.mesas g WHERE g.id = c.mesa_id AND g.dono_id = (SELECT auth.uid()))
      )
  ))
);--> statement-breakpoint
CREATE POLICY "character_images_insert_owner_master" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name = (storage.foldername(objects.name))[1] || '/' || (storage.foldername(objects.name))[2] || '/image'
  AND EXISTS (
    SELECT 1 FROM public.personagens c
    WHERE c.mesa_id::text = (storage.foldername(objects.name))[1] AND c.id::text = (storage.foldername(objects.name))[2]
      AND (
        (c.dono_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.membros m WHERE m.mesa_id = c.mesa_id AND m.usuario_id = (SELECT auth.uid())))
        OR EXISTS (SELECT 1 FROM public.mesas g WHERE g.id = c.mesa_id AND g.dono_id = (SELECT auth.uid()))
      )
  )
);--> statement-breakpoint
CREATE POLICY "character_images_update_owner_master" ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id = 'character-images'
  AND EXISTS (
    SELECT 1 FROM public.personagens c
    WHERE c.mesa_id::text = (storage.foldername(objects.name))[1] AND c.id::text = (storage.foldername(objects.name))[2]
      AND (
        (c.dono_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.membros m WHERE m.mesa_id = c.mesa_id AND m.usuario_id = (SELECT auth.uid())))
        OR EXISTS (SELECT 1 FROM public.mesas g WHERE g.id = c.mesa_id AND g.dono_id = (SELECT auth.uid()))
      )
  )
) WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name = (storage.foldername(objects.name))[1] || '/' || (storage.foldername(objects.name))[2] || '/image'
  AND EXISTS (
    SELECT 1 FROM public.personagens c
    WHERE c.mesa_id::text = (storage.foldername(objects.name))[1] AND c.id::text = (storage.foldername(objects.name))[2]
      AND (
        (c.dono_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.membros m WHERE m.mesa_id = c.mesa_id AND m.usuario_id = (SELECT auth.uid())))
        OR EXISTS (SELECT 1 FROM public.mesas g WHERE g.id = c.mesa_id AND g.dono_id = (SELECT auth.uid()))
      )
  )
);--> statement-breakpoint
CREATE POLICY "character_images_delete_owner_master" ON storage.objects FOR DELETE TO authenticated USING (
  bucket_id = 'character-images'
  AND (EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid())) OR EXISTS (
    SELECT 1 FROM public.personagens c
    WHERE c.mesa_id::text = (storage.foldername(objects.name))[1] AND c.id::text = (storage.foldername(objects.name))[2]
      AND (
        (c.dono_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.membros m WHERE m.mesa_id = c.mesa_id AND m.usuario_id = (SELECT auth.uid())))
        OR EXISTS (SELECT 1 FROM public.mesas g WHERE g.id = c.mesa_id AND g.dono_id = (SELECT auth.uid()))
      )
  ))
);
