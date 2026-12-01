-- Deuda 234 (01-12-2026): se retiran `interaccions_llistat` e `interaccions_opcions` (20270616100100).
--
-- Las sustituyeron `interaccions_filtrades` e `interaccions_facetes` (20270627100300), y el frontend
-- que las llamaba ya no está publicado (`86dbb16`, mismo día). Nada en la base las llama (lo comprobó
-- una búsqueda en `pg_proc.prosrc`): la interna `interaccions_base()` se QUEDA, porque de ella sale la
-- fila de `interaccions_files()`.
--
-- Una pestaña que siga con el frontend de antes recibe `PGRST202` al pedir el listado hasta que
-- recargue (`useVersioNova` ya le avisa de que hay versión nueva).

drop function if exists public.interaccions_llistat(text, date, date, uuid, text, text, uuid, text, date, date, text, text, integer, integer);
drop function if exists public.interaccions_opcions();

notify pgrst, 'reload schema';
