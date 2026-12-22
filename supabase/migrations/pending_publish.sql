-- Nuevo estado intermedio: la app marca la entrada para que el plugin
-- fago-bridge (que corre dentro de WordPress) la publique localmente,
-- evitando así el bloqueo del WAF del hosting a peticiones externas.

alter type public.entry_status add value if not exists 'pending_publish';

-- Marca de cuándo se solicitó la publicación (para ordenar en el plugin).
alter table public.entries add column if not exists publish_requested_at timestamptz;
