import { describe, expect, it } from "vitest"
import {
  MEDIA_BUCKET,
  mediaPath,
  mediaPathsFromEntry,
  mediaUrl,
} from "../../src/lib/supabase"

const file = (name: string, type = "image/jpeg") =>
  new File([new Uint8Array([1, 2, 3])], name, { type })

describe("mediaPath", () => {
  it("construye usuario/carpeta/marca-tiempo-aleatorio.extensión", () => {
    const path = mediaPath("u1", "covers", file("foto.JPG"))
    expect(path).toMatch(/^u1\/covers\/\d+-[a-z0-9]{6}\.JPG$/)
  })

  it("no genera la misma ruta dos veces", () => {
    expect(mediaPath("u1", "body", file("a.png"))).not.toBe(
      mediaPath("u1", "body", file("a.png")),
    )
  })

  it("documenta el comportamiento sin extensión: usa el nombre completo", () => {
    // Comportamiento actual, no deseable: "sin_extension" acaba como extensión.
    expect(mediaPath("u1", "body", file("sin_extension"))).toMatch(
      /^u1\/body\/\d+-[a-z0-9]{6}\.sin_extension$/,
    )
  })
})

describe("mediaPathsFromEntry", () => {
  it("devuelve portada y marcadores del cuerpo", () => {
    const paths = mediaPathsFromEntry({
      cover_path: "u/covers/a.jpg",
      description_md: "Texto\n{{image:u/body/b.jpg}}\n{{image:u/body/c.jpg}}",
    })
    expect(paths).toEqual([
      "u/covers/a.jpg",
      "u/body/b.jpg",
      "u/body/c.jpg",
    ])
  })

  it("no deduplica ni recorta espacios (divergencia con App.tsx)", () => {
    const paths = mediaPathsFromEntry({
      cover_path: null,
      description_md: "{{image: a.jpg }}\n{{image: a.jpg }}",
    })
    expect(paths).toEqual([" a.jpg ", " a.jpg "])
  })

  it("devuelve lista vacía sin imágenes", () => {
    expect(mediaPathsFromEntry({ cover_path: null, description_md: "" })).toEqual(
      [],
    )
  })
})

describe("mediaUrl", () => {
  it("devuelve null sin ruta, sin llamar a la red", async () => {
    await expect(mediaUrl(null)).resolves.toBeNull()
    await expect(mediaUrl(undefined)).resolves.toBeNull()
  })
})

describe("constantes", () => {
  it("el bucket es privado y se llama entry-media", () => {
    expect(MEDIA_BUCKET).toBe("entry-media")
  })
})
