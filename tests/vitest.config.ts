import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import { resolve } from "node:path"

const here = import.meta.dirname

// URL y clave por defecto del Supabase LOCAL (supabase start).
// Son valores de demostración que solo existen en 127.0.0.1: nunca son de producción.
const LOCAL_URL = process.env.SUPABASE_LOCAL_URL ?? "http://127.0.0.1:54421"
const LOCAL_ANON =
  process.env.SUPABASE_LOCAL_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0"

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": resolve(here, "../src") },
  },
  test: {
    root: resolve(here, ".."),
    include: ["tests/**/*.test.{ts,tsx}"],
    // Por defecto Node (las pruebas de API necesitan fetch/FormData reales).
    // Los flujos de aceptación activan jsdom con un docblock por archivo.
    environment: "node",
    setupFiles: [resolve(here, "setup/setup.ts")],
    env: {
      VITE_SUPABASE_URL: LOCAL_URL,
      VITE_SUPABASE_ANON_KEY: LOCAL_ANON,
      VITE_WORDPRESS_URL: "https://fago.es",
      // Marca por defecto: los tests no dependen del .env de cada desarrollador.
      VITE_SITE_NAME: "Ayuntamiento de Fago",
      VITE_SITE_SHORT_NAME: "Fago",
      VITE_SITE_LOCATION: "Fago, Aragón",
      VITE_SITE_TAGLINE: "Plataforma de gestión de contenidos",
      VITE_SITE_FOOTER: "Ayuntamiento de Fago",
      VITE_SITE_EMAIL: "admin@fago.es",
      VITE_NEWS_CATEGORIES: "Actualidad:2,Cultura:3,Deportes:4",
      SUPABASE_LOCAL_URL: LOCAL_URL,
      SUPABASE_LOCAL_ANON_KEY: LOCAL_ANON,
    },
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      include: ["src/lib/**"],
      exclude: ["tests/**", "**/*.d.ts"],
      thresholds: {
        // Suelo realista para empezar; el objetivo del capítulo es 90/85 en src/lib.
        statements: 55,
        lines: 60,
        functions: 70,
        branches: 45,
      },
    },
  },
})
