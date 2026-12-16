-- Equipamento (fatia 1c, docs/plano-combate.md §2.11). Sem mudança de permissão: personagens tem só SELECT para o
-- authenticated (0044), sem UPDATE; a coluna nova entra no SELECT da tabela, sob a policy de leitura dono ou Mestre.
-- equipamento: o que está vestido, equipado e na mão, e a carga das armas (src/lib/engine/equipment.ts); só o servidor grava.
-- numeros: números das armas, armaduras, escudos, acessórios e munição do catálogo (equipment.json → stats), pelo seed.
ALTER TABLE "personagens" ADD COLUMN "equipamento" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "equipamentos" ADD COLUMN "numeros" jsonb;--> statement-breakpoint
ALTER TABLE "personagens" ADD CONSTRAINT "personagens_equipamento_bytes" CHECK (octet_length("personagens"."equipamento"::text) <= 16384);