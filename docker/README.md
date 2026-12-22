# Despliegue autoalojado (rama B)

Esta carpeta contiene todo lo necesario para llevar **Supabase + la web del
gestor** a un servidor propio con Docker (y, opcionalmente, un WordPress de
pruebas).

**Guía completa paso a paso:** [`../docs/GUIA-02-DOCKER.md`](../docs/GUIA-02-DOCKER.md)

## Comandos rápidos (desde esta carpeta)

```powershell
.\setup.ps1                    # 1. Descarga el stack oficial de Supabase + crea .env
# 2. Editar supabase\.env      (contraseñas y marca del municipio)
.\up.ps1                       # 3. Arrancar todo
.\apply-migrations.ps1         # 4. Crear las tablas
.\create-admin.ps1 -Email a@b.es -Password ClaveLarga123   # 5. Primer usuario
.\down.ps1                     # Parar (conserva datos)
.\down.ps1 -Purge              # Parar y BORRAR datos
```

En Mac/Linux: mismos nombres con `sh` (`sh setup.sh`, `sh up.sh`…).

`up.ps1 -WithWordPress` levanta además un WordPress de pruebas en el puerto
`WORDPRESS_PORT` (8081).

## Archivos

| Archivo | Para qué |
|---|---|
| `setup.ps1` / `setup.sh` | Descarga el stack oficial de Supabase (versión fijada) en `docker/supabase/` |
| `up.*` / `down.*` | Arrancar / parar todo |
| `apply-migrations.*` | Aplica los SQL de `supabase/migrations/` (idempotente) |
| `create-admin.*` | Crea el primer usuario del panel |
| `generate-keys.mjs` | Genera `JWT_SECRET` y claves para producción |
| `docker-compose.app.yml` | Servicios añadidos: `web` (+ `wordpress` con perfil) |
| `docker-entrypoint.sh` | Inyecta la configuración del municipio al arrancar la web |
| `nginx.conf` | Servidor web de la imagen |
| `.env.example` | Plantilla de configuración (la copia `setup.*` a `supabase/.env`) |

Los scripts `docker-compose` se invocan **desde esta carpeta** con los dos
archivos:

```powershell
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml ps
```

## Notas

- `docker/supabase/` es **descargable** (no está en Git): si desaparece,
  vuelve a ejecutar `setup.ps1`.
- La configuración del municipio vive en `docker/supabase/.env`; ver
  [`../docs/GUIA-04-CONFIGURAR-MARCA.md`](../docs/GUIA-04-CONFIGURAR-MARCA.md).
