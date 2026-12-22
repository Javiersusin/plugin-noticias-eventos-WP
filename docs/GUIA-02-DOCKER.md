# Guía 02 — Instalar la rama B: Docker autoalojado

> ¿No tienes servidor y prefieres la nube? Ve a [GUIA-01-SUPABASE.md](GUIA-01-SUPABASE.md).

---

## Paso 0 — Requisitos

| Requisito | Mínimo recomendado |
|---|---|
| Sistema operativo | Windows 10/11 64 bits, Mac, o Linux |
| RAM | 8 GB (16 GB si vas a tener también WordPress) |
| Disco libre | 15 GB |
| Conexión a Internet | Solo al principio (para descargar) |

---

## Paso 1 — Instalar Docker Desktop

1. Descarga: <https://www.docker.com/products/docker-desktop/>
2. Instala con los valores por defecto. Te pedirá reiniciar el PC: hazlo.
3. Abre Docker Desktop y espera a que diga **Engine running** (el ícono de la
   barra deja de girar).

Comprueba abriendo una terminal (Windows: tecla `Win` → escribe `terminal`):

```bash
docker --version
```

---

## Paso 2 — Descargar el proyecto y prepararlo

```bash
git clone -b openresource https://github.com/Javiersusin/plugin-noticias-eventos-WP.git gestor-municipal
cd gestor-municipal
```

Ahora ejecuta el script de preparación. **Descarga el stack oficial de Supabase
autoalojado** (las imágenes oficiales, en una versión fijada y probada: la
0.8.5) dentro de la carpeta `docker/supabase/`, y crea el archivo de
configuración.

```powershell
# Windows (PowerShell)
cd docker
.\setup.ps1
```

```bash
# Mac / Linux
cd docker
sh setup.sh
```

Al terminar verás algo como:

```
Descargando el stack oficial de Supabase (version fijada 0ee83da)...
  + docker-compose.yml
  + volumes/api/envoy/envoy.yaml
  ...
  + supabase\.env (copia de .env.example)
Listo. Siguientes pasos:
  1. Edita supabase\.env ...
  2. Arranca todo: .\up.ps1
```

> La carpeta `docker/supabase/` es **descargable**: si la borras, vuelve a
> ejecutar `setup.ps1` y se recupera.

---

## Paso 3 — Editar la configuración (`docker\supabase\.env`

Abre `docker\supabase\.env` con el Bloc de notas. Tiene dos bloques. Estas son
las líneas que **debes** tocar:

### Obligatorio

| Variable | Qué es | Ejemplo |
|---|---|---|
| `POSTGRES_PASSWORD` | Contraseña de la base de datos | `YoNoSeLaDeNadie2026` |
| `DASHBOARD_PASSWORD` | Clave del panel Studio (acceso en `http://localhost:8000`) | `OtraClaveLarga2026` |
| `JWT_SECRET` | Secreto para firmar los accesos (mínimo 32 caracteres) | ver abajo |

Si vas a exponer el sistema a Internet (no solo en local), genera claves
seguras de una vez:

```powershell
node generate-keys.mjs     # reescribe JWT_SECRET, ANON_KEY y SERVICE_ROLE_KEY
```

> Hazlo **antes** de arrancar por primera vez. Si cambias `JWT_SECRET` después,
> ejecuta el script y arranca de nuevo (`.\down.ps1` y `.\up.ps1`).

### El nombre y la marca de tu pueblo

| Variable | Qué controla | Ejemplo |
|---|---|---|
| `SITE_NAME` | Cabecera y pie | `Ayuntamiento de Arrés` |
| `SITE_SHORT_NAME` | Textos como "web municipal de …" | `Arrés` |
| `SITE_LOCATION` | Lema de la pantalla de acceso | `Arrés, Huesca` |
| `SITE_FOOTER` | Pie de página | `Ayuntamiento de Arrés` |
| `SITE_EMAIL` | Correo de ejemplo del acceso | `admin@arrés.es` |
| `NEWS_CATEGORIES` | Categorías: `Nombre:id` de WordPress | `Actualidad:5,Cultura:6` |
| `WORDPRESS_PUBLIC_URL` | URL de la web del pueblo | `https://arrés.es` |

Tabla completa: [GUIA-04-CONFIGURAR-MARCA.md](GUIA-04-CONFIGURAR-MARCA.md).

### Opcional

| Variable | Por defecto | Para qué |
|---|---|---|
| `WEB_PORT` | `8080` | Puerto de la web del panel |
| `WORDPRESS_PORT` | `8081` | Puerto del WordPress de pruebas |
| `SUPABASE_PUBLIC_URL` | `http://localhost:8000` | Dirección del API (cámbiala al poner dominio) |
| `SITE_URL` | `http://localhost:8080` | Dirección de la web del panel |

---

## Paso 4 — Arrancar todo

```powershell
.\up.ps1                      # Windows
sh up.sh                      # Mac / Linux

.\up.ps1 -WithWordPress       # si además quieres un WordPress de pruebas
```

La primera vez tarda varios minutos (descarga imágenes de varios GB).
Comprueba que todo está sano:

```powershell
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml ps
```

Todos los servicios deben aparecer **Up** o **healthy**.

### Qué se ha arrancado

| Servicio | Dirección | Qué es |
|---|---|---|
| **web** | <http://localhost:8080> | El panel del ayuntamiento ← **este es el tuyo** |
| **api-gw** | <http://localhost:8000> | Puerta de entrada del API (REST, Auth, Storage) |
| **studio** | <http://localhost:8000> | Panel de administración de Supabase. Pide usuario: `DASHBOARD_USERNAME` / clave: `DASHBOARD_PASSWORD` |
| **db** | (interno) | PostgreSQL con tus datos |
| **auth** | (interno) | Inicios de sesión (GoTrue) |
| **storage** | (interno) | Fotos de las noticias |
| **rest** | (interno) | API REST de la base de datos |
| **realtime, meta, imgproxy, supavisor, functions** | (interno) | Servicios auxiliares del stack oficial |
| **wordpress** *(solo con `-WithWordPress`)* | <http://localhost:8081> | WordPress de pruebas |

---

## Paso 5 — Crear las tablas (migraciones)

```powershell
.\apply-migrations.ps1        # Windows
sh apply-migrations.sh        # Mac / Linux
```

El script:

1. Espera a que el servicio `storage` haya creado sus tablas (si ejecutas esto
   justo después de `up.ps1`, simplemente espera).
2. Ejecuta los archivos de `supabase/migrations/` **en orden** (el orden
   fijo está en el propio script: `schema.sql` va primero porque las demás
   dependen de sus tablas y de su tipo).
3. Lleva la cuenta en la tabla `schema_migrations`: puedes ejecutarlo las veces
   que quieras, cada archivo solo se aplica una vez.

Salida esperada:

```
Esperando a que el servicio storage este listo...
Aplicando migraciones a la base local...
  + schema.sql
  + pending_publish.sql
  + pending_index.sql
  + delete_queue.sql
  + media_cleanup.sql
  + entry_claims.sql
  + entry_claim_rpc.sql
  + delete_entry_rpc.sql
  + entry_codigo.sql

Migraciones aplicadas.
```

---

## Paso 6 — Crear el primer usuario

```powershell
.\create-admin.ps1 -Email admin@tupueblo.es -Password TuClave1234
```

```bash
sh create-admin.sh admin@tupueblo.es TuClave1234
```

La clave debe tener **10 caracteres o más**. El usuario queda confirmado
(no hay que validar ningún correo).

---

## Paso 7 — Entrar en el panel

1. Abre <http://localhost:8080>.
2. Entra con el correo y la clave del paso anterior.
3. Crea una noticia con foto y pulsa **Publicar**: verás el estado
   *En cola de publicación*.

---

## Paso 8 — Conectar con WordPress

### Opción A — WordPress de pruebas incluido (para aprender)

```powershell
.\up.ps1 -WithWordPress
```

1. Abre <http://localhost:8081> y termina la instalación de WordPress
   (idioma, título, usuario y clave **del propio WordPress** — guárdalos).
2. Instala el plugin siguiendo
   [GUIA-03-PLUGIN-WORDPRESS.md](GUIA-03-PLUGIN-WORDPRESS.md).
   En los ajustes del plugin:
   - **Supabase URL:** `http://localhost:8000`
   - **service_role key:** la línea `SERVICE_ROLE_KEY` de `supabase\.env`
3. En el panel del gestor, publica la noticia. En 1-2 minutos aparecerá en
   `http://localhost:8081` (o pulsa **Ejecutar ahora** en los ajustes del
   plugin).

### Opción B — La web municipal real

La web del pueblo puede estar en su hosting de siempre (cPanel, SiteGround…),
no hace falta migrarla. Solo instala ahí el plugin:
[GUIA-03-PLUGIN-WORDPRESS.md](GUIA-03-PLUGIN-WORDPRESS.md).

Y recuerda cambiar en `supabase\.env`:

```env
WORDPRESS_PUBLIC_URL=https://la-web-del-pueblo.es
```

---

## Uso diario: parar, reiniciar, borrar

```powershell
.\down.ps1            # parar (conserva los datos)
.\down.ps1 -Purge     # parar Y BORRAR todos los datos (¡cuidado!)
.\up.ps1              # arrancar de nuevo
```

```bash
sh down.sh            # parar
sh down.sh --purge    # borrar datos
sh up.sh              # arrancar
```

### Copias de seguridad (muy importante)

Los datos viven en la carpeta `docker/supabase/volumes/db/data`. La forma
más cómoda de copiarlos:

```powershell
docker exec supabase-db pg_dump -U postgres postgres > copia-$(Get-Date -Format yyyy-MM-dd).sql
```

Hazlo al menos una vez por semana y guarda el archivo **fuera del servidor**.

### Actualizar el stack oficial

```powershell
.\setup.ps1 -Force                        # bajar de nuevo los archivos oficiales
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml pull
docker compose -f supabase/docker-compose.yml -f docker-compose.app.yml up -d
```

---

## Ponerlo en producción con dominio propio

Estos son los pasos cuando el sistema salga de tu PC y vaya a un servidor con
dominio (p. ej. `panel.arrés.es` y `api.arrés.es`).

1. **Edita `docker/supabase/.env`:**

   ```env
   SUPABASE_PUBLIC_URL=https://api.tudominio.es
   API_EXTERNAL_URL=https://api.tudominio.es/auth/v1
   SITE_URL=https://panel.tudominio.es
   WORDPRESS_PUBLIC_URL=https://tudominio.es
   PROXY_DOMAIN=api.tudominio.es
   ```

   Y cambia **todas** las contraseñas (`POSTGRES_PASSWORD`, `DASHBOARD_*`,
   `JWT_SECRET` con `node generate-keys.mjs`).

2. **Arranca con HTTPS** usando el archivo oficial de Caddy que ya descargó
   `setup.ps1`:

   ```powershell
   docker compose -f supabase/docker-compose.yml -f supabase/docker-compose.caddy.yml -f docker-compose.app.yml up -d --build
   ```

   Caddy pide automáticamente certificado TLS (puertos 80/443) y protege el
   panel Studio con la clave de `DASHBOARD_PASSWORD`.

3. **Apunta la web del panel al API correcto:** en `docker-compose.app.yml` el
   valor de `VITE_SUPABASE_URL` sale de `SUPABASE_PUBLIC_URL`, así que con el
   paso 1 ya queda bien. Vuelve a `up.ps1` (reconstruye la imagen).

4. **Abrir puertos en el servidor/firewall:** 80, 443 y el puerto de la web
   (`WEB_PORT`). **No expongas** 5432 ni 6543 a Internet.

5. **Backups automáticos:** programa el `pg_dump` del apartado anterior con
   el programador de tareas del servidor.

---

## Notas de recursos

- El stack completo usa unos **2-3 GB de RAM** en reposo.
- Si tienes poca RAM, puedes desactivar servicios que no usas editando
  `docker/supabase/docker-compose.yml` (por ejemplo `studio`, `realtime` o
  `supavisor`), pero hazlo solo si sabes lo que haces: `docker compose ps`
  debe seguir todo en verde.
- Toda la configuración está en **un solo archivo**: `docker/supabase/.env`.

## Siguientes pasos

- [GUIA-03-PLUGIN-WORDPRESS.md](GUIA-03-PLUGIN-WORDPRESS.md) — el plugin.
- [GUIA-04-CONFIGURAR-MARCA.md](GUIA-04-CONFIGURAR-MARCA.md) — cambiar el pueblo.
- [GUIA-05-SOLUCIONAR-PROBLEMAS.md](GUIA-05-SOLUCIONAR-PROBLEMAS.md) — errores.
