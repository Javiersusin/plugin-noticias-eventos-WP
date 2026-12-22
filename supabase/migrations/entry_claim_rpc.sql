-- Reclamo atómico de una entrada pendiente de publicación.
--
-- Devuelve true solo a quien consigue el UPDATE condicional: el resto de
-- ejecuciones recibe false y no publica, así dos procesos simultáneos no
-- crean dos veces el mismo post. Si el proceso muere a mitad de publicación,
-- el reclamo caduca (p_ttl_seconds) y la entrada vuelve a ser publicable.
--
-- Se hace como función (y no como UPDATE con filtros or(...)) porque
-- PostgREST no devuelve las filas afectadas cuando el UPDATE lleva un filtro
-- or(...): el cliente recibiría [] aunque hubiera ganado la carrera y no
-- podría saber si debe publicar.
--
-- security invoker: se ejecuta con las políticas RLS del usuario que llama.
-- La entrada se identifica por su código (NOT-AAAA-NNNN / EVE-AAAA-NNNN).

create or replace function public.claim_entry(
  p_entry_codigo text,
  p_ttl_seconds integer default 300
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_claimed boolean;
begin
  update public.entries
     set claimed_at = now()
   where codigo = p_entry_codigo
     and status = 'pending_publish'
     and (
       claimed_at is null
       or claimed_at < now() - make_interval(secs => greatest(p_ttl_seconds, 1))
     )
  returning true into v_claimed;

  return coalesce(v_claimed, false);
end;
$$;

-- La usa el panel (authenticated) y el plugin / la Edge Function (service_role).
revoke execute on function public.claim_entry(text, integer) from public;
revoke execute on function public.claim_entry(text, integer) from anon;
grant execute on function public.claim_entry(text, integer) to authenticated;
grant execute on function public.claim_entry(text, integer) to service_role;
