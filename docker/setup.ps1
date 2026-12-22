# Descarga el stack oficial de Supabase autoalojado en docker/supabase/.
# Idempotente: si los archivos ya existen, no los vuelve a bajar (usa -Force).
#
# Uso:  .\setup.ps1          (o  .\setup.ps1 -Force  para re-descargar)
param([switch]$Force)

$ErrorActionPreference = "Stop"

# Versión oficial fijada: Supabase self-hosted 0.8.5 (2026-11-23).
# Cambiar este valor "des-actualiza" el stack: revisa la guía antes de hacerlo.
$Pin = "0ee83da5e5c5c406747ffc35d293c81c144ba61f"
$Base = "https://raw.githubusercontent.com/supabase/supabase/$Pin/docker"
$Root = $PSScriptRoot
$Target = Join-Path $Root "supabase"
$RepoRoot = Split-Path $Root -Parent

# Archivos que necesita docker/supabase/docker-compose.yml (montajes y gateway).
$Files = @(
  "docker-compose.yml",
  # Producción con HTTPS (opcional, se usa en GUIA-02 paso de dominio)
  "docker-compose.caddy.yml",
  "volumes/proxy/caddy/Caddyfile",
  "volumes/api/envoy/envoy.yaml",
  "volumes/api/envoy/cds.yaml",
  "volumes/api/envoy/lds.template.yaml",
  "volumes/api/envoy/docker-entrypoint.sh",
  "volumes/db/realtime.sql",
  "volumes/db/webhooks.sql",
  "volumes/db/roles.sql",
  "volumes/db/jwt.sql",
  "volumes/db/_supabase.sql",
  "volumes/db/logs.sql",
  "volumes/db/pooler.sql",
  "volumes/realtime/docker-entrypoint.sh",
  "volumes/pooler/pooler.exs",
  "volumes/functions/deno.jsonc",
  "volumes/functions/main/index.ts",
  "volumes/functions/main/memory-pressure.ts"
)

Write-Host "Descargando el stack oficial de Supabase (version fijada $($Pin.Substring(0,7)))..."
New-Item -ItemType Directory -Force -Path $Target | Out-Null

$failures = @()
foreach ($rel in $Files) {
  $dest = Join-Path $Target ($rel -replace '/', [IO.Path]::DirectorySeparatorChar)
  $dir = Split-Path $dest -Parent
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  if ((Test-Path $dest) -and -not $Force) {
    Write-Host "  = $rel (ya existe)"
    continue
  }
  try {
    Invoke-WebRequest -Uri "$Base/$rel" -OutFile $dest -UseBasicParsing -TimeoutSec 60
    Write-Host "  + $rel"
  } catch {
    $failures += $rel
    Write-Warning "  ! No se pudo descargar $rel -> $($_.Exception.Message)"
  }
}

# Archivo de configuración .env (si no existe, se crea desde la plantilla).
$envFile = Join-Path $Target ".env"
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $Root ".env.example") $envFile
  Write-Host "  + supabase\.env (copia de .env.example)"
}

# La función Edge opcional se sirve desde este volumen.
$fnSrc = Join-Path $RepoRoot "supabase\functions\publish-to-wordpress"
$fnDst = Join-Path $Target "volumes\functions\publish-to-wordpress"
if (Test-Path $fnSrc) {
  New-Item -ItemType Directory -Force -Path $fnDst | Out-Null
  Copy-Item (Join-Path $fnSrc "*") $fnDst -Recurse -Force
  Write-Host
}

Write-Host ""
if ($failures.Count -gt 0) {
  Write-Warning "Descargas fallidas: $($failures -join ', '). Revisa tu conexion y vuelve a ejecutar .\setup.ps1"
  exit 1
}

Write-Host "Listo. Siguientes pasos:"
Write-Host "  1. Edita supabase\.env y cambia los valores marcados con el signo de alerta"
Write-Host "     (si cambias JWT_SECRET, ejecuta: node generate-keys.mjs)"
Write-Host "  2. Arranca todo: .\up.ps1"
