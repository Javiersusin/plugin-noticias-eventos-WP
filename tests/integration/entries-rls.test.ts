import { afterAll, describe, expect, it } from "vitest"
import {
  anonClient,
  ensureUser,
  isLocalSupabaseUp,
  type TestUser,
} from "../helpers/local-supabase"

const up = await isLocalSupabaseUp()

const users: { a: TestUser; b: TestUser } | null = up
  ? {
      a: await ensureUser("qa-a@fago.test", "qa-password-123"),
      b: await ensureUser("qa-b@fago.test", "qa-password-123"),
    }
  : null

afterAll(async () => {
  if (!users) return
  await users.a.client.from("entries").delete().eq("created_by", users.a.id)
  await users.b.client.from("entries").delete().eq("created_by", users.b.id)
})

describe.skipIf(!up)("API de datos: entries y RLS", () => {
  it("inserta un borrador con el autor de la sesión", async () => {
    const { a } = users!
    const { data, error } = await a.client
      .from("entries")
      .insert({ section: "news", title: "[QA] borrador", created_by: a.id })
      .select("codigo, status, published_at, created_by")
      .single()

    expect(error).toBeNull()
    expect(data!.status).toBe("draft")
    expect(data!.created_by).toBe(a.id)
    expect(data!.published_at).toBeNull()
  })

  it("otro usuario autenticado ve la entrada (comportamiento actual)", async () => {
    const { a, b } = users!
    const { data: created } = await a.client
      .from("entries")
      .insert({ section: "news", title: "[QA] visible", created_by: a.id })
      .select("codigo")
      .single()

    const { data, error } = await b.client
      .from("entries")
      .select("codigo, title")
      .eq("codigo", created!.codigo)

    expect(error).toBeNull()
    expect(data).toHaveLength(1)
  })

  it("otro usuario autenticado puede modificarla (riesgo R-04)", async () => {
    const { a, b } = users!
    const { data: created } = await a.client
      .from("entries")
      .insert({ section: "news", title: "[QA] original", created_by: a.id })
      .select("codigo")
      .single()

    const { error } = await b.client
      .from("entries")
      .update({ title: "[QA] editada por B" })
      .eq("codigo", created!.codigo)

    const { data } = await a.client
      .from("entries")
      .select("title")
      .eq("codigo", created!.codigo)
      .single()

    expect(error).toBeNull()
    expect(data!.title).toBe("[QA] editada por B")
  })

  it("otro usuario NO puede borrarla", async () => {
    const { a, b } = users!
    const { data: created } = await a.client
      .from("entries")
      .insert({ section: "news", title: "[QA] protegida", created_by: a.id })
      .select("codigo")
      .single()

    await b.client.from("entries").delete().eq("codigo", created!.codigo)

    const { data } = await a.client
      .from("entries")
      .select("codigo")
      .eq("codigo", created!.codigo)

    expect(data).toHaveLength(1)
  })

  it("el autor sí puede borrarla", async () => {
    const { a } = users!
    const { data: created } = await a.client
      .from("entries")
      .insert({ section: "news", title: "[QA] borrable", created_by: a.id })
      .select("codigo")
      .single()

    const { error } = await a.client
      .from("entries")
      .delete()
      .eq("codigo", created!.codigo)

    expect(error).toBeNull()
    const { data } = await a.client
      .from("entries")
      .select("codigo")
      .eq("codigo", created!.codigo)
    expect(data).toHaveLength(0)
  })

  it("el anónimo no puede insertar", async () => {
    const { error } = await anonClient()
      .from("entries")
      .insert({ section: "news", title: "[QA] anónimo" })
    expect(error).not.toBeNull()
  })

  it("el anónimo no ve ninguna fila", async () => {
    const { data } = await anonClient().from("entries").select("codigo").limit(5)
    expect(data ?? []).toHaveLength(0)
  })

  it("un usuario puede insertar con created_by ajeno (riesgo R-04)", async () => {
    const { a, b } = users!
    const { data, error } = await b.client
      .from("entries")
      .insert({ section: "news", title: "[QA] suplantada", created_by: a.id })
      .select("codigo")
      .single()

    expect(error).toBeNull()
    expect(data).not.toBeNull()
  })

  it("el título es obligatorio", async () => {
    const { a } = users!
    const { error } = await a.client
      .from("entries")
      .insert({ section: "news", created_by: a.id })
    expect(error).not.toBeNull()
  })

  it("updated_at se actualiza en cada modificación", async () => {
    const { a } = users!
    const { data: created } = await a.client
      .from("entries")
      .insert({ section: "news", title: "[QA] fechas", created_by: a.id })
      .select("codigo, updated_at")
      .single()

    await new Promise((r) => setTimeout(r, 50))
    await a.client
      .from("entries")
      .update({ title: "[QA] fechas 2" })
      .eq("codigo", created!.codigo)

    const { data } = await a.client
      .from("entries")
      .select("updated_at")
      .eq("codigo", created!.codigo)
      .single()

    expect(Date.parse(data!.updated_at)).toBeGreaterThan(
      Date.parse(created!.updated_at),
    )
  })
})
