#!/bin/sh
# Crea el primer usuario administrador del gestor en Supabase (Auth/GoTrue).
# Uso:  sh create-admin.sh admin@tupueblo.es TuClave1234
set -e
cd "$(dirname "$0")"

EMAIL="$1"
PASSWORD="$2"

if [ -z "$EMAIL" ] || [ -z "$PASSWORD" ]; then
  echo "Uso: sh create-admin.sh admin@tupueblo.es TuClave1234" >&2
  exit 1
fi

if [ "${#PASSWORD}" -lt 10 ]; then
  echo "La contrasena debe tener al menos 10 caracteres." >&2
  exit 1
fi

if [ ! -f "supabase/.env" ]; then
  echo "No existe supabase/.env. Ejecuta primero: sh setup.sh" >&2
  exit 1
fi

SERVICE_KEY=$(grep -E '^SERVICE_ROLE_KEY=' supabase/.env | cut -d= -f2-)
PORT=$(grep -E '^API_GW_HTTP_PORT=' supabase/.env | cut -d= -f2-)
PORT="${PORT:-8000}"

if [ -z "$SERVICE_KEY" ]; then
  echo "No se encontro SERVICE_ROLE_KEY en supabase/.env" >&2
  exit 1
fi

RESP=$(curl -sS -o /tmp/create-admin.json -w "%{http_code}" \
  -X POST "http://localhost:$PORT/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" \
  -H "Authorization: Bearer $SERVICE_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true}")

if [ "$RESP" = "200" ] || [ "$RESP" = "201" ]; then
  echo "Usuario creado: $EMAIL"
  echo "Ya puedes entrar en la web del gestor con esas credenciales."
elif grep -qi "already registered\|user_already_exists" /tmp/create-admin.json 2>/dev/null; then
  echo "Ese usuario ya existia: $EMAIL"
else
  echo "No se pudo crear el usuario (HTTP $RESP). ¿Esta el stack arrancado (sh up.sh)?" >&2
  cat /tmp/create-admin.json >&2 || true
  exit 1
fi
