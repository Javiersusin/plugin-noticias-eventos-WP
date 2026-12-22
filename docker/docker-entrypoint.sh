#!/bin/sh
# Genera /config.js con la configuración del municipio a partir de las
# variables de entorno del contenedor y arranca nginx.
# De esta forma una misma imagen sirve para cualquier ayuntamiento.
set -e

CONFIG_PATH=/usr/share/nginx/html/config.js

# Escapa comillas dobles y barras invertidas para el JSON.
escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

cat > "$CONFIG_PATH" <<EOF
window.__APP_CONFIG = {
  "VITE_SUPABASE_URL": "$(escape "${VITE_SUPABASE_URL:-}")",
  "VITE_SUPABASE_ANON_KEY": "$(escape "${VITE_SUPABASE_ANON_KEY:-}")",
  "VITE_WORDPRESS_URL": "$(escape "${VITE_WORDPRESS_URL:-}")",
  "VITE_SITE_NAME": "$(escape "${VITE_SITE_NAME:-}")",
  "VITE_SITE_SHORT_NAME": "$(escape "${VITE_SITE_SHORT_NAME:-}")",
  "VITE_SITE_LOCATION": "$(escape "${VITE_SITE_LOCATION:-}")",
  "VITE_SITE_TAGLINE": "$(escape "${VITE_SITE_TAGLINE:-}")",
  "VITE_SITE_FOOTER": "$(escape "${VITE_SITE_FOOTER:-}")",
  "VITE_SITE_EMAIL": "$(escape "${VITE_SITE_EMAIL:-}")",
  "VITE_LOGIN_IMAGE_URL": "$(escape "${VITE_LOGIN_IMAGE_URL:-}")",
  "VITE_LOGIN_IMAGE_ALT": "$(escape "${VITE_LOGIN_IMAGE_ALT:-}")",
  "VITE_NEWS_CATEGORIES": "$(escape "${VITE_NEWS_CATEGORIES:-}")"
}
EOF

echo "[web] Configuración escrita en $CONFIG_PATH"

exec nginx -g 'daemon off;'
