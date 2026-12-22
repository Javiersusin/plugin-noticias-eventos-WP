/// <reference types="vite/client" />

// Variables de entorno de la aplicación (Vite). Todas son opcionales: si no
// se definen, la app usa los valores por defecto de src/lib/config.ts.
// Documentación completa en .env.example y docs/GUIA-04-CONFIGURAR-MARCA.md.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_WORDPRESS_URL?: string
  readonly VITE_SITE_NAME?: string
  readonly VITE_SITE_SHORT_NAME?: string
  readonly VITE_SITE_LOCATION?: string
  readonly VITE_SITE_TAGLINE?: string
  readonly VITE_SITE_FOOTER?: string
  readonly VITE_SITE_EMAIL?: string
  readonly VITE_LOGIN_IMAGE_URL?: string
  readonly VITE_LOGIN_IMAGE_ALT?: string
  readonly VITE_NEWS_CATEGORIES?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
