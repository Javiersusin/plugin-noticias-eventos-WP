import { describe, expect, it } from "vitest"
import {
  anonClient,
  ensureUser,
  isLocalSupabaseUp,
} from "../helpers/local-supabase"

const up = await isLocalSupabaseUp()

describe.skipIf(!up)("API de autenticación (Supabase local)", () => {
  it("registra o inicia sesión y devuelve un usuario", async () => {
    const user = await ensureUser("qa-auth@fago.test", "qa-password-123")
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(user.email).toBe("qa-auth@fago.test")
  })

  it("rechaza una contraseña incorrecta", async () => {
    const client = anonClient()
    const { data, error } = await client.auth.signInWithPassword({
      email: "qa-auth@fago.test",
      password: "contraseña-incorrecta",
    })
    expect(error).not.toBeNull()
    expect(data.session).toBeNull()
  })

  it("no hay sesión sin autenticarse", async () => {
    const { data } = await anonClient().auth.getSession()
    expect(data.session).toBeNull()
  })
})
