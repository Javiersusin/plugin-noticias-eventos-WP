// @vitest-environment jsdom
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import App from "../../src/App"
import { supabase } from "../../src/lib/supabase"
import { WP_BASE_URL, SITE_EMAIL_PLACEHOLDER } from "../../src/lib/config"
import { ensureUser, isLocalSupabaseUp } from "../helpers/local-supabase"

const EMAIL = "qa-app@fago.test"
const PASSWORD = "qa-password-123"
const PREFIX = "QA " // evita caracteres especiales de userEvent ([ ] { })

const up = await isLocalSupabaseUp()
const session = up ? await ensureUser(EMAIL, PASSWORD) : null

// La app avisa a la web municipal con una petición opaca al publicar. Se
// responde en local para no generar tráfico hacia la web real.
const realFetch = globalThis.fetch
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url
  if (url.startsWith(WP_BASE_URL)) {
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  return realFetch(input as RequestInfo, init)
}) as typeof fetch

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  if (!session) return
  // Cada prueba arranca sin sesión: el formulario de acceso es entonces el
  // estado estable y no compite con la restauración asíncrona de la sesión.
  await supabase.auth.signOut()
  await session.client.from("entries").delete().like("title", `${PREFIX}%`)
})

afterAll(async () => {
  if (!session) return
  await session.client.from("entries").delete().like("title", `${PREFIX}%`)
})

/**
 * La app restaura la sesión de forma asíncrona. Al cerrar sesión en cada
 * prueba, el formulario de acceso es el estado estable.
 */
async function login() {
  const user = userEvent.setup()
  render(<App />)

  await user.type(
    await screen.findByPlaceholderText(SITE_EMAIL_PLACEHOLDER),
    EMAIL,
  )
  await user.type(screen.getByPlaceholderText("••••••••"), PASSWORD)
  await user.click(screen.getByRole("button", { name: /Iniciar sesión/i }))

  await screen.findByText(/Panel de administración/i, undefined, {
    timeout: 15_000,
  })
  return user
}

/**
 * Tarjeta (EntryCard) que contiene un elemento del panel. La raíz de la
 * tarjeta es el ancestro con `border-radius: var(--radius)`; el panel de la
 * sección usa `8px` y agrupa todas las tarjetas.
 */
function cardOf(el: Element): HTMLElement {
  return (
    (el.closest(
      "div[style*='border-radius: var(--radius)']",
    ) as HTMLElement | null) ??
    (el.parentElement as HTMLElement)
  )
}

/**
 * Pulsa un botón de la tarjeta que contiene el texto indicado. El panel puede
 * mostrar entradas de otras pruebas, así que no se asume la primera tarjeta.
 */
async function clickCardButton(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  cardText: string,
) {
  const buttons = await screen.findAllByRole(
    "button",
    { name },
    { timeout: 15_000 },
  )
  const target =
    buttons.find((button) => cardOf(button).textContent?.includes(cardText)) ??
    buttons[0]
  await user.click(target)
}

/** Tarjeta del panel que muestra el título indicado. */
async function cardWithTitle(title: string): Promise<HTMLElement> {
  return cardOf(
    await screen.findByText(title, undefined, { timeout: 15_000 }),
  )
}

describe.skipIf(!up)("Aceptación: flujos principales del gestor", () => {
  it("crea una noticia como borrador y la conserva", async () => {
    const user = await login()
    const title = `${PREFIX}Noticia borrador`

    await user.click(screen.getAllByRole("button", { name: /Añadir/ })[0])
    await screen.findByRole("heading", { name: "Nueva entrada" })

    await user.type(screen.getByLabelText(/Título/), title)
    await user.click(screen.getByRole("radio", { name: "Cultura" }))
    await user.click(screen.getByRole("button", { name: /Guardar borrador/i }))

    await screen.findByText(/Entrada guardada como borrador/i)
    expect(await screen.findByText(title)).toBeInTheDocument()

    const { data } = await session!.client
      .from("entries")
      .select("status, section, category, created_by")
      .eq("title", title)
      .single()

    expect(data).toMatchObject({
      status: "draft",
      section: "news",
      category: "Cultura",
      created_by: session!.id,
    })
  })

  it("impide guardar y publicar sin título", async () => {
    const user = await login()

    await user.click(screen.getAllByRole("button", { name: /Añadir/ })[0])
    await screen.findByRole("heading", { name: "Nueva entrada" })
    await user.click(screen.getByRole("button", { name: /Guardar y publicar/i }))

    expect(
      await screen.findByText(/El título es obligatorio/i),
    ).toBeInTheDocument()

    const { data } = await session!.client
      .from("entries")
      .select("codigo")
      .like("title", `${PREFIX}%`)
    expect(data ?? []).toHaveLength(0)
  })

  it("exige fecha al publicar un evento", async () => {
    const user = await login()

    await user.click(screen.getAllByRole("button", { name: /Añadir/ })[1])
    await screen.findByRole("heading", { name: "Nueva entrada" })

    await user.type(screen.getByLabelText(/Título/), `${PREFIX}Evento sin fecha`)
    await user.click(screen.getByRole("button", { name: /Guardar y publicar/i }))

    expect(
      await screen.findByText(/indica la fecha del evento/i),
    ).toBeInTheDocument()
  })

  it("publica, queda pendiente y se muestra publicada al completarse el puente", async () => {
    const title = `${PREFIX}Publicación de aceptación`
    const seed = await session!.client
      .from("entries")
      .insert({ section: "news", title, created_by: session!.id })
      .select("codigo")
      .single()
    expect(seed.error).toBeNull()

    const user = await login()
    await clickCardButton(user, "Publicar", title)

    await screen.findByText(/Enviado a publicar/i)
    await within(await cardWithTitle(title)).findByText("Publicando…")

    const pending = await session!.client
      .from("entries")
      .select("status, publish_requested_at")
      .eq("codigo", seed.data!.codigo)
      .single()
    expect(pending.data!.status).toBe("pending_publish")
    expect(pending.data!.publish_requested_at).not.toBeNull()

    // El plugin de WordPress procesa la cola en un máximo de dos minutos.
    // Aquí se simula su efecto para poder verificar la coherencia de la UI.
    await session!.client
      .from("entries")
      .update({
        status: "published",
        wp_post_id: 999,
        published_at: new Date().toISOString(),
      })
      .eq("codigo", seed.data!.codigo)

    cleanup()
    render(<App />)
    await screen.findByText(/Panel de administración/i, undefined, {
      timeout: 15_000,
    })

    const published = await cardWithTitle(title)
    expect(await within(published).findByText("Publicado")).toBeInTheDocument()
    expect(
      within(published).getByRole("link", { name: /^Ver/ }),
    ).toHaveAttribute("href", `${WP_BASE_URL}/?p=999`)
  })

  it("avisa si otra persona cambió la entrada mientras se editaba", async () => {
    const title = `${PREFIX}Edición en conflicto`
    const seed = await session!.client
      .from("entries")
      .insert({ section: "news", title, created_by: session!.id })
      .select("codigo")
      .single()
    expect(seed.error).toBeNull()
    const id = seed.data!.codigo as string

    const user = await login()
    await clickCardButton(user, "Editar", title)
    await screen.findByRole("heading", { name: "Editar entrada" })

    // Otra persona guarda cambios mientras el formulario está abierto.
    const { error: foreign } = await session!.client
      .from("entries")
      .update({ title: `${title} (versión ajena)` })
      .eq("codigo", id)
    expect(foreign).toBeNull()

    await user.click(screen.getByRole("button", { name: "Guardar borrador" }))
    expect(
      await screen.findByText(/Conflicto: esta entrada fue modificada/i),
    ).toBeInTheDocument()

    // No se ha pisado la versión ajena.
    const { data: current } = await session!.client
      .from("entries")
      .select("title")
      .eq("codigo", id)
      .single()
    expect(current!.title).toBe(`${title} (versión ajena)`)

    // Ya avisado, un nuevo guardado sí que sobrescribe la última versión.
    await user.click(screen.getByRole("button", { name: "Guardar borrador" }))
    await screen.findByText(/Entrada guardada como borrador/i)

    const { data: saved } = await session!.client
      .from("entries")
      .select("title")
      .eq("codigo", id)
      .single()
    expect(saved!.title).toBe(title)
  })
})
