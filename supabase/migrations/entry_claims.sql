-- Reclamo de entradas en cola de publicación.
--
-- El plugin fago-bridge (y la Edge Function publish-to-wordpress) reclaman la
-- entrada con un UPDATE condicional: solo escribe `claimed_at` quien encuentra
-- la columna libre o caducada. Quien no gana esa carrera no publica, así dos
-- ejecuciones simultáneas no crean dos veces el mismo post.
--
-- Es una columna anulable añadida en caliente: no toca datos existentes, no
-- obliga a reescribir filas y las lecturas previas (SELECT *) siguen igual.

alter table public.entries
  add column if not exists claimed_at timestamptz;

comment on column public.entries.claimed_at is
  'Reclamo de publicación: quien lo pone está publicando la entrada. '
  'Libre (null) o caducado (más antiguo que el TTL del proceso) = publicable.';
