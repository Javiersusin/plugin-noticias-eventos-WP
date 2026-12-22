// Configuración inyectada en tiempo de ejecución por el contenedor Docker
// (ver docker/docker-entrypoint.sh): permite cambiar de municipio sin volver
// a construir la imagen. En local (npm run dev / npm run build) queda vacía
// y la app usa las variables del archivo .env.
window.__APP_CONFIG = window.__APP_CONFIG || {}
