# Para el stack. Los datos (volúmenes) se conservan.
# Uso:  .\down.ps1            (para BORRAR también los datos:  .\down.ps1 -Purge)
param([switch]$Purge)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$args = @("compose", "-f", "supabase/docker-compose.yml", "-f", "docker-compose.app.yml",
          "--profile", "wordpress", "down")
if ($Purge) { $args += "-v" }

docker @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($Purge) {
  Write-Host "Detenido y datos BORRADOS. Para arrancar de nuevo: .\up.ps1"
} else {
  Write-Host "Detenido. Los datos se conservan; para arrancar de nuevo: .\up.ps1"
}
