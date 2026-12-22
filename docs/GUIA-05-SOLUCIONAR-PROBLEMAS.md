# Guía 05 — Solucionar problemas (errores frecuentes)

Guía de bolsillo: busca tu síntoma en la tabla y sigue el apartado.

**Regla de oro para pedir ayuda:** copia el mensaje de error **completo**,
dinos en qué paso de qué guía estabas y pega el resultado de:

```bash
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml ps   # rama B
```

---

## 1. Instalación y arranque

### `pnpm` no se reconoce / `corepack` no existe

```text
'pnpm' is not recognized as an internal or external command
```

- Instala **Node.js 22** desde <https://nodejs.org> (versión LTS) y vuelve a
  abrir la terminal (se cierra y se abre).
- Activa pnpm: `corepack enable` (o instálalo: `npm install -g pnpm`).
- Comprueba: `node --version` y `pnpm --version`.

### Docker no arranca / error del motor

```text
error during connect: open //./pipe/dockerDesktopLinuxEngine
```

Docker Desktop está apagado o no ha terminado de arrancar:

1. Abre **Docker Desktop** y espera a que diga *Engine running*.
2. Si sigue igual: reinicia el PC y ábrelo de nuevo.
3. En Windows, comprueba que **WSL2** está instalado y actualizado:
   `wsl --update` en una terminal como administrador.

### El puerto ya está ocupado

```text
Bind for 0.0.0.0:8080 failed: port is already allocated
```

Algo más usa ese puerto. Cambia el puerto en `docker/supabase/.env`:

```env
WEB_PORT=8090          # en vez de 8080
```

y reinicia: `.down.ps1` (o `sh down.sh`) y `.up.ps1`.

También pueden ocupar puertos: `API_GW_HTTP_PORT` (8000) y
`SUPAVISOR_PORT` (5432, suele ser otra base de datos de PostgreSQL).

### `setup.ps1` falla al descargar

- Revisa que haya internet y **antivirus/firewall** no bloqueen la descarga
  de GitHub.
- Puedes repetirlo tantas veces como quieras: **no borra lo ya descargado**.
- Si un archivo quedó a medias, ejecuta con `-Force`:

  ```powershell
  .\setup.ps1 -Force
  ```

### Los servicios no quedan en verde

```bash
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml ps
```

- **Un servicio `unhealthy`:** espera 1-2 minutos (la primera vez cargan
  mucho). Si no pasa, mira sus logs:

  ```bash
  docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml logs --tail=50 db
  ```

- **`docker compose` no reconoce los archivos:** ejecuta el comando **desde
  la carpeta `docker/`** (los `-f` son rutas relativas a donde estás).

### La app de pruebas funciona pero no la imagen de Docker

```bash
docker build -t gestor-web-test .
docker run --rm -p 18080:80 gestor-web-test
```

Abre <http://localhost:18080>. Si el build falla con
`ERR_PNPM_OUTDATED_LOCKFILE`, el `pnpm-lock.yaml` no coincide con
`package.json`: ejecuta `pnpm install` en local y vuelve a construir.

---

## 2. La base de datos (rama B)

### Error en las migraciones: `storage.buckets` / `permission denied`

```text
ERROR: relation "storage.buckets" does not exist
```

El script ya **espera** a que el servicio `storage` cree sus tablas, pero si
cancelaste a mitad, vuelve a lanzarlo:

```powershell
.\apply-migrations.ps1
```

Si insiste, comprueba que todo esté sano (apartado anterior) y que `storage`
arranque: `docker compose … logs storage`.

### `create-admin.ps1` responde 400

- La clave debe tener **10 caracteres o más**.
- El correo no puede repetirse. Usa otro o borra el anterior desde
  <http://localhost:8000> (Studio, con `DASHBOARD_USERNAME`/`DASHBOARD_PASSWORD`).

### No puedo entrar al panel / login falla

| Síntoma | Causa | Solución |
|---|---|---|
| "Missing Supabase configuration" (o similar en rojo) | Falta `.env` o no se ha recargado | Rama A: revisa `.env` y reinicia `pnpm dev`. Rama B: revisa `docker/supabase/.env` y reinicia el contenedor `web` |
| Credenciales inválidas | Clave mal escrita | Reinicia la clave desde Studio → Authentication → Users |
| El usuario no existe | No se creó | `create-admin.ps1` o Dashboard → Authentication → Users → Add user (marca **Auto Confirm**) |
| 404 / no conecta | URL de Supabase incorrecta | Comprueba `VITE_SUPABASE_URL` / `SUPABASE_PUBLIC_URL` |

**Rama A comprobación rápida:** abre
`https://TU-PROYECTO.supabase.co/rest/v1/` en el navegador: si ves algo de
JSON (o un error de permisos), el proyecto está bien; si "no se puede
conectar", la URL está mal.

**Rama B:** abre <http://localhost:8000/rest/v1/> (debería responder algo de
PostgREST).

### No entro al Studio (puerto 8000)

Studio está en la **raíz** de `http://localhost:8000` y pide usuario y
contraseña HTTP (`DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` del `.env`).
Si no los recuerdas, cambia `DASHBOARD_PASSWORD` en el `.env` y reinicia.

---

## 3. Fotos

| Síntoma | Causa | Solución |
|---|---|---|
| No sube imágenes | Falta la migración 1 (crea el bucket) | Ejecuta `apply-migrations.ps1` (B) o el SQL 1 en Supabase (A) |
| "Demasiado grande" | Límite de 50 MB | Comprimir la foto antes de subirla |
| Error 401/403 al subir | RLS / permisos del bucket | Repite la migración 1 (política `entry-media`) |
| Aparecen rotas en el artículo | URL pública cambiada | Volver a publicar la entrada; en B, revisa `SUPABASE_PUBLIC_URL` |

---

## 4. La publicación no funciona

Haz esta lista, en orden:

1. **¿El estado de la entrada es "En cola de publicación"?**
   Si sigue en *Borrador*, pulsa **Publicar** en el panel.
2. **¿El plugin está activo?** → Plugins de WordPress.
3. **¿Está bien configurado?** → Ajustes → Puente de Publicación (URL sin
   barra final, **service_role** key, no la anon).
4. **¿Hay conexión?** → la propia página de ajustes muestra el resultado de
   la última comprobación.
5. Pulsa **Ejecutar ahora** en los ajustes del plugin.
6. **Mira los logs** del plugin (prefijo `FagoBridge`) en
   `wp-content/debug.log` — cómo activarlo está en
   [GUIA-03-PLUGIN-WORDPRESS.md](GUIA-03-PLUGIN-WORDPRESS.md#8-diagnóstico-de-problemas).
7. **Comprueba las migraciones** en la base del Supabase (tabla `entries`
   debe existir y tener las columnas `wp_post_id` y `claimed_at`).

Errores típicos:

| Mensaje | Significado | Acción |
|---|---|---|
| `401` / `permission denied` | Clave equivocada o de otro proyecto | Copiar de nuevo la `service_role` |
| `404` / tabla no existe | Faltan migraciones | Aplicar las 9 en orden |
| `column claimed_at does not exist` | Falta la migración 6 o 7 | Aplicar `entry_claims.sql` y `entry_claim_rpc.sql` |
| *Ejecutar ahora* devuelve `omitidas: 1` | Otra ejecución tiene esa entrada reclamada (o acaba de caducar) | Normal: se publica en el siguiente intento (el reclamo caduca a los 5 minutos) |
| Nada sale ni con *Ejecutar ahora* | PHP con error fatal | `debug.log` (WP_DEBUG) |
| Sale sin categoría | Nombre no coincide | Ver `VITE_NEWS_CATEGORIES` (el plugin la crea sola si falta) |
| El evento sale como noticia | Falta el CPT `lsvr_event` | Instalar LSVR Events o cambiar el tipo en ajustes del plugin |

### El panel dice "publicado" pero no aparece en la web

- WordPress puede estar en **modo mantenimiento** o con **caché agresiva**
  (plugins de caché): purga la caché y recarga.
- Comprueba que la entrada está en **Entradas** de WordPress con el estado
  correcto y publicada.
- Comprueba la **categoría**: a veces el artículo está en una categoría que
  la web no muestra en portada.

---

## 5. Pruebas (tests)

```bash
pnpm test:unit      # siempre funcionan (sin base de datos)
pnpm test           # incluye integración/aceptación
```

- Las de **integración** y **aceptación** necesitan Supabase local
  (`pnpm db:start`). Si no está levantado, **se omiten**, no fallan.
- `pnpm typecheck` debe terminar sin errores; si marca algo, revisa el
  archivo indicado antes de tirar código.

---

## 6. Errores de texto raros (acentos y eñes descompuestos)

Si un archivo PHP o SQL muestra `Ã©`, `â€œ` o caracteres sueltos, es un
problema de codificación (el archivo se guardó con la codificación equivocada).

- **No editar a ciegas:** primero abre el archivo y comprueba que se lee
  bien. El plugin `fago-bridge.php` de este repositorio está verificado en
  UTF-8 sin BOM.
- Guarda siempre los `.php` y `.sql` en **UTF-8**.
- Si al copiar por FTP se rompe, usa un editor que permita elegir la
  codificación (VS Code, Notepad++).

---

## 7. Dónde mirar los logs

| Qué | Cómo |
|---|---|
| Servicios de Docker (rama B) | `docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml logs -f --tail=100` |
| Un servicio concreto | añade el nombre: `… logs db`, `… logs storage` |
| Contenedor de la web | `docker logs gestor-web` (o el nombre en `docker ps`) |
| WordPress (contenedor de pruebas) | `docker logs supabase-wordpress` |
| Errores del plugin | `wp-content/debug.log` (activar `WP_DEBUG_LOG`) |
| Errores de la app en navegador | F12 → pestaña **Console** / **Network** |

---

## 8. Comandos que casi siempre hacen falta

```powershell
# Rama B — ejecutar SIEMPRE desde la carpeta docker/
.\setup.ps1                 # (re)descargar el stack oficial
.\up.ps1                    # arrancar (-WithWordPress para WP de pruebas)
.\down.ps1                  # parar (conserva datos)
.\apply-migrations.ps1      # aplicar/verificar migraciones
.\create-admin.ps1 -Email a@b.es -Password ClaveLarga123
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml ps
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml logs --tail=50
```

```bash
# Rama A
pnpm install
pnpm dev                    # http://localhost:8443
pnpm build                  # compilar dist/
pnpm typecheck
pnpm test:unit
```

---

## 9. Si nada funciona

1. **No borres datos sin copia.** Si vas a reiniciar de cero en la rama B,
   haz antes un `pg_dump` (ver GUIA-02 → Copias de seguridad).
2. Vuelve al paso anterior de la guía y comprueba la salida.
3. Revisa esta misma guía por el mensaje de error exacto.
4. Pide ayuda incluyendo: guía + paso, comando ejecutado, mensaje completo
   y `docker compose … ps`.
