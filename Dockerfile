# Imagen de la web del gestor (React + Vite → estáticos servidos por nginx).
#
# La configuración NO va incrustada en la imagen: en el arranque, el
# entrypoint genera /config.js con las variables de entorno del contenedor
# (ver docker/docker-entrypoint.sh), por lo que la MISMA imagen sirve para
# cualquier municipio.

# ─── Etapa 1: construir la app ────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /app

# Misma versión que .mise.toml del repositorio.
RUN npm install -g pnpm@10.34.3

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# ─── Etapa 2: servir con nginx ────────────────────────────────────────────────
FROM nginx:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/docker-entrypoint.sh /docker-entrypoint-custom.sh
# Normaliza finales de línea por si el build se hace desde Windows.
RUN sed -i 's/\r$//' /docker-entrypoint-custom.sh && chmod +x /docker-entrypoint-custom.sh

COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
ENTRYPOINT ["/docker-entrypoint-custom.sh"]
