-- Cola de borrado para fago-bridge: cuando la app elimina una entrada que ya
-- estaba publicada en fago.es, se inserta aquí su wp_post_id. El plugin
-- fago-bridge borra el post en WordPress localmente (wp_delete_post) y luego
-- elimina la fila de la cola. Evita borrar vía REST externa (bloqueada por WAF).

-- La clave es el propio wp_post_id: cada fila significa «borrar este post en
-- WordPress» y un post solo se borra una vez. No hace falta un id aparte.
create table public.wp_delete_queue (
  wp_post_id bigint primary key,
  created_at timestamptz not null default now()
);

alter table public.wp_delete_queue enable row level security;

-- La app (usuario autenticado) encola el borrado.
create policy "wp_delete_queue_insert_auth" on public.wp_delete_queue
  for insert to authenticated with check (true);

-- El plugin (service_role) lee la cola y borra las filas procesadas.
create policy "wp_delete_queue_select_service" on public.wp_delete_queue
  for select to service_role using (true);

create policy "wp_delete_queue_delete_service" on public.wp_delete_queue
  for delete to service_role using (true);
