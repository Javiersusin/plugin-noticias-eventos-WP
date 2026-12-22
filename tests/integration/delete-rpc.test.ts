import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  anonClient,
  ensureUser,
  isLocalSupabaseUp,
  serviceClient,
  type TestUser,
} from "../helpers/local-supabase"

const up = await isLocalSupabaseUp()

const users: { author: TestUser; other: TestUser } | null = up
  ? {
      author: await ensureUser("qa-rpc-author@fago.test", "qa-password-123"),
      other: await ensureUser("qa-rpc-other@fago.test", "qa-password-123"),
    }
  : null

const service = serviceClient()

// wp_post_id usados en las pruebas: se limpian antes y después.
const POST_IDS = [111222, 333444, 555666]

async function seed(title: string, wpPostId: number | null): Promise<string> {
  const { data, error } = await users!.author.client
    .from("entries")
    .insert({
      section: "news",
      title,
      wp_post_id: wpPostId,
      created_by: users!.author.id,
    })
    .select("codigo")
    .single()
  if (error) throw new Error(error.message)
  return data.codigo as string
}

async function cleanup(): Promise<void> {
  if (!service) return
  await service.from("wp_delete_queue").delete().in("wp_post_id", POST_IDS)
  await service.from("entries").delete().like("title", "[QA] rpc%")
}

beforeAll(async () => {
  // Limpieza inicial (idempotente) por si una ejecución anterior se cortó.
  if (up) await cleanup()
})

afterAll(async () => {
  if (!users) return
  await users.author.client.from("entries").delete().eq("created_by", users.author.id)
  await users.other.client.from("entries").delete().eq("created_by", users.other.id)
  await cleanup()
})

describe.skipIf(!up)("RPC delete_entry_with_queue (borrado atómico)", () => {
  it("borra la entrada y encola el wp_post_id en la misma operación", async () => {
    const id = await seed("[QA] rpc con post", POST_IDS[0])

    const { data, error } = await users!.author.client.rpc(
      "delete_entry_with_queue",
      { p_entry_codigo: id },
    )
    expect(error).toBeNull()
    expect(data).toBe(true)

    const { data: row } = await service!
      .from("entries")
      .select("codigo")
      .eq("codigo", id)
      .maybeSingle()
    expect(row).toBeNull()

    const { data: queue } = await service!
      .from("wp_delete_queue")
      .select("wp_post_id")
      .eq("wp_post_id", POST_IDS[0])
    expect(queue).toHaveLength(1)
  })

  it("sin wp_post_id solo borra la entrada (no encola nada)", async () => {
    const id = await seed("[QA] rpc sin post", null)

    const { data, error } = await users!.author.client.rpc(
      "delete_entry_with_queue",
      { p_entry_codigo: id },
    )
    expect(error).toBeNull()
    expect(data).toBe(true)

    const { data: queue } = await service!
      .from("wp_delete_queue")
      .select("wp_post_id")
      .eq("wp_post_id", POST_IDS[1])
    expect(queue ?? []).toHaveLength(0)
  })

  it("devuelve false si la entrada ya no existe", async () => {
    const id = await seed("[QA] rpc fantasma", POST_IDS[2])
    const first = await users!.author.client.rpc("delete_entry_with_queue", {
      p_entry_codigo: id,
    })
    expect(first.data).toBe(true)

    const second = await users!.author.client.rpc("delete_entry_with_queue", {
      p_entry_codigo: id,
    })
    expect(second.error).toBeNull()
    expect(second.data).toBe(false)

    // Solo se encola una vez, no una por intento.
    const { data: queue } = await service!
      .from("wp_delete_queue")
      .select("wp_post_id")
      .eq("wp_post_id", POST_IDS[2])
    expect(queue).toHaveLength(1)
  })

  it("otro usuario autenticado no puede borrarla (RLS) y no se encola nada", async () => {
    const id = await seed("[QA] rpc ajena", POST_IDS[0])

    const { error } = await users!.other.client.rpc("delete_entry_with_queue", {
      p_entry_codigo: id,
    })
    expect(error).not.toBeNull()
    expect(error!.code).toBe("42501")

    const { data: row } = await service!
      .from("entries")
      .select("codigo")
      .eq("codigo", id)
      .maybeSingle()
    expect(row).not.toBeNull()

    const { data: queue } = await service!
      .from("wp_delete_queue")
      .select("wp_post_id")
      .eq("wp_post_id", POST_IDS[0])
    expect(queue).toHaveLength(1) // solo la de la prueba anterior
  })

  it("el anónimo no puede ejecutarla", async () => {
    const { error } = await anonClient().rpc("delete_entry_with_queue", {
      p_entry_codigo: "NOT-2026-0000",
    })
    expect(error).not.toBeNull()
  })
})
