// Edge Function: publish-to-wordpress
// Recibe { entryId }, lee la entrada desde Postgres (service_role), sube la foto
// principal y las fotos del cuerpo a WP media, construye el content en bloques
// Gutenberg y crea el post (news -> wp/v2/posts, event -> wp/v2/lsvr_event).
// Guarda wp_post_id y wp_media_map en la entrada y la marca como publicada.

import { createClient, SupabaseClient } from "jsr:@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const BUCKET = "entry-media"

// Vigencia del reclamo (claimed_at). Si el proceso muere a mitad de
// publicación, la entrada vuelve a ser publicable pasado este tiempo.
const CLAIM_TTL_MS = 5 * 60 * 1000

// Credenciales de WordPress: SOLO en secrets de la Edge Function, nunca en cliente.
// WP_URL es obligatoria: https://la-web-del-pueblo.es
const WP_URL = (Deno.env.get("WP_URL") ?? "").replace(/\/+$/, "")
const WP_USERNAME = Deno.env.get("WP_USERNAME")!
const WP_APP_PASSWORD = Deno.env.get("WP_APP_PASSWORD")!

const corsHeaders = (origin: string | null) => {
  const headers = new Headers({ "Content-Type": "application/json" })
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin)
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS")
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, x-client-info, apikey, content-type",
    )
    headers.set("Vary", "Origin")
  }
  return headers
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin")
  const cors = corsHeaders(origin)

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors })
  }

  let claimedId: string | null = null
  try {
    if (!WP_URL) {
      return jsonError(
        "Falta el secreto WP_URL (URL de la web municipal). Ejecuta: supabase secrets set WP_URL=https://la-web-del-pueblo.es",
        500,
        cors,
      )
    }
    const { entryId } = await req.json()
    if (!entryId) return jsonError("entryId es obligatorio", 400, cors)

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    const entry = await loadEntry(supabase, entryId)
    if (!entry) return jsonError("Entrada no encontrada", 404, cors)

    // Reclamo condicional: solo gana quien encuentra el reclamo libre o
    // caducado. Si otra ejecución lo tiene ahora mismo, no se publica.
    if (!(await claimEntry(supabase, entryId))) {
      return jsonError(
        "La entrada ya está siendo publicada por otro proceso. Inténtalo de nuevo en unos minutos.",
        409,
        cors,
      )
    }
    claimedId = entryId

    const auth = `Basic ${btoa(`${WP_USERNAME}:${WP_APP_PASSWORD}`)}`
    const mediaMap = { ...(entry.wp_media_map ?? {}) }

    // 1. Subir foto principal si existe
    let featured: MediaRef | null = null
    if (entry.cover_path) {
      featured = await ensureMedia(
        supabase,
        auth,
        entry.cover_path,
        mediaMap,
        null,
      )
    }

    // 2. Construir content Gutenberg, subiendo las imágenes del cuerpo
    const { content, bodyMedia } = await buildContent(
      supabase,
      auth,
      entry.description_md,
      mediaMap,
    )

    // 3. Resolver fecha y preparar payload común
    const date = entry.event_date ?? entry.published_at ?? entry.created_at
    const dateIso = date ? new Date(date).toISOString() : undefined

    const payload: Record<string, unknown> = {
      title: entry.title,
      content,
      status: "publish",
      date: dateIso,
    }
    if (featured) payload.featured_media = featured.id

    // 4. Taxonomías según el tipo
    const postType = entry.section === "event" ? "lsvr_event" : "posts"
    if (entry.section === "event") {
      const catId = await resolveTermId(auth, "lsvr_event_cat", entry.category)
      if (catId) payload.lsvr_event_cat = [catId]
    } else {
      const catId = NEWS_CATEGORY_IDS[entry.category]
      if (catId) payload.categories = [catId]
      if (entry.tags.length) {
        const tagIds: number[] = []
        for (const tag of entry.tags) {
          const id = await resolveTermId(auth, "tags", tag)
          if (id) tagIds.push(id)
        }
        if (tagIds.length) payload.tags = tagIds
      }
    }

    // 5. Crear el post/evento en WordPress
    const post = await wpRequest(
      auth,
      `/wp-json/wp/v2/${postType}`,
      "POST",
      payload,
    )
    const wpPostId = post.id as number

    // 6. Actualizar la entrada en Supabase (y soltar el reclamo)
    await supabase
      .from("entries")
      .update({
        status: "published",
        published_at: new Date().toISOString(),
        wp_post_id: wpPostId,
        wp_media_map: { ...mediaMap, ...bodyMedia },
        claimed_at: null,
      })
      .eq("codigo", entryId)

    return json(
      {
        ok: true,
        wpPostId,
        url: post.link as string,
        status: "published",
        type: postType,
      },
      200,
      cors,
    )
  } catch (err) {
    console.error("publish-to-wordpress error", err)
    // Si fallamos con el reclamo puesto, lo devolvemos para no bloquear la
    // entrada el tiempo completo de caducidad.
    if (claimedId) await releaseClaimSafe(claimedId)
    return jsonError(
      err instanceof Error ? err.message : "Error interno",
      500,
      cors,
    )
  }
})

// ─── helpers ──────────────────────────────────────────────────────────────────

// Categorías de noticias (taxonomía "category" de WordPress): Nombre:id.
// Se pueden sobreescribir con el secreto NEWS_CATEGORY_IDS, p. ej.:
//   supabase secrets set NEWS_CATEGORY_IDS='{"Actualidad":2,"Cultura":3}'
// Si no se define, se usan las de Fago.
const NEWS_CATEGORY_IDS: Record<string, number> = (() => {
  const raw = Deno.env.get("NEWS_CATEGORY_IDS")
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const out: Record<string, number> = {}
      for (const [name, id] of Object.entries(parsed)) {
        const num = Number(id)
        if (name && Number.isFinite(num)) out[name] = num
      }
      if (Object.keys(out).length) return out
    } catch {
      /* valor inválido: se usa el mapa por defecto */
    }
  }
  return {
    Actualidad: 2,
    Cultura: 3,
    Deportes: 4,
  }
})()

type MediaRef = {
  id: number
  url: string
}

type Entry = {
  codigo: string
  section: "news" | "event"
  title: string
  cover_path: string | null
  description_md: string
  link: string | null
  tags: string[]
  category: string
  event_location: string | null
  event_date: string | null
  published_at: string | null
  created_at: string
  wp_media_map: Record<string, MediaRef> | null
}

async function loadEntry(
  supabase: SupabaseClient,
  id: string,
): Promise<Entry | null> {
  const { data, error } = await supabase
    .from("entries")
    .select("*")
    .eq("codigo", id)
    .maybeSingle()
  if (error) throw new Error(`Supabase: ${error.message}`)
  return data as Entry ?? null
}

/**
 * Reclama la entrada con la RPC `claim_entry`: en el servidor es un único
 * UPDATE condicional (por lo tanto atómico) que solo escribe `claimed_at` si
 * la entrada sigue pendiente y el reclamo está libre o caducado. Devuelve
 * false cuando otra ejecución la tiene reclamada ahora mismo: en ese caso no
 * se publica.
 */
async function claimEntry(
  supabase: SupabaseClient,
  id: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("claim_entry", {
    p_entry_codigo: id,
    p_ttl_seconds: Math.round(CLAIM_TTL_MS / 1000),
  })
  if (error) throw new Error(`Supabase (reclamo): ${error.message}`)
  return data === true
}

/** Devuelve el reclamo tras un fallo (best-effort: nunca lanza). */
async function releaseClaimSafe(id: string): Promise<void> {
  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    const { error } = await supabase
      .from("entries")
      .update({ claimed_at: null })
      .eq("codigo", id)
    if (error) console.error("releaseClaim error", error.message)
  } catch (err) {
    console.error("releaseClaim error", err)
  }
}

async function uploadFromStorage(
  supabase: SupabaseClient,
  auth: string,
  storagePath: string,
): Promise<MediaRef> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .download(storagePath)
  if (error || !data)
    throw new Error(`No se pudo descargar ${storagePath} del bucket`)

  const blob = data instanceof Blob ? data : new Blob([data])
  const ext = storagePath.split(".").pop()
  const mime = blob.type || "image/jpeg"
  const filename = storagePath.split("/").pop() ?? `media-${Date.now()}.${ext}`

  const up = await wpRequest(auth, "/wp-json/wp/v2/media", "POST", blob, {
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Content-Type": mime,
  })
  return { id: up.id as number, url: up.source_url as string }
}

function gutenbergParagraph(text: string): string {
  return `<!-- wp:paragraph -->\n<p>${text}</p>\n<!-- /wp:paragraph -->`
}

function gutenbergImage(media: MediaRef, alt: string): string {
  const safeAlt = alt.replace(/"/g, "&quot;")
  return (
    `<!-- wp:image {"id":${media.id},"sizeSlug":"large","linkDestination":"none"} -->\n` +
    `<figure class="wp-block-image size-large"><img src="${media.url}" alt="${safeAlt}" class="wp-image-${media.id}"/></figure>\n` +
    `<!-- /wp:image -->`
  )
}

type BuildResult = {
  content: string
  bodyMedia: Record<string, MediaRef>
}

async function buildContent(
  supabase: SupabaseClient,
  auth: string,
  html: string,
  mediaMap: Record<string, MediaRef>,
): Promise<BuildResult> {
  const bodyMedia: Record<string, MediaRef> = {}
  const blocks: string[] = []
  const parts = html.split(/\n/)
  let paragraphBuffer: string[] = []

  for (const raw of parts) {
    const line = raw.trim()
    const imageMatch = line.match(/^\{\{image:(.+)\}\}$/)
    if (imageMatch) {
      const storagePath = imageMatch[1].trim()
      if (paragraphBuffer.length) {
        blocks.push(gutenbergParagraph(paragraphBuffer.join(" ")))
        paragraphBuffer = []
      }
      const media = await ensureMedia(
        supabase,
        auth,
        storagePath,
        mediaMap,
        bodyMedia,
      )
      blocks.push(gutenbergImage(media, ""))
    } else if (line) {
      paragraphBuffer.push(line)
    }
  }
  if (paragraphBuffer.length) {
    blocks.push(gutenbergParagraph(paragraphBuffer.join(" ")))
  }

  return { content: blocks.join("\n\n"), bodyMedia }
}

async function ensureMedia(
  supabase: SupabaseClient,
  auth: string,
  storagePath: string,
  mediaMap: Record<string, MediaRef>,
  bodyMedia: Record<string, MediaRef> | null,
): Promise<MediaRef> {
  const cached = mediaMap[storagePath]
  if (cached?.id) return cached
  const up = await uploadFromStorage(supabase, auth, storagePath)
  mediaMap[storagePath] = up
  if (bodyMedia) bodyMedia[storagePath] = up
  return up
}

// Busca un término por nombre (aplicado a `tags` para posts y a `lsvr_event_cat`);
// si no existe, lo crea. Devuelve el id.
async function resolveTermId(
  auth: string,
  endpoint: string,
  name: string,
): Promise<number | null> {
  const clean = (name ?? "").trim()
  if (!clean) return null

  const list = await wpRequest(
    auth,
    `/wp-json/wp/v2/${endpoint}?search=${encodeURIComponent(clean)}`,
  )
  const array = Array.isArray(list) ? list : [list]
  const exact = array.find(
    (t: { name?: string }) => t.name?.toLowerCase() === clean.toLowerCase(),
  )
  if (exact) return exact.id as number

  const created = await wpRequest(auth, `/wp-json/wp/v2/${endpoint}`, "POST", {
    name: clean,
  })
  return created.id as number
}

async function wpRequest(
  auth: string,
  path: string,
  method: "GET" | "POST" = "GET",
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<any> {
  const headers: Record<string, string> = {
    Authorization: auth,
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "es-ES,es;q=0.9",
    Origin: WP_URL,
    Referer: `${WP_URL}/wp-admin/`,
    ...extraHeaders,
  }
  if (body && typeof body !== "string" && !(body instanceof Blob)) {
    headers["Content-Type"] = "application/json"
  }

  const res = await fetch(`${WP_URL}${path}`, {
    method,
    headers,
    body:
      body instanceof Blob || typeof body === "string"
        ? body
        : body
          ? JSON.stringify(body)
          : undefined,
  })

  if (!res.ok) {
    const text = await res.text().catch(() => "")
    let msg = text
    try {
      const parsed = JSON.parse(text)
      msg = parsed.message ?? text
    } catch {
      /* noop */
    }
    throw new Error(`WordPress ${res.status}: ${msg}`)
  }
  return res.json()
}

function json(data: unknown, status = 200, headers?: Headers): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: headers ?? new Headers({ "Content-Type": "application/json" }),
  })
}

function jsonError(
  message: string,
  status: number,
  headers?: Headers,
): Response {
  return json({ error: message }, status, headers)
}
