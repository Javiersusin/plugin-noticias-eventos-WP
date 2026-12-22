import { beforeEach, describe, expect, it, vi } from "vitest"

// Se sustituye el cliente de Supabase para poder afirmar qué se envía.
const mocks = vi.hoisted(() => {
  const single = vi.fn()
  const select = vi.fn(() => ({ single }))
  const eq = vi.fn(() => ({ select }))
  const update = vi.fn(() => ({ eq }))
  const from = vi.fn(() => ({ update }))
  return { single, select, eq, update, from }
})

vi.mock("../../src/lib/supabase", () => ({
  supabase: { from: mocks.from },
}))

import {
  NEWS_CATEGORIES,
  avisarFagoParaProcesar,
  marcarParaPublicar,
} from "../../src/lib/wordpress"
import {
  DEFAULT_NEWS_CATEGORIES,
  WP_BASE_URL,
  parseNewsCategories,
} from "../../src/lib/config"

beforeEach(() => {
  vi.clearAllMocks()
})

describe("NEWS_CATEGORIES", () => {
  it("mapea nombres de categoría a identificadores numéricos de WordPress", () => {
    expect(Object.keys(NEWS_CATEGORIES).length).toBeGreaterThan(0)
    for (const id of Object.values(NEWS_CATEGORIES)) {
      expect(Number.isInteger(id)).toBe(true)
    }
  })
})

describe("parseNewsCategories", () => {
  it("parsea el formato nombre:id separado por comas", () => {
    expect(parseNewsCategories("Actualidad:2, Cultura:3")).toEqual({
      Actualidad: 2,
      Cultura: 3,
    })
  })

  it("parsea el formato JSON", () => {
    expect(parseNewsCategories('{"Actualidad":2,"Cultura":3}')).toEqual({
      Actualidad: 2,
      Cultura: 3,
    })
  })

  it("devuelve null con valores vacíos o inválidos", () => {
    expect(parseNewsCategories(undefined)).toBeNull()
    expect(parseNewsCategories("")).toBeNull()
    expect(parseNewsCategories("   ")).toBeNull()
    expect(parseNewsCategories("sin-dos-puntos")).toBeNull()
    expect(parseNewsCategories("{roto")).toBeNull()
  })

  it("por defecto mantiene las categorías históricas de Fago", () => {
    expect(DEFAULT_NEWS_CATEGORIES).toEqual({
      Actualidad: 2,
      Cultura: 3,
      Deportes: 4,
    })
  })
})

describe("marcarParaPublicar", () => {
  it("deja la entrada en pending_publish con marca temporal", async () => {
    mocks.single.mockResolvedValue({
      data: { id: "e1", wp_post_id: null },
      error: null,
    })

    const res = await marcarParaPublicar("e1")

    expect(mocks.from).toHaveBeenCalledWith("entries")
    const payload = mocks.update.mock.calls[0][0] as {
      status: string
      publish_requested_at: string
    }
    expect(payload.status).toBe("pending_publish")
    expect(Number.isNaN(Date.parse(payload.publish_requested_at))).toBe(false)
    expect(mocks.eq).toHaveBeenCalledWith("codigo", "e1")
    expect(res).toEqual({ ok: true, wpPostId: null, url: null })
  })

  it("propaga el error de Supabase", async () => {
    mocks.single.mockResolvedValue({
      data: null,
      error: { message: "boom" },
    })
    await expect(marcarParaPublicar("e1")).rejects.toThrow("Supabase: boom")
  })
})

describe("avisarFagoParaProcesar", () => {
  it("lanza una petición opaca a la portada del sitio", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)

    avisarFagoParaProcesar()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe(WP_BASE_URL)
    expect(init).toMatchObject({ mode: "no-cors" })
    vi.unstubAllGlobals()
  })

  it("no propaga el fallo de red", () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
    expect(() => avisarFagoParaProcesar()).not.toThrow()
    vi.unstubAllGlobals()
  })
})
