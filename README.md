# Gestor de contenidos municipales (Supabase + WordPress)

Sistema para que un ayuntamiento gestione sus **noticias y eventos** desde un
panel web privado y los publique automáticamente en su **web municipal de
WordPress**.

Está pensado para funcionar en **cualquier pueblo**: el nombre, las categorías,
la URL de la web, la imagen de portada… todo es configurable (ver
[docs/GUIA-04-CONFIGURAR-MARCA.md](docs/GUIA-04-CONFIGURAR-MARCA.md)).
De fábrica viene configurado para el Ayuntamiento de Fago.

---

## 1. Qué hace el sistema

```
   ┌──────────────────────────┐          ┌──────────────────────────┐
   │  PANEL DEL AYUNTAMIENTO  │          │   WEB MUNICIPAL (WP)     │
   │  (esta aplicación)       │          │   + plugin "Puente de    │
   │                          │          │     Publicación"         │
   │  · crear/editar noticias │          │                          │
   │  · crear/editar eventos  │  lee     │  · publica los artículos │
   │  · subir fotos           │ ──────►  │  · borra los que se      │
   │  · borrar entradas       │  REST    │    eliminan del panel    │
   └────────────┬─────────────┘          └────────────▲─────────────┘
                │                                     │
                │ escribe / lee                       │ cada 2 minutos
                ▼                                     │ consulta pendientes
   ┌───────────────────────────────────────────────────────────────┐
   │                     SUPABASE (base de datos)                  │
   │   · tabla `entries`        (noticias y eventos)              │
   │   · tabla `wp_delete_queue` (cola de borrados)               │
   │   · Auth (inicio de sesión de los editores)                   │
   │   · Storage (fotos: bucket `entry-media`)                     │
   └───────────────────────────────────────────────────────────────┘
```

**Flujo de publicación:** el panel no habla con WordPress. Solo marca la
entrada como `pending_publish`. El plugin instalado en la web municipal consulta
esa tabla cada 2 minutos y la publica **dentro de WordPress** (`wp_insert_post`),
sin salir del servidor. Así se evita que el firewall del hosting bloquee
peticiones externas.

---

## 2. Elegir una rama de instalación

| | **Rama A — Supabase en la nube** | **Rama B — Docker autoalojado** |
|---|---|---|
| Dónde vive la base de datos | En supabase.com (gratis para empezar) | En tu propio servidor/PC |
| Quién la mantiene | Supabase | Tú |
| Ideal para | Pueblos sin servidor propio; lo más rápido | Ayuntamientos con servidor propio, sin depender de terceros |
| Coste | Gratis hasta cierto uso; después ~5-25 €/mes | Solo el coste del servidor |
| Dificultad | Baja | Media (hay Docker Desktop y varios contenedores) |
| Guía | [GUIA-01-SUPABASE.md](docs/GUIA-01-SUPABASE.md) | [GUIA-02-DOCKER.md](docs/GUIA-02-DOCKER.md) |

En **ambas ramas** el plugin de WordPress es el mismo y se instala igual:
[GUIA-03-PLUGIN-WORDPRESS.md](docs/GUIA-03-PLUGIN-WORDPRESS.md).

---

## 3. Instalación rápida (resumen)

Si nunca has instalado nada, **lee la guía completa**, no este resumen.

### Rama A — Supabase (nube)

```bash
# 1. Instalar Node.js 22 (https://nodejs.org) y activar pnpm
corepack enable

# 2. Copiar y editar la configuración
copy .env.example .env        # Windows: copy .env.example .env
#    → rellena VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY con las de tu
#      proyecto de supabase.com (ver GUIA-01, paso 3)

# 3. Instalar dependencias y arrancar en local
pnpm install
pnpm dev                      # http://localhost:8443

# 4. Crear la base de datos: pegar en orden los archivos de
#    supabase/migrations/ en el SQL Editor de Supabase (GUIA-01, paso 4)

# 5. Crear el primer usuario y entrar (GUIA-01, paso 5)

# 6. Compilar para publicar
pnpm build                   # la web queda en dist/
```

### Rama B — Docker (autoalojado)

```powershell
# 1. Instalar Docker Desktop (https://www.docker.com/products/docker-desktop/)

# 2. Clonar la rama con el código actual
git clone -b openresource https://github.com/Javiersusin/plugin-noticias-eventos-WP.git gestor-municipal
cd gestor-municipal\docker
Set-ExecutionPolicy -Scope Process Bypass   # solo si Windows bloquea los scripts

# 3. Descargar el stack oficial de Supabase y crear la configuración
.\setup.ps1                  # Linux/Mac: sh setup.sh

# 4. Editar docker\supabase\.env (contraseñas + nombre del pueblo)

# 5. Arrancar todo (Supabase + web)
.\up.ps1                     # Linux/Mac: sh up.sh

# 6. Crear la base de datos y el primer usuario
.\apply-migrations.ps1
.\create-admin.ps1 -Email admin@tupueblo.es -Password TuClave1234

# 7. Abrir http://localhost:8080

# 8. Opcional: WordPress de pruebas (http://localhost:8081)
.\up.ps1 -WithWordPress

# 9. Parar / parar y borrar datos
.\down.ps1
.\down.ps1 -Purge
```

Detalle completo en [docs/GUIA-02-DOCKER.md](docs/GUIA-02-DOCKER.md).

---

## 4. Cambiar el sistema a otro pueblo

Todo lo que dice "Fago" es una **variable**, no código. Se cambia en:

- **Rama A:** el archivo `.env` (y recompilar con `pnpm build`).
- **Rama B:** `docker/supabase/.env` (sin recompilar: la imagen es única y
  la configuración se inyecta al arrancar el contenedor).
- **WordPress:** los ajustes del plugin.

Tabla completa de variables y ejemplos:
**[docs/GUIA-04-CONFIGURAR-MARCA.md](docs/GUIA-04-CONFIGURAR-MARCA.md)**

Las más habituales:

```env
VITE_SITE_NAME=Ayuntamiento de Arrés
VITE_SITE_SHORT_NAME=Arrés
VITE_SITE_LOCATION=Arrés, Huesca
VITE_WORDPRESS_URL=https://arrés.es
VITE_NEWS_CATEGORIES=Actualidad:5,Cultura:6,Deportes:7
```

---

## 5. Estructura del repositorio

```
├── src/                        # Aplicación web (React + TypeScript + Tailwind)
│   ├── App.tsx                   # Pantallas: acceso, panel, formulario
│   ├── main.tsx                  # Punto de entrada
│   └── lib/
│       ├── config.ts             # ★ Toda la configuración del municipio
│       ├── supabase.ts           # Cliente de Supabase y subida de fotos
│       └── wordpress.ts          # Marcar entradas para publicar
├── public/                     # Archivos estáticos (config.js en Docker)
├── supabase/
│   ├── migrations/              # 8 scripts SQL (esquema + RLS + índices + RPCs)
│   ├── functions/                # Edge Function opcional (flujo alternativo)
│   └── config.toml               # Configuración del CLI de Supabase
├── fago-bridge/                # Plugin de WordPress (fago-bridge.php)
├── docker/                     # ★ Despliegue autoalojado (rama B)
│   ├── setup.ps1 / setup.sh       # Descarga el stack oficial de Supabase
│   ├── up.ps1 / up.sh             # Arranca todo
│   ├── down.ps1 / down.sh         # Para todo
│   ├── apply-migrations.ps1/.sh   # Aplica los SQL a la base
│   ├── create-admin.ps1/.sh       # Crea el primer usuario
│   ├── generate-keys.mjs          # Genera claves seguras para producción
│   ├── docker-compose.app.yml     # Servicios añadidos (web + WordPress)
│   ├── .env.example               # Plantilla de configuración
│   └── supabase/                  # (generado) stack oficial descargado
├── docs/                       # ← Las guías de este proyecto
├── tests/                      # Pruebas (unitarias, integración, aceptación)
├── Dockerfile                  # Imagen de la web (rama B)
└── .env.example                # Plantilla de configuración (rama A)
```

---

## 6. Desarrollo y pruebas

```bash
pnpm install        # instalar dependencias (solo la primera vez)
pnpm dev            # servidor de desarrollo en http://localhost:8443
pnpm build          # compilar para producción (carpeta dist/)
pnpm typecheck      # comprobar tipos de TypeScript
pnpm format         # formatear código (oxfmt)
pnpm test           # todas las pruebas
pnpm test:unit      # solo pruebas rápidas (no necesitan base de datos)
pnpm db:start       # levantar Supabase local con Docker (para pruebas)
pnpm db:reset       # reiniciar la base local
pnpm db:stop        # parar la base local
```

Las pruebas de **unit** funcionan sin nada más. Las de **integración** y
**aceptación** necesitan el Supabase local (`pnpm db:start`) y usan datos de
prueba; nunca tocan la web municipal real.

---

## 7. Documentación

| Guía | Para qué |
|---|---|
| [GUIA-01-SUPABASE.md](docs/GUIA-01-SUPABASE.md) | Instalar la rama A desde cero (nube) |
| [GUIA-02-DOCKER.md](docs/GUIA-02-DOCKER.md) | Instalar la rama B desde cero (autoalojado) |
| [GUIA-03-PLUGIN-WORDPRESS.md](docs/GUIA-03-PLUGIN-WORDPRESS.md) | Instalar y configurar el plugin en WordPress |
| [GUIA-04-CONFIGURAR-MARCA.md](docs/GUIA-04-CONFIGURAR-MARCA.md) | Cambiar nombre, categorías, imagen, URL… |
| [GUIA-05-SOLUCIONAR-PROBLEMAS.md](docs/GUIA-05-SOLUCIONAR-PROBLEMAS.md) | Errores frecuentes y cómo arreglarlos |
