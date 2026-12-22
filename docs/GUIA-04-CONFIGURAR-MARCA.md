# Guía 04 — Configurar el sistema para otro municipio

Todo lo que en el sistema dice "Fago" (nombre, lema, categorías, URL de la
web…) es una **variable**, no código. Con cambiar unos textos el mismo sistema
sirve para cualquier pueblo, sin duplicar el proyecto ni hacer "forks".

> De fábrica todo está configurado para el **Ayuntamiento de Fago**: si no
> tocas nada, el sistema se ve exactamente como siempre.

---

## 1. Dónde se cambia cada cosa

| Dónde estés | Archivo | ¿Hay que recompilar? |
|---|---|---|
| **Rama A** (Supabase nube) | `.env` en la raíz del proyecto | **Sí**: `pnpm build` |
| **Rama B** (Docker) | `docker/supabase/.env` | **No**: la web se reconfigura sola al arrancar |
| **WordPress** | Ajustes → Puente de Publicación | No |

**Prioridad de lectura** (de mayor a menor):

1. `window.__APP_CONFIG` — en Docker viene de `public/config.js`, que el
   contenedor genera al arrancar con las variables `VITE_*`.
2. `import.meta.env` — valores `VITE_*` incrustados al compilar (rama A).
3. **Valores por defecto de Fago** — si no hay nada definido.

Las claves vacías se ignoran: si escribes `VITE_SITE_NAME=` a secas, se usa
el valor de abajo (build o Fago).

---

## 2. Tabla completa de variables

### Marca (visibles en la interfaz)

| Variable | Qué controla | Ejemplo | Por defecto |
|---|---|---|---|
| `VITE_SITE_NAME` | Cabecera, pie, título | `Ayuntamiento de Arrés` | `Ayuntamiento de Fago` |
| `VITE_SITE_SHORT_NAME` | Nombre corto en textos | `Arrés` | `Fago` |
| `VITE_SITE_LOCATION` | Lema bajo el título en el acceso | `Arrés, Huesca` | `Fago, Aragón` |
| `VITE_SITE_TAGLINE` | Frase introductoria del panel | `Gestión de contenidos municipal` | `Plataforma de gestión de contenidos` |
| `VITE_SITE_FOOTER` | Texto del pie de página | `Ayuntamiento de Arrés` | igual que `SITE_NAME` |
| `VITE_SITE_EMAIL` | Correo de ejemplo en el formulario de acceso | `admin@arr.es` | `admin@` + host de la web |
| `VITE_LOGIN_IMAGE_URL` | Imagen decorativa de la pantalla de acceso | `https://…/escudo.jpg` | imagen de Unsplash (Pirineo) |
| `VITE_LOGIN_IMAGE_ALT` | Texto alternativo de esa imagen | `Escudo de Arrés` | `Valle de Hecho, Pirineo aragonés` |

### Web municipal y publicación

| Variable | Qué controla | Ejemplo | Por defecto |
|---|---|---|---|
| `VITE_WORDPRESS_URL` | URL de la web del pueblo (sin barra final). Para el aviso al plugin y los enlaces "ver publicación" | `https://arr.es` | `https://fago.es` |
| `VITE_NEWS_CATEGORIES` | Categorías de noticias: `Nombre:id` separadas por comas | `Actualidad:5,Cultura:6,Deportes:7` | `Actualidad:2,Cultura:3,Deportes:4` |

`VITE_NEWS_CATEGORIES` también admite JSON:
`{"Actualidad":5,"Cultura":6}`.

### Conexión (obligatorias en la rama A)

| Variable | Qué es |
|---|---|
| `VITE_SUPABASE_URL` | URL del proyecto Supabase |
| `VITE_SUPABASE_ANON_KEY` | Clave pública (anon) del proyecto |

En la rama B estas salen de `SUPABASE_PUBLIC_URL` / `ANON_KEY` en
`docker/supabase/.env` y las inyecta el contenedor `web` al arrancar.

---

## 3. Ejemplo completo: adaptar el sistema a "Arrés"

### Rama A (nube)

1. Abre `.env` y añade:

   ```env
   VITE_SITE_NAME=Ayuntamiento de Arrés
   VITE_SITE_SHORT_NAME=Arrés
   VITE_SITE_LOCATION=Arrés, Huesca
   VITE_SITE_FOOTER=Ayuntamiento de Arrés
   VITE_SITE_EMAIL=ayuntamiento@arr.es
   VITE_WORDPRESS_URL=https://arr.es
   VITE_NEWS_CATEGORIES=Actualidad:5,Cultura:6,Deportes:7
   ```

2. Recompila:

   ```bash
   pnpm build
   ```

3. Sube la carpeta `dist/` al hosting (o despliega de nuevo en Netlify/Vercel).

### Rama B (Docker)

1. Abre `docker/supabase/.env` y edita el bloque `# ─── Marca ───`:

   ```env
   SITE_NAME=Ayuntamiento de Arrés
   SITE_SHORT_NAME=Arrés
   SITE_LOCATION=Arrés, Huesca
   SITE_FOOTER=Ayuntamiento de Arrés
   SITE_EMAIL=ayuntamiento@arr.es
   NEWS_CATEGORIES=Actualidad:5,Cultura:6,Deportes:7
   WORDPRESS_PUBLIC_URL=https://arr.es
   ```

   (En Docker las variables van **sin** el prefijo `VITE_`: el script
   `docker-entrypoint.sh` las convierte al generar `config.js`.)

2. Reinicia solo el contenedor de la web:

   ```powershell
   .\down.ps1
   .\up.ps1
   ```

   No hace falta reconstruir la imagen: la configuración se lee al arrancar.

---

## 4. Cómo sacar los IDs de las categorías de WordPress

Las categorías se resuelven **por nombre** en el plugin (si no existen, se
crean solas), así que los IDs son un apoyo, no un requisito duro. Aun así,
para `VITE_NEWS_CATEGORIES` necesitas verlos:

1. Abre `https://tu-web.es/wp-json/wp/v2/categories?per_page=100`
   (es un enlace público).
2. Busca el `"name"` y el `"id"` de cada una:

   ```json
   [ { "id": 5, "name": "Actualidad", "slug": "actualidad" }, … ]
   ```

3. Escríbelas en el formato `Nombre:id`:

   ```env
   VITE_NEWS_CATEGORIES=Actualidad:5,Cultura:6
   ```

> Si la web no tiene ninguna categoría, crea las tuyas en
> **Entradas → Categorías** antes de empezar (o déjalas que las cree el plugin
> al publicar).

---

## 5. La imagen de la pantalla de acceso

Por defecto sale una foto de montaña de Unsplash. Para poner el escudo o una
foto del pueblo:

1. Sube la imagen a cualquier sitio con URL pública:
   - en WordPress: **Medios → Añadir nuevo** y copia la URL del archivo;
   - o en la nube (Drive, Imgur…) — mejor algo permanente.
2. Pon la URL en `VITE_LOGIN_IMAGE_URL` (rama A) o `LOGIN_IMAGE_URL`
   (rama B).
3. Describe la imagen en `VITE_LOGIN_IMAGE_ALT` / `LOGIN_IMAGE_ALT`
   (accesibilidad: sirve para lectores de pantalla y si la imagen no carga).

Consejo: una imagen apaisada de unos 800×240 px queda bien con el marco.

---

## 6. Ajustes que viven en WordPress (no en .env)

En **Ajustes → Puente de Publicación**:

| Ajuste | Ejemplo |
|---|---|
| Supabase URL | `https://xxxx.supabase.co` (A) o `http://localhost:8000` (B) |
| Service role key | clave del proyecto (A) o `SERVICE_ROLE_KEY` (B) |
| Tipo de contenido de eventos | `lsvr_event` |
| Zona horaria de los eventos | `Europe/Madrid` |

Detalles: [GUIA-03-PLUGIN-WORDPRESS.md](GUIA-03-PLUGIN-WORDPRESS.md).

---

## 7. Varias ciudades con el mismo código

El patrón recomendado para quien gestiona varios municipios:

- **Un repositorio, un despliegue por pueblo.**
  - Rama A: un proyecto Supabase por pueblo + una compilación (`dist/`) por
    pueblo con su `.env`.
  - Rama B: un servidor (o carpeta) por pueblo con su `docker/supabase/.env`.
- **WordPress:** el mismo plugin en cada web, con la URL y la clave de su
  propio Supabase en sus ajustes.
- No hace falta renombrar nada más: carpetas, tablas e identificadores
  internos son los mismos en todos lados.

---

## 8. Comprobación de que la marca ha cambiado

Tras guardar y (si aplica) recompilar, revisa:

1. **Pantalla de acceso:** título, lema, imagen.
2. **Panel:** cabecera y pie.
3. **Nueva noticia:** categorías del desplegable.
4. **Mensajes:** el enlace "ver publicación" apunta a tu web.

Si algo sigue diciendo "Fago", casi siempre es porque falta recompilar
(rama A) o reiniciar el contenedor (rama B).

---

## Siguientes pasos

- [GUIA-05-SOLUCIONAR-PROBLEMAS.md](GUIA-05-SOLUCIONAR-PROBLEMAS.md) — errores.
