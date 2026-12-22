import { afterAll, describe, expect, it } from "vitest"
import {
  ensureUser,
  isLocalSupabaseUp,
  type TestUser,
} from "../helpers/local-supabase"

const up = await isLocalSupabaseUp()
const BUCKET = "entry-media"

const users: { owner: TestUser; other: TestUser } | null = up
  ? {
      owner: await ensureUser("qa-storage@fago.test", "qa-password-123"),
      other: await ensureUser("qa-storage-2@fago.test", "qa-password-123"),
    }
  : null

const png = (bytes = 8) =>
  new Blob([new Uint8Array(bytes)], { type: "image/png" })

const unique = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`

afterAll(async () => {
  if (!users) return
  const owner = users.owner.client.storage.from(BUCKET)
  const { data } = await owner.list(users.owner.id, { limit: 100 })
  const paths = (data ?? []).map((f) => `${users!.owner.id}/${f.name}`)
  if (paths.length) await owner.remove(paths)
})

describe.skipIf(!up)("API de Storage: entry-media", () => {
  it("sube una imagen y genera una URL firmada temporal", async () => {
    const { owner } = users!
    const path = `${owner.id}/${unique("qa-ok")}`

    const upload = await owner.client.storage
      .from(BUCKET)
      .upload(path, png(), { contentType: "image/png" })
    expect(upload.error).toBeNull()

    const signed = await owner.client.storage
      .from(BUCKET)
      .createSignedUrl(path, 60)
    expect(signed.error).toBeNull()
    expect(signed.data!.signedUrl).toContain("token=")

    await owner.client.storage.from(BUCKET).remove([path])
  })

  it("rechaza archivos de más de 5 MB", async () => {
    const { owner } = users!
    const path = `${owner.id}/${unique("qa-grande")}`
    const big = new Blob([new Uint8Array(6 * 1024 * 1024)], {
      type: "image/png",
    })

    const { error } = await owner.client.storage
      .from(BUCKET)
      .upload(path, big, { contentType: "image/png" })

    expect(error).not.toBeNull()
  })

  it("rechaza tipos MIME no permitidos", async () => {
    const { owner } = users!
    const path = `${owner.id}/${unique("qa-mime")}`
    const text = new Blob(["hola"], { type: "text/plain" })

    const { error } = await owner.client.storage
      .from(BUCKET)
      .upload(path, text, { contentType: "text/plain" })

    expect(error).not.toBeNull()
  })

  it("otro usuario no puede borrar el archivo del dueño", async () => {
    const { owner, other } = users!
    const path = `${owner.id}/${unique("qa-ajeno")}`

    await owner.client.storage
      .from(BUCKET)
      .upload(path, png(), { contentType: "image/png" })

    await other.client.storage.from(BUCKET).remove([path])

    const signed = await owner.client.storage
      .from(BUCKET)
      .createSignedUrl(path, 60)
    expect(signed.data?.signedUrl).toBeTruthy()

    await owner.client.storage.from(BUCKET).remove([path])
  })

  it("otro usuario sí puede escribir en la carpeta del dueño (riesgo)", async () => {
    const { owner, other } = users!
    const path = `${owner.id}/${unique("qa-intruso")}`

    const { error } = await other.client.storage
      .from(BUCKET)
      .upload(path, png(), { contentType: "image/png" })

    expect(error).toBeNull()

    // El dueño de la carpeta puede limpiarlo.
    await owner.client.storage.from(BUCKET).remove([path])
  })
})
