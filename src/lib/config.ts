// Configuración de marca y de publicación del gestor.
//
// TODOS los valores son opcionales en .env: si no se definen, se mantienen los
// del Ayuntamiento de Fago (comportamiento histórico). Para adaptar el sistema
// a otro pueblo basta con definir las variables VITE_* (ver .env.example y
// docs/GUIA-04-CONFIGURAR-MARCA.md).
//
// En Docker, la configuración se inyecta en tiempo de ejecución mediante
// window.__APP_CONFIG (public/config.js generado por el contenedor) y tiene
// prioridad sobre import.meta.env.

type EnvLike = Record<string, string | undefined>

/** Lee window.__APP_CONFIG si existe (solo en el navegador). */
function runtimeEnv(): EnvLike {
  if (typeof window === "undefined") return {}
  const cfg = (window as unknown as { __APP_CONFIG?: EnvLike }).__APP_CONFIG
  return cfg && typeof cfg === "object" ? cfg : {}
}

/**
 * Lee una variable VITE_* con la prioridad estándar
 * (config runtime de Docker → .env de build → undefined).
 * Uso público para módulos que necesitan valores opcionales de entorno.
 */
export function readConfig(key: string): string | undefined {
  return read(key)
}

/** Prioridad: configuración en tiempo de ejecución → .env → undefined. */
function read(key: string): string | undefined {
  const candidates = [
    runtimeEnv()[key],
    (import.meta.env as EnvLike)[key],
  ]
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null) continue
    const trimmed = String(candidate).trim()
    // Un valor vacío se ignora (en Docker se escriben claves sin valor).
    if (trimmed !== "") return trimmed
  }
  return undefined
}

// ─── Marca del municipio ──────────────────────────────────────────────────────

/** Nombre completo, p. ej. cabecera y pie: "Ayuntamiento de Fago". */
export const SITE_NAME = read("VITE_SITE_NAME") ?? "Ayuntamiento de Fago"

/** Nombre corto del pueblo, p. ej. "Fago". */
export const SITE_SHORT_NAME = read("VITE_SITE_SHORT_NAME") ?? "Fago"

/** Lema de la pantalla de acceso, p. ej. "Fago, Aragón". */
export const SITE_LOCATION = read("VITE_SITE_LOCATION") ?? "Fago, Aragón"

/** Frase introductoria del panel. */
export const SITE_TAGLINE =
  read("VITE_SITE_TAGLINE") ?? "Plataforma de gestión de contenidos"

/** Texto del pie de página. Por defecto, el nombre completo. */
export const SITE_FOOTER = read("VITE_SITE_FOOTER") ?? SITE_NAME

/** Imagen decorativa de la pantalla de acceso. */
export const LOGIN_IMAGE_URL =
  read("VITE_LOGIN_IMAGE_URL") ??
  "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=800&h=240&fit=crop&auto=format"

export const LOGIN_IMAGE_ALT =
  read("VITE_LOGIN_IMAGE_ALT") ?? "Valle de Hecho, Pirineo aragonés"

// ─── Web municipal (WordPress) ────────────────────────────────────────────────

/** URL pública de la web municipal, sin barra final. */
export const WP_BASE_URL = (
  read("VITE_WORDPRESS_URL") ?? "https://fago.es"
).replace(/\/+$/, "")

/** Etiqueta corta para los mensajes, p. ej. "fago.es". */
export const WP_SITE_LABEL: string = (() => {
  try {
    return new URL(WP_BASE_URL).host
  } catch {
    return WP_BASE_URL
  }
})()

/** Correo de ejemplo del formulario de acceso (tras WP_SITE_LABEL: usa su host). */
export const SITE_EMAIL_PLACEHOLDER =
  read("VITE_SITE_EMAIL") ?? `admin@${WP_SITE_LABEL}`

// ─── Categorías de noticias ───────────────────────────────────────────────────

/** Mapa histórico de Fago (se usa si no hay VITE_NEWS_CATEGORIES). */
export const DEFAULT_NEWS_CATEGORIES: Record<string, number> = {
  Actualidad: 2,
  Cultura: 3,
  Deportes: 4,
}

/**
 * Parsea la lista de categorías. Formatos admitidos:
 *   - "Actualidad:2,Cultura:3,Deportes:4" (nombre:id de WordPress)
 *   - '{"Actualidad":2,"Cultura":3}' (JSON)
 * Devuelve null si el valor está vacío o no es válido.
 */
export function parseNewsCategories(
  raw: string | undefined | null,
): Record<string, number> | null {
  if (!raw) return null
  const text = raw.trim()
  if (text === "") return null

  const out: Record<string, number> = {}

  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>
      for (const [name, id] of Object.entries(parsed)) {
        const num = Number(id)
        if (name.trim() !== "" && Number.isFinite(num)) out[name.trim()] = num
      }
    } catch {
      return null
    }
  } else {
    for (const pair of text.split(",")) {
      const sep = pair.indexOf(":")
      if (sep < 0) continue
      const name = pair.slice(0, sep).trim()
      const num = Number(pair.slice(sep + 1).trim())
      if (name !== "" && Number.isFinite(num)) out[name] = num
    }
  }

  return Object.keys(out).length > 0 ? out : null
}

/** Categorías de noticias: configuradas o las de Fago. */
export const NEWS_CATEGORIES: Record<string, number> =
  parseNewsCategories(read("VITE_NEWS_CATEGORIES")) ?? DEFAULT_NEWS_CATEGORIES

/** Categoría que viene preseleccionada al crear una noticia. */
export const DEFAULT_NEWS_CATEGORY =
  Object.keys(NEWS_CATEGORIES)[0] ?? "Actualidad"
