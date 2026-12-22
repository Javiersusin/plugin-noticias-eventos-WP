#!/bin/sh
# Descarga el stack oficial de Supabase autoalojado en docker/supabase/.
# Idempotente: si los archivos ya existen, no los vuelve a bajar (usa -f).
#
# Uso:  sh setup.sh          (o  sh setup.sh -f  para re-descargar)
set -e

# Versión oficial fijada: Supabase self-hosted 0.8.5 (2026-11-23).
PIN="0ee83da5e5c5c406747ffc35d293c81c144ba61f"
BASE="https://raw.githubusercontent.com/supabase/supabase/$PIN/docker"
ROOT="$(cd "$(dirname "$0")" && pwd)"
TARGET="$ROOT/supabase"
REPO_ROOT="$(dirname "$ROOT")"
FORCE=""
[ "$1" = "-f" ] && FORCE=1

FILES="
docker-compose.yml
docker-compose.caddy.yml
volumes/proxy/caddy/Caddyfile
volumes/api/envoy/envoy.yaml
volumes/api/envoy/cds.yaml
volumes/api/envoy/lds.template.yaml
volumes/api/envoy/docker-entrypoint.sh
volumes/db/realtime.sql
volumes/db/webhooks.sql
volumes/db/roles.sql
volumes/db/jwt.sql
volumes/db/_supabase.sql
volumes/db/logs.sql
volumes/db/pooler.sql
volumes/realtime/docker-entrypoint.sh
volumes/pooler/pooler.exs
volumes/functions/deno.jsonc
volumes/functions/main/index.ts
volumes/functions/main/memory-pressure.ts
"

echo "Descargando el stack oficial de Supabase (version fijada ${PIN:0:7})..."
mkdir -p "$TARGET"

FAILED=""
for rel in $FILES; do
  dest="$TARGET/$rel"
  mkdir -p "$(dirname "$dest")"
  if [ -f "$dest" ] && [ -z "$FORCE" ]; then
    echo "  = $rel (ya existe)"
    continue
  fi
  if curl -fsSL --max-time 60 "$BASE/$rel" -o "$dest"; then
    echo "  + $rel"
  else
    FAILED="$FAILED $rel"
    echo "  ! No se pudo descargar $rel"
  fi
done

# Archivo de configuración .env (si no existe, se crea desde la plantilla).
if [ ! -f "$TARGET/.env" ]; then
  cp "$ROOT/.env.example" "$TARGET/.env"
  echo "  + supabase/.env (copia de .env.example)"
fi

# La función Edge opcional se sirve desde este volumen.
if [ -d "$REPO_ROOT/supabase/functions/publish-to-wordpress" ]; then
  mkdir -p "$TARGET/volumes/functions/publish-to-wordpress"
  cp -R "$REPO_ROOT/supabase/functions/publish-to-wordpress/." \
        "$TARGET/volumes/functions/publish-to-wordpress/"
  echo "  + funcion Edge publish-to-wordpress copiada"
fi

echo ""
if [ -n "$FAILED" ]; then
  echo "Descargas fallidas:$FAILED. Revisa tu conexion y vuelve a ejecutar sh setup.sh" >&2
  exit 1
fi

echo "Listo. Siguientes pasos:"
echo "  1. Edita supabase/.env y cambia los valores marcados con el signo de alerta"
echo "     (si cambias JWT_SECRET, ejecuta: node generate-keys.mjs)"
echo "  2. Arranca todo: sh up.sh"
