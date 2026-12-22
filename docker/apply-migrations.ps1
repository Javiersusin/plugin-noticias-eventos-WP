# Aplica las migraciones SQL del repositorio (supabase/migrations) a la base
# de datos del contenedor. Idempotente: cada archivo solo se aplica una vez
# (lleva la cuenta en la tabla public.schema_migrations).
#
# Uso:  .\apply-migrations.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8

$RepoRoot = Split-Path $PSScriptRoot -Parent
$MigrationsDir = Join-Path $RepoRoot "supabase\migrations"

# ¿Está la base en marcha?
$running = docker ps --format "{{.Names}}" | Where-Object { $_ -eq "supabase-db" }
if (-not $running) {
  Write-Error "El contenedor supabase-db no esta en marcha. Ejecuta primero .\up.ps1"
  exit 1
}

function Invoke-Sql([string]$Sql) {
  $result = $Sql | docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A
  if ($LASTEXITCODE -ne 0) {
    throw "Error ejecutando SQL en la base de datos (mira el mensaje de arriba)."
  }
  return $result
}

# Espera a que storage-api haya creado sus tablas (storage.buckets) al arrancar.
Write-Host "Esperando a que el servicio storage este listo..."
$storageReady = $false
for ($i = 0; $i -lt 36; $i++) {
  $exists = (Invoke-Sql "select to_regclass('storage.buckets') is not null;").Trim()
  if ($exists -eq "t") { $storageReady = $true; break }
  Start-Sleep -Seconds 5
}
if (-not $storageReady) {
  Write-Error "storage.buckets no aparece. ¿Esta el stack arrancado y healthy? (.\up.ps1 y mira .\docker ps)"
  exit 1
}

$files = Get-ChildItem (Join-Path $MigrationsDir "*.sql")
if (-not $files) {
  Write-Error "No hay archivos .sql en $MigrationsDir"
  exit 1
}

# Orden fijo: las migraciones dependen entre sí (schema.sql crea las tablas y
# el tipo que usan las demás, y delete_entry_rpc.sql necesita la cola). Los
# archivos que no estén en la lista se aplican al final, en orden alfabético.
$order = @(
  "schema.sql",
  "pending_publish.sql",
  "pending_index.sql",
  "delete_queue.sql",
  "media_cleanup.sql",
  "entry_claims.sql",
  "entry_claim_rpc.sql",
  "delete_entry_rpc.sql"
)
$pending = @($files)
$ordered = @()
foreach ($n in $order) {
  $match = @($pending | Where-Object { $_.Name -eq $n })
  if ($match) {
    $ordered += $match
    $pending = @($pending | Where-Object { $_.Name -ne $n })
  }
}
$files = $ordered + @($pending | Sort-Object Name)

Write-Host "Aplicando migraciones a la base local..."
Invoke-Sql "create table if not exists public.schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);" | Out-Null

foreach ($f in $files) {
  $name = $f.Name -replace "'", "''"
  $count = (Invoke-Sql "select count(*) from public.schema_migrations where name = '$name';").Trim()
  if ($count -eq "1") {
    Write-Host "  = $name (ya aplicada)"
    continue
  }
  Write-Host "  + $name"
  $sql = Get-Content $f.FullName -Raw
  $tx = "begin;`n`n$sql`n`ninsert into public.schema_migrations(name) values ('$name');`ncommit;"
  try {
    Invoke-Sql $tx | Out-Null
  } catch {
    Write-Host ""
    Write-Warning "Fallo al aplicar $name."
    Write-Warning "Si la base ya estaba migrada a mano antes de usar este script, borra el"
    Write-Warning "contenedor y los volumenes (.\down.ps1 -Purge) y vuelve a empezar."
    throw
  }
}

Write-Host ""
Write-Host "Migraciones aplicadas. Siguiente paso: .\create-admin.ps1 -Email tu@correo.es -Password TuClave1234"
