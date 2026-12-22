import { beforeAll, describe, expect, it } from "vitest"
import {
  anonClient,
  ensureUser,
  isLocalSupabaseUp,
  serviceClient,
} from "../helpers/local-supabase"

const up = await isLocalSupabaseUp()
const user = up ? await ensureUser("qa-queue@fago.test", "qa-password-123") : null
const service = serviceClient()

// wp_post_id usados en esta prueba: la PK de la cola es el propio post, así
// que se limpian antes para que la prueba sea repetible.
const POST_IDS = [987654321, 1, 5]

beforeAll(async () => {
  if (service) {
    await service.from("wp_delete_queue").delete().in("wp_post_id", POST_IDS)
  }
})

describe.skipIf(!up)("API de la cola de borrado (wp_delete_queue)", () => {
  it("un usuario autenticado puede encolar un borrado", async () => {
    const { error } = await user!.client
      .from("wp_delete_queue")
      .insert({ wp_post_id: 987654321 })
    expect(error).toBeNull()
  })

  it("un usuario autenticado puede encolar un id arbitrario (riesgo R-03)", async () => {
    const { error } = await user!.client
      .from("wp_delete_queue")
      .insert({ wp_post_id: 1 })
    expect(error).toBeNull()
  })

  it("el anónimo no puede encolar", async () => {
    const { error } = await anonClient()
      .from("wp_delete_queue")
      .insert({ wp_post_id: 5 })
    expect(error).not.toBeNull()
  })

  it("un usuario autenticado no puede leer la cola", async () => {
    const { data } = await user!.client
      .from("wp_delete_queue")
      .select("wp_post_id")
      .limit(5)
    expect(data ?? []).toHaveLength(0)
  })

  it.skipIf(!service)("el service_role sí puede leerla y vaciarla", async () => {
    const { data } = await service!
      .from("wp_delete_queue")
      .select("wp_post_id")
    expect(Array.isArray(data)).toBe(true)

    // Solo las filas de esta prueba: no se borran las de otros archivos.
    await service!
      .from("wp_delete_queue")
      .delete()
      .in("wp_post_id", POST_IDS)
  })
})
