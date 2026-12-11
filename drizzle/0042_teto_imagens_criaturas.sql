-- ATENÇÃO: SUBSTITUÍDA PELA 0043, não aplicar sozinha. Contar arquivos dentro da própria policy de storage.objects
-- dá "infinite recursion detected in policy for relation objects" e derruba TODOS os envios ao Storage. Aplicada em
-- 2026-12-11 e desfeita à mão no mesmo dia (policy de volta à 0039); a 0043 redefine as policies com reservas.
-- Teto de arquivos na pasta de imagens de criatura da mesa (character-images/<mesa>/criaturas): a 0039 só conferia o
-- nome, e o Mestre podia enviar arquivos sem fim chamando a API do Storage direto. Agora um arquivo NOVO só entra se a
-- pasta tiver menos de 30 (LIMITS.creatureImagesPerTable): um por tipo com imagem (17 no Bestiário) mais folga, porque
-- a troca envia o novo antes de apagar o antigo. Reenviar um nome que já existe (upsert) não conta: não cria arquivo.
-- A contagem vê a pasta pelas policies de leitura do Mestre (0025), que não consultam storage.objects (sem recursão).
-- Envios simultâneos podem passar do teto uma vez (mesma leitura); para um teto contra abuso, basta.
ALTER POLICY "creature_images_insert_master" ON storage.objects WITH CHECK (
  bucket_id = 'character-images'
  AND objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM public.mesas g WHERE g.id::text = (storage.foldername(objects.name))[1] AND g.dono_id = (SELECT auth.uid()))
  AND (
    EXISTS (SELECT 1 FROM storage.objects x WHERE x.bucket_id = 'character-images' AND x.name = objects.name)
    OR (
      SELECT count(*) FROM storage.objects o
      WHERE o.bucket_id = 'character-images' AND o.name LIKE (storage.foldername(objects.name))[1] || '/criaturas/%'
    ) < 30
  )
);
