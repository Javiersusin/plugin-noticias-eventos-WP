import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export const SUPABASE_URL =
  process.env.SUPABASE_LOCAL_URL ?? "http://127.0.0.1:54421"

export const ANON_KEY =
  process.env.SUPABASE_LOCAL_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0"

/** Clave de servicio: opcional, solo para limpiar datos que RLS no deja borrar. */
export const SERVICE_KEY =
  process.env.SUPABASE_LOCAL_SERVICE_KEY ??
  // Clave de demostración del CLI, válida únicamente contra 127.0.0.1.
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU"

/** Comprueba que el stack local está levantado antes de ejecutar pruebas de API. */
export async function isLocalSupabaseUp(): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      signal: AbortSignal.timeout(2_000),
    })
    return res.ok
  } catch {
    return false
  }
}

/** Cliente sin persistencia: válido para Node y para varias identidades a la vez. */
export function anonClient(): SupabaseClient {
  return createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function serviceClient(): SupabaseClient | null {
  if (!SERVICE_KEY) return null
  return createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export type TestUser = {
  client: SupabaseClient
  id: string
  email: string
}

/**
 * Crea el usuario si no existe y devuelve un cliente ya autenticado.
 * En local las confirmaciones por correo están desactivadas, así que el
 * registro devuelve sesión directamente.
 */
export async function ensureUser(
  email: string,
  password: string,
): Promise<TestUser> {
  const client = anonClient()
  const { data, error } = await client.auth.signUp({ email, password })

  if (error && !/already|registered|exists/i.test(error.message)) {
    throw new Error(`No se pudo crear ${email}: ${error.message}`)
  }

  if (data?.session?.user) {
    return { client, id: data.session.user.id, email }
  }

  const { data: login, error: loginError } = await client.auth.signInWithPassword(
    { email, password },
  )
  if (loginError || !login.user) {
    throw new Error(
      `No se pudo iniciar sesión con ${email}: ${loginError?.message ?? "sin usuario"}`,
    )
  }
  return { client, id: login.user.id, email }
}

/** Borra las entradas de prueba creadas por un usuario concreto. */
export async function deleteEntriesByTitle(
  client: SupabaseClient,
  title: string,
): Promise<void> {
  await client.from("entries").delete().eq("title", title)
}
