#!/bin/sh
# Aplica las migraciones SQL del repositorio (supabase/migrations) a la base
# de datos del contenedor. Idempotente: cada archivo solo se aplica una vez
# (lleva la cuenta en la tabla public.schema_migrations).
#
# Uso:  sh apply-migrations.sh
set -e
cd "$(dirname "$0")"

REPO_ROOT="$(dirname "$PWD")"
MIGRATIONS_DIR="$REPO_ROOT/supabase/migrations"

if ! docker ps --format '{{.Names}}' | grep -qx "supabase-db"; then
  echo "El contenedor supabase-db no esta en marcha. Ejecuta primero: sh up.sh" >&2
  exit 1
fi

psql() {
  docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A
}

echo "Aplicando migraciones a la base local..."
psql <<'SQL'
create table if not exists public.schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);
SQL

# Espera a que storage-api haya creado sus tablas (storage.buckets) al arrancar.
echo "Esperando a que el servicio storage este listo..."
ready=0
i=0
while [ $i -lt 36 ]; do
  if [ "$(echo "select to_regclass('storage.buckets') is not null;" | psql)" = "t" ]; then
    ready=1
    break
  fi
  sleep 5
  i=$((i + 1))
done
if [ "$ready" != "1" ]; then
  echo "storage.buckets no aparece. ¿Esta el stack arrancado y healthy? (sh up.sh)" >&2
  exit 1
fi

apply_file() {
  f="$1"
  name="$(basename "$f")"
  count=$(printf "select count(*) from public.schema_migrations where name = '%s';" "$name" | psql)
  if [ "$count" = "1" ]; then
    echo "  = $name (ya aplicada)"
    return 0
  fi
  echo "  + $name"
  {
    echo "begin;"
    echo ""
    cat "$f"
    echo ""
    printf "insert into public.schema_migrations(name) values ('%s');\n" "$name"
    echo "commit;"
  } | psql
}

# Orden fijo: las migraciones dependen entre sí (schema.sql crea las tablas y
# el tipo que usan las demás, y delete_entry_rpc.sql necesita la cola). Los
# archivos que no estén en la lista se aplican al final, en orden alfabético.
ORDER="schema.sql pending_publish.sql pending_index.sql delete_queue.sql media_cleanup.sql entry_claims.sql entry_claim_rpc.sql delete_entry_rpc.sql entry_codigo.sql"

found=0
applied=" "
for name in $ORDER; do
  f="$MIGRATIONS_DIR/$name"
  [ -f "$f" ] || continue
  found=1
  applied="$applied$name "
  apply_file "$f"
done
for f in "$MIGRATIONS_DIR"/*.sql; do
  [ -f "$f" ] || continue
  name="$(basename "$f")"
  case "$applied" in
    *" $name "*) continue ;;
  esac
  found=1
  apply_file "$f"
done

if [ "$found" = "0" ]; then
  echo "No hay archivos .sql en $MIGRATIONS_DIR" >&2
  exit 1
fi

echo ""
echo "Migraciones aplicadas. Siguiente paso: sh create-admin.sh tu@correo.es TuClave1234"
