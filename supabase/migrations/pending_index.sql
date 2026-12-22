-- Índice parcial de la cola de publicación.
-- Se separa de 202608140001 porque el valor 'pending_publish' del enum no
-- puede usarse en la misma transacción en la que se añade (SQLSTATE 55P04).
-- Es idempotente: en bases donde el índice ya exista, no hace nada.

create index if not exists entries_pending_idx
  on public.entries (status, publish_requested_at)
  where status = 'pending_publish';
