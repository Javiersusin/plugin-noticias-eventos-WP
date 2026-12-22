# Guía 01 — Instalar la rama A: Supabase en la nube (desde cero)

Con esta guía tendrás el panel funcionando en tu PC y publicando en la web
municipal. No hace experiencia previa: cada paso está explicado.

**Duración estimada:** 45-60 minutos la primera vez.

> ¿Prefieres tenerlo todo en tu propio servidor sin depender de supabase.com?
> Ve a [GUIA-02-DOCKER.md](GUIA-02-DOCKER.md).

---

## Qué vas a conseguir

1. Una base de datos en la nube (Supabase) con las tablas del sistema.
2. El panel web funcionando en tu ordenador.
3. El plugin de WordPress instalado en la web del pueblo.
4. Una noticia de prueba publicada automáticamente.

---

## Paso 0 — Instalar los programas básicos

Necesitas dos programas:

1. **Node.js versión 22** (incluye `pnpm`, que se usa para instalar las
   dependencias del proyecto).
   - Descarga: <https://nodejs.org> → botón LTS → instalar con "Siguiente".
   - Comprueba abriendo una terminal (Windows: tecla `Win` y escribe `terminal`;
   Mac: aplicaciones → Terminal) y escribiendo:
     ```bash
     node --version
     ```
     Debe aparecer algo como `v22.x.x`.

2. **Git** (para descargar el código).
   - Descarga: <https://git-scm.com/download> → instalar con valores por defecto.
   - Comprueba: `git --version`.

Si prefieres, puedes descargar el proyecto como ZIP desde GitHub (botón
**Code → Download ZIP**) y descomprimirlo; en ese caso no necesitas Git.

---

## Paso 1 — Descargar el proyecto

Abre la terminal en la carpeta donde quieras trabajar (por ejemplo el
Escritorio) y ejecuta:

```bash
git clone -b openresource https://github.com/Javiersusin/plugin-noticias-eventos-WP.git gestor-municipal
cd gestor-municipal
```

Activa `pnpm` (viene con Node, solo hay que habilitarlo una vez):

```bash
corepack enable
```

Instala las dependencias (solo la primera vez tarda un par de minutos):

```bash
pnpm install
```

---

## Paso 2 — Crear la cuenta y el proyecto en Supabase

1. Entra en <https://supabase.com> y crea una cuenta gratuita.
2. Pulsa **New project** (Nuevo proyecto).
3. Rellena:
   - **Name:** el nombre del pueblo (p. ej. `gestor-arrés`).
   - **Database Password:** una contraseña larga. **Guárdala**: no podrás
     verla después (no la necesitas para el día a día, pero anótala).
   - **Region:** `Europe (Frankfurt)` o la más cercana.
4. Espera 1-2 minutos a que el proyecto termine de crearse.

### Obtener las dos claves que necesitas

En el panel de tu proyecto:

1. **Project Settings → API** (en versiones nuevas: **Project Settings → Data API**).
2. Copia dos valores:
   - **Project URL** → esto es `VITE_SUPABASE_URL`.
   - **anon / public** key (o **Publishable key**) → esto es
     `VITE_SUPABASE_ANON_KEY`.
3. Deja también a mano la **service_role** key (está en la misma página).
   Es una clave **superpoderosa**: solo va en el plugin de WordPress o en los
   secretos de la Edge Function, **nunca** en el código de la web ni en .env.

---

## Paso 3 — Configurar el proyecto (archivo `.env`)

En la raíz del proyecto hay un archivo de ejemplo. Cópialo:

```bash
# Windows
copy .env.example .env
# Mac / Linux
cp .env.example .env
```

Abre `.env` con el Bloc de notas (Windows) o TextEdit (Mac) y rellena:

```env
VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
VITE_WORDPRESS_URL=https://la-web-del-pueblo.es
```

> El archivo `.env` **nunca se sube a Git** (está en `.gitignore`). Contiene
> secretos: no lo compartas.

El resto de variables son opcionales: si no las tocas, el sistema se ve con la
marca por defecto. Para cambiar el nombre del pueblo, mira
[GUIA-04-CONFIGURAR-MARCA.md](GUIA-04-CONFIGURAR-MARCA.md).

---

## Paso 4 — Crear las tablas de la base de datos

El proyecto incluye 9 scripts SQL en la carpeta `supabase/migrations/`.
Hay que ejecutarlos **en este orden**:

| # | Archivo | Qué hace |
|---|---|---|
| 1 | `schema.sql` | Tablas `entries` (clave `codigo` con formato `NOT-AAAA-NNNN` / `EVE-AAAA-NNNN`), `wp_media_map`, permisos y políticas de seguridad. También crea el bucket de fotos `entry-media`. |
| 2 | `pending_publish.sql` | Estado `pending_publish` y su marca de tiempo. |
| 3 | `pending_index.sql` | Índice para que el plugin encuentre rápido lo pendiente. |
| 4 | `delete_queue.sql` | Cola `wp_delete_queue` para borrar artículos en WordPress (clave: `wp_post_id`). |
| 5 | `media_cleanup.sql` | Política para borrar fotos del bucket. |
| 6 | `entry_claims.sql` | Columna `claimed_at`: reclamo de publicación de una entrada. |
| 7 | `entry_claim_rpc.sql` | Función `claim_entry` (reclamo atómico) que usa el plugin y la Edge Function. |
| 8 | `delete_entry_rpc.sql` | Función `delete_entry_with_queue` (encolar borrado + borrar la entrada en una sola transacción). |
| 9 | `entry_codigo.sql` | Migración para bases ya creadas: pasa de `id uuid` a `codigo` en `entries`, deja `wp_post_id` como clave de la cola y actualiza las RPC. En una base nueva no hace cambios (es idempotente). |

> Este es el mismo orden que usan los scripts de `docker/`. Si añades un
> archivo nuevo, apúntalo también ahí (o irá al final, en orden alfabético).

### Opción más fácil: pegarlos en el SQL Editor

1. En Supabase: **SQL Editor → New query**.
2. Abre el primer archivo con el Bloc de notas, copia **todo** su contenido,
   pégalo en el editor y pulsa **Run** (▶).
3. Repite con los demás archivos, **respetando el orden**.
4. Si todo va bien verás `Success. No rows returned`.

### Opción alternativa: desde la terminal (CLI de Supabase)

```bash
supabase login
supabase link --project-ref xxxxxxxx   # el ID del proyecto (URL de la nube)
supabase db push
```

> **No hace falta crear el bucket de fotos a mano**: el primer script ya lo
> crea (`entry-media`).

---

## Paso 5 — Crear el primer usuario (el que entrará al panel)

El panel solo tiene **inicio de sesión**, no registro público (cualquiera que
tenga el enlace no puede entrar).

1. En Supabase: **Authentication → Users → Add user**.
2. Rellena **Email** y **Password** (mínimo 10 caracteres).
3. Marca **Auto Confirm** (para no depender del correo).
4. **Add user**.

> ¿Quieres que varios editores entren? Crea un usuario por persona desde el
> mismo sitio.

**Si alguien no puede entrar** porque no recuerda la clave: en
**Authentication → Users**, busca el usuario y usa **Reset password**, o borra
y vuelve a crearlo.

---

## Paso 6 — Arrancar el panel en local

```bash
pnpm dev
```

Abre <http://localhost:8443> en el navegador y entra con el usuario del
Paso 5.

Comprueba el ciclo completo:

1. **+ Nueva noticia** → título, descripción, foto → **Guardar**.
2. La entrada aparece como **Borrador**.
3. Pulsa **Publicar** → pasa a **En cola de publicación**.

La parte de WordPress se configura en el
[Paso 7](#paso-7--instalar-el-plugin-de-wordpress).

---

## Paso 7 — Instalar el plugin de WordPress

Sigue la guía completa: **[GUIA-03-PLUGIN-WORDPRESS.md](GUIA-03-PLUGIN-WORDPRESS.md)**.

Resumen:

1. Subir el archivo `fago-bridge.zip` a WordPress (**Plugins → Añadir nuevo →
   Subir plugin**).
2. Activar.
3. **Ajustes → Puente de Publicación**: pegar la Project URL de Supabase y la
   **service_role** key.
4. Volver al panel y pulsar **Publicar** en la entrada creada en el Paso 6.

Si el plugin está bien, en 1-2 minutos el artículo aparece en la web (o
pulsa **Ejecutar ahora** en los ajustes del plugin para que salga al instante).

---

## Paso 8 — Compilar y publicar la web

Cuando el panel funcione a tu gusto:

```bash
pnpm build
```

Se genera la carpeta `dist/`: son archivos estáticos que puedes subir a
cualquier hosting (Netlify, Vercel, la carpeta `public_html` de un hosting
convencional…).

**Importante:** las variables `VITE_*` del `.env` se incrustan **al compilar**.
Si cambias alguna, vuelve a ejecutar `pnpm build` y sube de nuevo `dist/`.

Ejemplo con Netlify (gratis para empezar):

1. Crea la cuenta, **Add new site → Import an existing project**.
2. En **Environment variables** añade `VITE_SUPABASE_URL`,
   `VITE_SUPABASE_ANON_KEY` y `VITE_WORDPRESS_URL`.
3. Build command: `pnpm build` · Publish directory: `dist`.
4. **Deploy**.

---

## Variantes y buenas prácticas

### Desarrollar sin tocar la nube: Supabase local

Si tienes Docker instalado, puedes levantar una base de datos **local** para
probar sin gastar cuota:

```bash
pnpm db:start     # arranca Supabase local (primera vez: descarga imágenes)
pnpm db:reset     # deja la base como nueva
pnpm db:stop
```

Los puertos de este repositorio son `54421` (API), `54422` (base),
`54423` (Studio). Después apunta `.env` a esas direcciones:

```env
VITE_SUPABASE_URL=http://127.0.0.1:54421
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0
```

Las migraciones se aplican solas con `pnpm db reset`.

### Seguridad (léelo aunque te parezca técnico)

- **anon key:** va en la web. Solo puede leer lo que las políticas RLS
  permiten. No es un problema si alguien la ve.
- **service_role key:** es la **contraseña maestra** de la base. Solo en el
  plugin de WordPress o en secretos de Supabase. Si se filtra, gira la clave en
  **Project Settings → API → Rotate keys**.
- El `.env` no se sube a Git (ya está configurado así).
- La web del gestor se publica con `noindex` para que Google no la indexe.

### Pasos siguientes

- Cambiar nombre y categorías: [GUIA-04-CONFIGURAR-MARCA.md](GUIA-04-CONFIGURAR-MARCA.md)
- Algo no funciona: [GUIA-05-SOLUCIONAR-PROBLEMAS.md](GUIA-05-SOLUCIONAR-PROBLEMAS.md)
