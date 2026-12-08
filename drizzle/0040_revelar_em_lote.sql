-- Revelar ou ocultar várias criaturas num comando só (aba Mestre, em lote) tem de avisar o mapa UMA vez: a trigger de
-- 0038 era por linha (um aviso do Realtime por criatura). Passa a ser por comando, com as linhas antes e depois: sobe
-- a versão das cenas onde alguma criatura que mudou `oculta` tem token. Dano marcado (UPDATE sem mudar `oculta`) não
-- avisa ninguém, como antes. (Transition tables não aceitam "UPDATE OF coluna": a comparação fica na função.)
DROP TRIGGER IF EXISTS "criaturas_revelar" ON "criaturas_instancias";--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.tocar_cena_criatura() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.cenas SET versao = versao + 1 WHERE id IN (
    SELECT t.cena_id FROM public.tokens t
    JOIN criaturas_depois d ON d.id = t.instancia_id
    JOIN criaturas_antes a ON a.id = d.id
    WHERE a.oculta IS DISTINCT FROM d.oculta);
  RETURN NULL;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.tocar_cena_criatura() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "criaturas_revelar" AFTER UPDATE ON "criaturas_instancias"
REFERENCING OLD TABLE AS criaturas_antes NEW TABLE AS criaturas_depois
FOR EACH STATEMENT EXECUTE FUNCTION public.tocar_cena_criatura();
