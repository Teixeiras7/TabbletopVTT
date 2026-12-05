-- tocar_cena roda com o dono (postgres), não com quem apaga: o Supabase Auth, ao apagar uma conta, apaga em cascata
-- mesas, cenas, tokens e combates com o papel dele, que não tem UPDATE em cenas, e a exclusão falhava inteira.
-- A função só sobe cenas.versao das cenas das linhas mexidas; continua sem EXECUTE para ninguém (é só de trigger)
-- e com search_path vazio. As outras funções de trigger não precisam: cena_versao só roda em UPDATE de cenas e não
-- lê tabela; teto_de_quantidade só em INSERT; criar_perfil já é SECURITY DEFINER.
ALTER FUNCTION public.tocar_cena() SECURITY DEFINER;
