-- Iniciativa por entrada (fatia 1b, parte 4): cada item da ordem passa de {"characterId": ...} para
-- {"tipo": "personagem", "id": ...}, para personagens e criaturas ficarem na mesma ordem. Aplicada com 0 combates em
-- andamento; o UPDATE converte qualquer combate que exista, por segurança.
UPDATE "combates" SET "estado" = jsonb_set("estado", '{order}', (
  SELECT coalesce(jsonb_agg((item - 'characterId') || jsonb_build_object('tipo', 'personagem', 'id', item->'characterId') ORDER BY n), '[]'::jsonb)
  FROM jsonb_array_elements("estado"->'order') WITH ORDINALITY AS o(item, n)
))
WHERE "estado"::text LIKE '%"characterId"%';
