import { createClient } from "@supabase/supabase-js"
import { readConfig } from "./config"

// Prioridad: config runtime (Docker, public/config.js) → .env de build.
// En la imagen de Docker no hay .env: los valores llegan en config.js.
const url = readConfig("VITE_SUPABASE_URL")
const anonKey = readConfig("VITE_SUPABASE_ANON_KEY")

if (!url || !anonKey) {
  throw new Error(
    "Faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. En local: copia .env.example a .env y rellénalo. En Docker: revisa docker/supabase/.env y reinicia el contenedor web.",
  )
}

export const supabase = createClient(url, anonKey)

export const MEDIA_BUCKET = "entry-media"

/** Devuelve la ruta Storage para una imagen nueva (por usuario para RLS de Storage). */
export function mediaPath(
  userId: string,
  folder: "covers" | "body",
  file: File,
): string {
  const ext = file.name.split(".").pop() ?? "jpg"
  return `${userId}/${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
}

/** Sube un archivo al bucket e devuelve la ruta. */
export async function uploadMedia(
  userId: string,
  folder: "covers" | "body",
  file: File,
): Promise<string> {
  const path = mediaPath(userId, folder, file)
  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, {
      contentType: file.type,
      upsert: false,
    })
  if (error) throw new Error(`No se pudo subir la imagen: ${error.message}`)
  return path
}

/** URL (firmada, 1 h) para mostrar una imagen del bucket en la UI. */
export async function mediaUrl(
  path: string | null | undefined,
): Promise<string | null> {
  if (!path) return null
  const { data, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .createSignedUrl(path, 3600)
  if (error || !data) return null
  return data.signedUrl
}

/** Rutas Storage de una entrada: portada + imágenes intercaladas del cuerpo. */
export function mediaPathsFromEntry(entry: {
  cover_path: string | null
  description_md: string
}): string[] {
  const paths: string[] = []
  if (entry.cover_path) paths.push(entry.cover_path)
  const re = /\{\{image:([^}]+)\}\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(entry.description_md ?? ""))) {
    paths.push(m[1])
  }
  return paths
}

/** Borra archivos del bucket (best-effort; no bloquea el flujo principal). */
export async function removeMedia(paths: string[]): Promise<void> {
  const unique = Array.from(new Set(paths)).filter(Boolean)
  if (unique.length === 0) return
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove(unique)
  if (error) {
    // No bloqueamos el flujo: el borrado de Storage es mantenimiento.
    console.warn("No se pudieron borrar archivos de Storage:", error.message)
  }
}

export type MediaRef = {
  id: number
  url: string
}

export type SupabaseEntry = {
  /** Código de la entrada (NOT-AAAA-NNNN / EVE-AAAA-NNNN). */
  codigo: string
  section: "news" | "event"
  title: string
  cover_path: string | null
  description_md: string
  link: string | null
  tags: string[]
  category: string
  event_date: string | null
  event_location: string | null
  status: "draft" | "pending_publish" | "published"
  published_at: string | null
  wp_post_id: number | null
  wp_media_map: Record<string, MediaRef>
  created_by: string | null
  created_at: string
  updated_at: string
}
