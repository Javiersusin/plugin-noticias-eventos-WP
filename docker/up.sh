#!/bin/sh
# Arranca todo: Supabase autoalojado + web del gestor.
# Uso:  sh up.sh            (con WordPress de pruebas:  sh up.sh --with-wordpress)
set -e
cd "$(dirname "$0")"

WITH_WORDPRESS=""
if [ "$1" = "--with-wordpress" ]; then
  WITH_WORDPRESS=1
fi

if [ ! -f "supabase/docker-compose.yml" ]; then
  echo "No existe supabase/docker-compose.yml. Ejecuta primero: sh setup.sh" >&2
  exit 1
fi
if [ ! -f "supabase/.env" ]; then
  cp .env.example supabase/.env
  echo "Creado supabase/.env desde la plantilla."
  echo "Edita ese archivo (contrasenas y nombre del municipio) y vuelve a ejecutar sh up.sh"
  exit 0
fi

if [ -n "$WITH_WORDPRESS" ]; then
  docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml \
    --profile wordpress up -d --build
else
  docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml \
    up -d --build
fi

echo ""
echo "Arrancado. URLs utiles:"
echo "  Web del gestor : http://localhost:8080   (WEB_PORT en supabase/.env)"
echo "  API Supabase   : http://localhost:8000   (/rest/v1, /auth/v1, /storage/v1)"
echo "  Studio (panel) : http://localhost:8000   (DASHBOARD_USERNAME / DASHBOARD_PASSWORD)"
echo ""
echo "Siguiente paso (solo la primera vez): sh apply-migrations.sh"
