-- Borrado atómico de una entrada ya publicada.
--
-- Antes la app hacía dos llamadas separadas (insertar en wp_delete_queue y
-- borrar la fila de entries): si la segunda fallaba, quedaba la entrada en el
-- panel pero su post se borraba igualmente de la web municipal.
--
-- Aquí ambas operaciones ocurren en la misma transacción: o se hace todo o no
-- se hace nada. Además, el borrado va primero y con `returning`, de modo que
-- solo quien consigue borrar la fila encola el wp_post_id (no se duplican
-- colas si dos personas borran a la vez).
--
-- security invoker: la función se ejecuta con las políticas RLS del usuario
-- que la llama, así que sigue mandando el borrado solo al autor
-- (entries_delete_author). Si no es el autor, se lanza un error explícito en
-- vez de devolver un falso silencioso.
--
-- La entrada se identifica por su código (NOT-AAAA-NNNN / EVE-AAAA-NNNN),
-- no por un UUID generado.

create or replace function public.delete_entry_with_queue(p_entry_codigo text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_wp_post_id bigint;
begin
  delete from public.entries
   where codigo = p_entry_codigo
   returning wp_post_id into v_wp_post_id;

  if not found then
    -- ¿Existía y no se ha borrado? Entonces es un problema de permisos.
    if exists (select 1 from public.entries where codigo = p_entry_codigo) then
      raise exception 'No tienes permiso para eliminar esta entrada'
        using errcode = '42501';
    end if;
    -- Ya no existía: nada que encolar ni que borrar.
    return false;
  end if;

  if v_wp_post_id is not null then
    -- La cola tiene wp_post_id como PK. No se usa ON CONFLICT porque exige
    -- política SELECT (que authenticated no tiene); si ya estaba encolado,
    -- la violación de unicidad se ignora.
    begin
      insert into public.wp_delete_queue (wp_post_id) values (v_wp_post_id);
    exception
      when unique_violation then null;
    end;
  end if;

  return true;
end;
$$;

-- Solo el panel (usuarios autenticados) la usa.
revoke execute on function public.delete_entry_with_queue(text) from public;
revoke execute on function public.delete_entry_with_queue(text) from anon;
grant execute on function public.delete_entry_with_queue(text) to authenticated;
grant execute on function public.delete_entry_with_queue(text) to service_role;
