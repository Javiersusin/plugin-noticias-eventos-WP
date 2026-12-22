#!/bin/sh
# Para el stack. Los datos (volúmenes) se conservan.
# Uso:  sh down.sh            (para BORRAR también los datos:  sh down.sh --purge)
set -e
cd "$(dirname "$0")"

if [ "$1" = "--purge" ]; then
  docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml \
    --profile wordpress down -v
  echo "Detenido y datos BORRADOS. Para arrancar de nuevo: sh up.sh"
else
  docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml \
    --profile wordpress down
  echo "Detenido. Los datos se conservan; para arrancar de nuevo: sh up.sh"
fi
