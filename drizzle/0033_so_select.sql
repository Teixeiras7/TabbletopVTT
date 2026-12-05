-- anon e authenticated sem nenhuma permissão além do SELECT da 0027. O padrão do projeto Supabase dá TRUNCATE,
-- REFERENCES, TRIGGER e MAINTAIN em toda tabela nova criada pelo postgres; tira das atuais e do padrão (as futuras).
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON ALL TABLES IN SCHEMA public FROM anon, authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM anon, authenticated;
