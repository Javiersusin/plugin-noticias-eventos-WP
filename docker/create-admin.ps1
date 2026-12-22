# Crea el primer usuario administrador del gestor en Supabase (Auth/GoTrue).
# Uso:  .\create-admin.ps1 -Email admin@tupueblo.es -Password TuClave1234
param(
  [Parameter(Mandatory = $true)][string]$Email,
  [Parameter(Mandatory = $true)][string]$Password
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if ($Password.Length -lt 10) {
  Write-Error "La contrasena debe tener al menos 10 caracteres."
  exit 1
}

$envPath = "supabase\.env"
if (-not (Test-Path $envPath)) {
  Write-Error "No existe supabase\.env. Ejecuta primero .\setup.ps1"
  exit 1
}

# Lee SERVICE_ROLE_KEY y API_GW_HTTP_PORT del .env
$vars = @{}
Get-Content $envPath | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') { $vars[$matches[1]] = $matches[2] }
}
$serviceKey = $vars["SERVICE_ROLE_KEY"]
$port = if ($vars["API_GW_HTTP_PORT"]) { $vars["API_GW_HTTP_PORT"] } else { "8000" }

if (-not $serviceKey) {
  Write-Error "No se encontro SERVICE_ROLE_KEY en $envPath"
  exit 1
}

$url = "http://localhost:$port/auth/v1/admin/users"
$body = @{ email = $Email; password = $Password; email_confirm = $true } | ConvertTo-Json

try {
  $r = Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" `
    -Headers @{ apikey = $serviceKey; Authorization = "Bearer $serviceKey" } -Body $body
  Write-Host "Usuario creado: $($r.email)"
  Write-Host "Ya puedes entrar en la web del gestor con esas credenciales."
} catch {
  $msg = $_.Exception.Message
  if ($msg -match "already registered|user_already_exists") {
    Write-Host "Ese usuario ya existia: $($Email)"
  } else {
    Write-Error "No se pudo crear el usuario. ¿Esta el stack arrancado (.\up.ps1)? Detalle: $msg"
    exit 1
  }
}
