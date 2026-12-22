-- Esquema definitivo del gestor de contenidos del Ayuntamiento de Fago
-- Supabase (Auth + Postgres + RLS + Storage)

-- ─────────── Entradas (noticias y eventos) ───────────

create type public.entry_section as enum ('news', 'event');
create type public.entry_status as enum ('draft', 'published');

-- Identificador con significado (no un UUID generado): cada entrada recibe un
-- código legible del tipo NOT-2026-0001 (noticia) o EVE-2026-0014 (evento).
-- La secuencia garantiza que no se repitan entre años ni entre secciones.
create sequence if not exists public.entries_codigo_seq;

create table public.entries (
  codigo        text primary key,
  section       public.entry_section not null default 'news',
  title         text not null,
  -- Ruta del archivo en el bucket Storage 'entry-media' (sin URL pública hardcodeada)
  cover_path     text,
  -- Descripción larga: HTML con marcadores {{image:N}} donde N es el índice
  -- dentro de body_images, que la Edge Function sustituye por la URL de WP.
  description_md text not null default '',
  link          text,
  tags          text[] not null default '{}',
  -- Categoría WordPress / taxonomía. Para news: 'Actualidad' | 'Cultura' | 'Deportes'.
  -- Para event: nombre de categoría lsvr_event_cat.
  category      text not null default 'Actualidad',
  event_date    timestamptz,
  event_location text,
  status        public.entry_status not null default 'draft',
  published_at  timestamptz,
  -- id del post creado en WordPress (posts o lsvr_event)
  wp_post_id    bigint,
  -- Mapa ruta Storage -> { id, url } de la imagen en WP media, para reutilizarlos
  -- en republicaciones sin volver a subirlos.
  wp_media_map  jsonb not null default '{}'::jsonb,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index entries_section_idx on public.entries (section);
create index entries_status_idx on public.entries (status);
create index entries_created_at_idx on public.entries (created_at desc);

-- ─────────── Código de entrada automático ───────────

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

create trigger entries_set_codigo
  before insert or update on public.entries
  for each row execute function public.set_entry_codigo();

-- El trigger llama a nextval con los permisos del usuario que inserta.
grant usage on sequence public.entries_codigo_seq to authenticated;
grant usage on sequence public.entries_codigo_seq to service_role;

-- ─────────── updated_at automático ───────────

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger entries_set_updated_at
  before update on public.entries
  for each row execute function public.set_updated_at();

-- ─────────── RLS: solo autenticados, y el borrado lo hace el autor ───────────

alter table public.entries enable row level security;

-- Cualquier usuario autenticado puede leer y crear/editar entradas.
create policy "entries_select_auth" on public.entries
  for select to authenticated using (true);

create policy "entries_insert_auth" on public.entries
  for insert to authenticated with check (true);

create policy "entries_update_auth" on public.entries
  for update to authenticated using (true);

-- El borrado queda reservado al autor y a admins (los admins se gestionan por
-- rol en Supabase; si no hay 'admin' role, dejamos solo al autor).
create policy "entries_delete_author" on public.entries
  for delete to authenticated using (created_by = auth.uid());

-- ─────────── Storage: bucket privado para imágenes ───────────

-- El bucket se crea con la migración de Storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'entry-media',
  'entry-media',
  false,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do nothing;

-- Solo usuarios autenticados pueden leer/subir en el bucket
create policy "entry_media_read_auth" on storage.objects
  for select to authenticated using (bucket_id = 'entry-media');

create policy "entry_media_insert_auth" on storage.objects
  for insert to authenticated with check (bucket_id = 'entry-media');

-- La Edge Function de publicación usa la service_role para descargar las
-- imágenes y reutilizar la clave del bucket en la respuesta.
create policy "entry_media_select_service" on storage.objects
  for select to service_role using (bucket_id = 'entry-media');