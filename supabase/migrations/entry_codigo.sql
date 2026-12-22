-- Migración: claves con significado en lugar de UUID generados.
--
--  1) entries: se sustituye `id uuid` por `codigo text` (NOT-AAAA-NNNN para
--     noticias, EVE-AAAA-NNNN para eventos), rellenando las filas existentes
--     en orden de creación.
--  2) wp_delete_queue: se elimina `id uuid`; la PK pasa a ser `wp_post_id`
--     (cada fila es «borrar este post en WordPress»).
--  3) Las RPC pasan a recibir `p_entry_codigo text`.
--
-- Es idempotente y también sirve sobre una base creada ya con el esquema
-- nuevo (schema.sql): en ese caso los bloques `if` no hacen nada.

create sequence if not exists public.entries_codigo_seq;

do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'entries'
       and column_name = 'id'
  ) then
    alter table public.entries add column codigo text;

    -- Relleno: un código consecutivo por orden de creación.
    declare
      r record;
    begin
      for r in
        select id, section, created_at
          from public.entries
         order by created_at, id
      loop
        update public.entries
           set codigo = (case when r.section = 'event' then 'EVE' else 'NOT' end)
             || '-' || to_char(r.created_at at time zone 'Europe/Madrid', 'YYYY')
             || '-' || lpad(nextval('public.entries_codigo_seq')::text, 4, '0')
         where id = r.id;
      end loop;
    end;

    alter table public.entries alter column codigo set not null;
    alter table public.entries drop constraint entries_pkey;
    alter table public.entries add constraint entries_pkey primary key (codigo);
    alter table public.entries drop column id;
  end if;
end $$;

create or replace function public.set_entry_codigo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- El código es la identidad de la entrada: no cambia nunca.
    new.codigo := old.codigo;
    return new;
  end if;

  if new.codigo is null or btrim(new.codigo) = '' then
    new.codigo :=
      case new.section when 'event' then 'EVE' else 'NOT' end
      || '-' || to_char(now() at time zone 'Europe/Madrid', 'YYYY')
      || '-' || lpad(nextval('public.entries_codigo_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;

drop trigger if exists entries_set_codigo on public.entries;
create trigger entries_set_codigo
  before insert or update on public.entries
  for each row execute function public.set_entry_codigo();

grant usage on sequence public.entries_codigo_seq to authenticated;
grant usage on sequence public.entries_codigo_seq to service_role;

do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'wp_delete_queue'
       and column_name = 'id'
  ) then
    alter table public.wp_delete_queue drop constraint wp_delete_queue_pkey;
    alter table public.wp_delete_queue drop column id;

    -- Si hubiera posts encolados dos veces, se conserva una sola fila.
    delete from public.wp_delete_queue a
     using public.wp_delete_queue b
     where a.wp_post_id = b.wp_post_id
       and a.ctid > b.ctid;

    alter table public.wp_delete_queue
      add constraint wp_delete_queue_pkey primary key (wp_post_id);
  end if;
end $$;

-- Las RPC antiguas (p_entry_id uuid) se eliminan para no dejar sobrecargas.
drop function if exists public.delete_entry_with_queue(uuid);
drop function if exists public.claim_entry(uuid, integer);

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
    if exists (select 1 from public.entries where codigo = p_entry_codigo) then
      raise exception 'No tienes permiso para eliminar esta entrada'
        using errcode = '42501';
    end if;
    return false;
  end if;

  if v_wp_post_id is not null then
    begin
      insert into public.wp_delete_queue (wp_post_id) values (v_wp_post_id);
    exception
      when unique_violation then null;
    end;
  end if;

  return true;
end;
$$;

revoke execute on function public.delete_entry_with_queue(text) from public;
revoke execute on function public.delete_entry_with_queue(text) from anon;
grant execute on function public.delete_entry_with_queue(text) to authenticated;
grant execute on function public.delete_entry_with_queue(text) to service_role;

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

revoke execute on function public.claim_entry(text, integer) from public;
revoke execute on function public.claim_entry(text, integer) from anon;
grant execute on function public.claim_entry(text, integer) to authenticated;
grant execute on function public.claim_entry(text, integer) to service_role;
