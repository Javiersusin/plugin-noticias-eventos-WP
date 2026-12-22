# Arranca todo: Supabase autoalojado + web del gestor.
# Uso:  .\up.ps1            (con WordPress de pruebas:  .\up.ps1 -WithWordPress)
param([switch]$WithWordPress)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path "supabase\docker-compose.yml")) {
  Write-Error "No existe supabase\docker-compose.yml. Ejecuta primero .\setup.ps1"
  exit 1
}
if (-not (Test-Path "supabase\.env")) {
  Copy-Item ".env.example" "supabase\.env"
  Write-Host "Creado supabase\.env desde la plantilla."
  Write-Host "Edita ese archivo (contrasenas y nombre del municipio) y vuelve a ejecutar .\up.ps1"
  exit 0
}

$compose = @("compose", "-f", "supabase/docker-compose.yml", "-f", "docker-compose.app.yml")
if ($WithWordPress) { $compose += @("--profile", "wordpress") }

docker @compose up -d --build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "Arrancado. URLs utiles:"
Write-Host "  Web del gestor : http://localhost:8080   (WEB_PORT en supabase\.env)"
Write-Host "  API Supabase   : http://localhost:8000   (/rest/v1, /auth/v1, /storage/v1)"
Write-Host "  Studio (panel) : http://localhost:8000   (DASHBOARD_USERNAME / DASHBOARD_PASSWORD)"
if ($WithWordPress) { Write-Host "  WordPress      : http://localhost:8081  (WORDPRESS_PORT)" }
Write-Host ""
Write-Host "Siguiente paso (solo la primera vez): .\apply-migrations.ps1"
