-- Leitura para o papel authenticated nas tabelas com policy de leitura (docs/migracao-sp.md, risco R3).
-- Projetos Supabase novos não dão mais permissão automática em tabelas novas do public. O servidor não precisa
-- disso (conecta como dono do banco), mas o Realtime precisa: ele só entrega um evento ao usuário logado se ele
-- puder LER a tabela, e aí aplica o RLS. Sem isto chat, mapa e combate param de atualizar ao vivo, sem erro.
-- Só SELECT e só authenticated: nada para anon, nenhum INSERT/UPDATE/DELETE (toda escrita passa pelo servidor).
-- O RLS de cada tabela continua decidindo o que cada um vê. Catálogo fica de fora (só o servidor lê).
GRANT SELECT ON TABLE "perfis", "mesas", "membros", "mensagens", "personagens", "infos", "cenas", "tokens" TO authenticated;
