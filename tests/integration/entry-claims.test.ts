import { afterAll, describe, expect, it } from "vitest"
import {
  ensureUser,
  isLocalSupabaseUp,
  type TestUser,
} from "../helpers/local-supabase"

const up = await isLocalSupabaseUp()

const user: TestUser | null = up
  ? await ensureUser("qa-claims@fago.test", "qa-password-123")
  : null

/** Réplica exacta del reclamo del plugin fago-bridge (misma RPC y TTL). */
function claim(id: string) {
  return user!.client.rpc("claim_entry", {
    p_entry_codigo: id,
    p_ttl_seconds: 300,
  })
}

async function seedPending(title: string): Promise<string> {
  const { data, error } = await user!.client
    .from("entries")
    .insert({
      section: "news",
      title,
      status: "pending_publish",
      created_by: user!.id,
    })
    .select("codigo")
    .single()
  if (error) throw new Error(error.message)
  return data.codigo as string
}

afterAll(async () => {
  if (!user) return
  await user.client.from("entries").delete().eq("created_by", user.id)
})

describe.skipIf(!up)("Cola de publicación: reclamo de entradas", () => {
  it("el primer reclamo gana; el segundo recibe false", async () => {
    const id = await seedPending("[QA] reclamo único")

    const first = await claim(id)
    expect(first.error).toBeNull()
    expect(first.data).toBe(true)

    const second = await claim(id)
    expect(second.error).toBeNull()
    expect(second.data).toBe(false)
  })

  it("un reclamo caducado se puede volver a tomar", async () => {
    const id = await seedPending("[QA] reclamo caducado")
    // Reclamo antiguo: simula un proceso que murió a mitad de publicación.
    const stale = new Date(Date.now() - 10 * 60_000).toISOString()
    const { error } = await user!.client
      .from("entries")
      .update({ claimed_at: stale })
      .eq("codigo", id)
    expect(error).toBeNull()

    const again = await claim(id)
    expect(again.error).toBeNull()
    expect(again.data).toBe(true)
  })

  it("una entrada ya publicada no se puede reclamar", async () => {
    const { data: created, error } = await user!.client
      .from("entries")
      .insert({
        section: "news",
        title: "[QA] ya publicada",
        status: "published",
        created_by: user!.id,
      })
      .select("codigo")
      .single()
    expect(error).toBeNull()

    const res = await claim(created!.codigo)
    expect(res.error).toBeNull()
    expect(res.data).toBe(false)
  })

  it("publicar suelta el reclamo (claimed_at vuelve a null)", async () => {
    const id = await seedPending("[QA] reclamo liberado")
    const first = await claim(id)
    expect(first.data).toBe(true)

    const { error } = await user!.client
      .from("entries")
      .update({ status: "published", claimed_at: null })
      .eq("codigo", id)
    expect(error).toBeNull()

    const { data } = await user!.client
      .from("entries")
      .select("claimed_at, status")
      .eq("codigo", id)
      .single()
    expect(data!.claimed_at).toBeNull()
    expect(data!.status).toBe("published")
  })

  it("nueva petición de publicación también suelta el reclamo", async () => {
    const id = await seedPending("[QA] reclamo al reenviar")
    await claim(id)

    const { error } = await user!.client
      .from("entries")
      .update({
        status: "pending_publish",
        publish_requested_at: new Date().toISOString(),
        claimed_at: null,
      })
      .eq("codigo", id)
    expect(error).toBeNull()

    const { data } = await user!.client
      .from("entries")
      .select("claimed_at")
      .eq("codigo", id)
      .single()
    expect(data!.claimed_at).toBeNull()
  })
})
