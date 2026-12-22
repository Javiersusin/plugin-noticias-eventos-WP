import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ChangeEvent,
} from "react"
import {
  supabase,
  uploadMedia,
  mediaUrl,
  mediaPathsFromEntry,
  removeMedia,
  MEDIA_BUCKET,
  type SupabaseEntry,
} from "./lib/supabase"
import {
  NEWS_CATEGORIES,
  avisarFagoParaProcesar,
  marcarParaPublicar,
} from "./lib/wordpress"
import {
  SITE_NAME,
  SITE_SHORT_NAME,
  SITE_LOCATION,
  SITE_TAGLINE,
  SITE_FOOTER,
  SITE_EMAIL_PLACEHOLDER,
  LOGIN_IMAGE_URL,
  LOGIN_IMAGE_ALT,
  WP_BASE_URL,
  WP_SITE_LABEL,
  DEFAULT_NEWS_CATEGORY,
} from "./lib/config"

// ─── Types ────────────────────────────────────────────────────────────────────

type Screen = "login" | "dashboard" | "form"
type Section = "news" | "event"
type Status = "draft" | "pending_publish" | "published"

interface FormState {
  codigo: string | null
  section: Section
  title: string
  coverPath: string | null
  description: string
  link: string
  tags: string[]
  category: string
  eventDate: string | null
  eventLocation: string
  /** `updated_at` de la fila al abrir el formulario: control de concurrencia. */
  updatedAt: string | null
}

const NEWS_LABELS: Record<string, string> = {
  news: "Últimas Noticias",
  event: "Próximos Eventos",
}
const NEWS_ICONS: Record<string, string> = {
  news: "📰",
  event: "📅",
}
const NEWS_COLORS: Record<string, string> = {
  news: "#8B4513",
  event: "#1A3A5C",
}

const NEWS_CATEGORY_NAMES = Object.keys(NEWS_CATEGORIES) // Actualidad, Cultura, Deportes

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  })
}

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—"
  const p = madridParts(new Date(iso))
  return `${p.d} de ${MONTHS_ES[p.m]} de ${p.y}, ${String(p.h).padStart(2, "0")}:${String(p.min).padStart(2, "0")}`
}

function extractBodyPaths(description: string): string[] {
  const paths: string[] = []
  const re = /\{\{image:([^}]+)\}\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(description)) !== null) paths.push(m[1].trim())
  return paths
}

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto)
    return crypto.randomUUID()
  return Math.random().toString(36).slice(2)
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function IconSun() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" />
      <line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
      <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" />
      <line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
      <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  )
}

function IconMoon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  )
}

function IconLogout() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  )
}

function IconChevronLeft() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="15 18 9 12 15 6" />
    </svg>
  )
}

function IconUpload() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="16 16 12 12 8 16" />
      <line x1="12" y1="12" x2="12" y2="21" />
      <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" />
    </svg>
  )
}

function IconLink() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  )
}

function IconTrash() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  )
}

function IconSend() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  )
}

function IconExternal() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  )
}

// ─── Header ───────────────────────────────────────────────────────────────────

function Header({
  dark,
  onToggleDark,
  loggedIn,
  onLogout,
}: {
  dark: boolean
  onToggleDark: () => void
  loggedIn: boolean
  onLogout?: () => void
}) {
  return (
    <header
      style={{
        backgroundColor: "var(--primary)",
        color: "var(--primary-foreground)",
        borderBottom: "1px solid rgba(255,255,255,0.1)",
      }}
      className="sticky top-0 z-50"
    >
      <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 4,
              background: "rgba(255,255,255,0.15)",
              border: "1px solid rgba(255,255,255,0.25)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              fontSize: 18,
            }}
          >
            🏔️
          </div>
          <div className="min-w-0">
            <div
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 600,
                fontSize: "1.1rem",
                letterSpacing: "-0.01em",
                lineHeight: 1.1,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {SITE_NAME}
            </div>
            <div
              style={{
                fontSize: "0.65rem",
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                opacity: 0.6,
                lineHeight: 1,
              }}
            >
              {SITE_TAGLINE}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onToggleDark}
            title={dark ? "Modo claro" : "Modo oscuro"}
            style={{
              width: 34,
              height: 34,
              borderRadius: "var(--radius)",
              background: "rgba(255,255,255,0.12)",
              border: "1px solid rgba(255,255,255,0.2)",
              color: "var(--primary-foreground)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "background 0.15s",
            }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.background = "rgba(255,255,255,0.22)")
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.background = "rgba(255,255,255,0.12)")
            }
          >
            {dark ? <IconSun /> : <IconMoon />}
          </button>

          {loggedIn && onLogout && (
            <button
              onClick={onLogout}
              title="Cerrar sesión"
              style={{
                height: 34,
                padding: "0 12px",
                borderRadius: "var(--radius)",
                background: "rgba(255,255,255,0.12)",
                border: "1px solid rgba(255,255,255,0.2)",
                color: "var(--primary-foreground)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: "0.8rem",
                fontWeight: 500,
                transition: "background 0.15s",
              }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.background = "rgba(255,255,255,0.22)")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.background = "rgba(255,255,255,0.12)")
              }
            >
              <IconLogout />
              <span className="hidden sm:inline">Salir</span>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

// ─── Login Screen ─────────────────────────────────────────────────────────────

function LoginScreen({
  onLogin,
  authError,
}: {
  onLogin: (email: string, password: string) => Promise<void>
  authError: string
}) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [remember, setRemember] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(authError)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    if (!email || !password) {
      setError("Por favor completa todos los campos.")
      return
    }
    setLoading(true)
    try {
      await onLogin(email, password)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo iniciar sesión.",
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex-1 flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md">
        {/* Decorative landscape strip */}
        <div
          style={{
            height: 120,
            borderRadius: "8px 8px 0 0",
            overflow: "hidden",
            position: "relative",
          }}
        >
          <img
            src={LOGIN_IMAGE_URL}
            alt={LOGIN_IMAGE_ALT}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(to bottom, rgba(43,82,57,0.3) 0%, rgba(43,82,57,0.7) 100%)",
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 14,
              left: 20,
              color: "#fff",
              fontFamily: "var(--font-display)",
              fontSize: "1.5rem",
              fontWeight: 600,
              letterSpacing: "-0.01em",
            }}
          >
            {SITE_LOCATION}
          </div>
        </div>

        <div
          style={{
            backgroundColor: "var(--card)",
            border: "1px solid var(--border)",
            borderTop: "none",
            borderRadius: "0 0 8px 8px",
            padding: "2rem",
            boxShadow: "0 4px 24px rgba(0,0,0,0.08)",
          }}
        >
          <div style={{ marginBottom: "1.75rem" }}>
            <h1
              style={{
                fontFamily: "var(--font-display)",
                fontSize: "1.4rem",
                fontWeight: 600,
                color: "var(--foreground)",
                marginBottom: 4,
                letterSpacing: "-0.02em",
              }}
            >
              Acceso al gestor
            </h1>
            <p
              style={{ fontSize: "0.85rem", color: "var(--muted-foreground)" }}
            >
              Introduce tus credenciales de administrador.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
          >
            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "0.8rem",
                  fontWeight: 500,
                  marginBottom: 6,
                  color: "var(--foreground)",
                }}
              >
                Correo electrónico
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={SITE_EMAIL_PLACEHOLDER}
                autoComplete="email"
                style={{
                  width: "100%",
                  height: 40,
                  padding: "0 12px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--background)",
                  color: "var(--foreground)",
                  fontSize: "0.9rem",
                  outline: "none",
                  transition: "border-color 0.15s",
                }}
                onFocus={(e) =>
                  (e.currentTarget.style.borderColor = "var(--primary)")
                }
                onBlur={(e) =>
                  (e.currentTarget.style.borderColor = "var(--border)")
                }
              />
            </div>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "0.8rem",
                  fontWeight: 500,
                  marginBottom: 6,
                  color: "var(--foreground)",
                }}
              >
                Contraseña
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                style={{
                  width: "100%",
                  height: 40,
                  padding: "0 12px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--background)",
                  color: "var(--foreground)",
                  fontSize: "0.9rem",
                  outline: "none",
                  transition: "border-color 0.15s",
                }}
                onFocus={(e) =>
                  (e.currentTarget.style.borderColor = "var(--primary)")
                }
                onBlur={(e) =>
                  (e.currentTarget.style.borderColor = "var(--border)")
                }
              />
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                cursor: "pointer",
                userSelect: "none",
              }}
            >
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                style={{ accentColor: "var(--primary)", width: 14, height: 14 }}
              />
              <span
                style={{
                  fontSize: "0.82rem",
                  color: "var(--muted-foreground)",
                }}
              >
                Recordar sesión
              </span>
            </label>

            {error && (
              <div
                style={{
                  padding: "8px 12px",
                  borderRadius: "var(--radius)",
                  backgroundColor: "rgba(185, 28, 28, 0.08)",
                  border: "1px solid rgba(185, 28, 28, 0.2)",
                  color: "#b91c1c",
                  fontSize: "0.82rem",
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                height: 42,
                borderRadius: "var(--radius)",
                backgroundColor: "var(--primary)",
                color: "var(--primary-foreground)",
                border: "none",
                cursor: loading ? "not-allowed" : "pointer",
                fontFamily: "var(--font-body)",
                fontWeight: 600,
                fontSize: "0.9rem",
                letterSpacing: "0.01em",
                opacity: loading ? 0.7 : 1,
                transition: "opacity 0.15s, transform 0.1s",
                marginTop: 4,
              }}
              onMouseEnter={(e) => {
                if (!loading) e.currentTarget.style.opacity = "0.88"
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.opacity = loading ? "0.7" : "1"
              }}
            >
              {loading ? "Iniciando sesión…" : "Iniciar sesión"}
            </button>

            <p
              style={{
                fontSize: "0.7rem",
                color: "var(--muted-foreground)",
                textAlign: "center",
                marginTop: 4,
              }}
            >
              Acceso restringido. Los usuarios se dan de alta desde la
              administración.
            </p>
          </form>
        </div>
      </div>
    </main>
  )
}

// ─── Media thumb (resuelve URL firmada de Storage) ─────────────────────────────

function MediaThumb({
  path,
  alt,
  style,
}: {
  path: string | null
  alt: string
  style?: React.CSSProperties
}) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    mediaUrl(path).then((u) => {
      if (active) setUrl(u)
    })
    return () => {
      active = false
    }
  }, [path])

  if (!path) return null
  return (
    <img
      src={url ?? undefined}
      alt={alt}
      style={{ ...style, backgroundColor: "var(--muted)" }}
    />
  )
}

// ─── Event Date Picker ─────────────────────────────────────────────────────────

const WEEKDAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"]
const MONTHS_ES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
]

const MADRID_TZ = "Europe/Madrid"

type MadridParts = {
  y: number
  m: number
  d: number
  h: number
  min: number
}

/** Descompone una fecha en sus partes de reloj (hora civil) en Europe/Madrid. */
function madridParts(date: Date): MadridParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MADRID_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0")
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute") }
}

/** Devuelve la fecha de hoy en Europe/Madrid como partes de reloj. */
function todayMadrid(): MadridParts {
  return madridParts(new Date())
}

/** Construye un Date a partir de una fecha/hora civil de Europe/Madrid. */
function madridWallToDate(y: number, m: number, d: number, h: number, min: number): Date {
  const guess = Date.UTC(y, m - 1, d, h, min)
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MADRID_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(guess))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0")
  const asMadrid = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"))
  return new Date(guess - (asMadrid - guess))
}

function formatPickerDate(iso: string | null): string {
  if (!iso) return "Selecciona una fecha"
  const p = madridParts(new Date(iso))
  return `${p.d} de ${MONTHS_ES[p.m - 1]} de ${p.y}`
}

function formatPickerTime(iso: string | null): string {
  if (!iso) return "—"
  const p = madridParts(new Date(iso))
  return `${String(p.h).padStart(2, "0")}:${String(p.min).padStart(2, "0")}`
}

function IconCalendar() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  )
}

function IconChevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {dir === "left" ? (
        <polyline points="15 18 9 12 15 6" />
      ) : (
        <polyline points="9 18 15 12 9 6" />
      )}
    </svg>
  )
}

/** Selector de fecha y hora para eventos: calendario propio, accesible. */
function EventDateTimePicker({
  value,
  onChange,
  required,
  id,
}: {
  value: string | null
  onChange: (iso: string | null) => void
  required?: boolean
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectedRef = useRef<HTMLButtonElement>(null)

  const selected = value ? new Date(value) : null
  const [view, setView] = useState<Date>(() =>
    selected ? new Date(selected) : new Date(),
  )

  useEffect(() => {
    if (!open) return
    const focusTimer = window.setTimeout(() => {
      selectedRef.current?.focus() ?? triggerRef.current?.focus()
    }, 0)
    return () => window.clearTimeout(focusTimer)
  }, [open])

  useEffect(() => {
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        open &&
        panelRef.current &&
        !panelRef.current.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("touchstart", onPointerDown)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("touchstart", onPointerDown)
    }
  }, [open])

  const viewMadrid = madridParts(view)
  const year = viewMadrid.y
  const monthIdx = viewMadrid.m - 1
  const todayMad = todayMadrid()
  const todayK = `${todayMad.y}-${todayMad.m - 1}-${todayMad.d}`
  const selectedMad = selected ? madridParts(selected) : null
  const selectedK = selectedMad ? `${selectedMad.y}-${selectedMad.m - 1}-${selectedMad.d}` : null

  const firstWeekday = (new Date(year, monthIdx, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]

  const shiftMonth = (delta: number) =>
    setView((v) => {
      const p = madridParts(v)
      return madridWallToDate(p.y, p.m + delta, 1, 0, 0)
    })

  const pickDay = (day: number) => {
    const hours = selectedMad ? selectedMad.h : 12
    const minutes = selectedMad ? selectedMad.min : 0
    const next = madridWallToDate(year, monthIdx + 1, day, hours, minutes)
    onChange(next.toISOString())
  }

  const pickToday = () => {
    const t = todayMadrid()
    onChange(madridWallToDate(t.y, t.m, t.d, t.h, t.min).toISOString())
    setOpen(false)
  }

  const clear = () => {
    onChange(null)
    setOpen(false)
  }

  const setHours = (v: string) => {
    if (!selectedMad) return
    const next = madridWallToDate(
      selectedMad.y,
      selectedMad.m,
      selectedMad.d,
      Number(v),
      selectedMad.min,
    )
    onChange(next.toISOString())
  }

  const setMinutes = (v: string) => {
    if (!selectedMad) return
    const next = madridWallToDate(
      selectedMad.y,
      selectedMad.m,
      selectedMad.d,
      selectedMad.h,
      Number(v),
    )
    onChange(next.toISOString())
  }

  return (
    <div ref={panelRef} style={{ position: "relative" }}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-required={required ? true : undefined}
        aria-invalid={required && !value ? true : undefined}
        style={{
          width: "100%",
          padding: "10px 12px",
          borderRadius: "var(--radius)",
          border: `1px solid ${
            required && !value ? "#b91c1c" : "var(--border)"
          }`,
          backgroundColor: "var(--background)",
          color: value ? "var(--foreground)" : "var(--muted-foreground)",
          fontSize: "0.9rem",
          outline: "none",
          transition: "border-color 0.15s, box-shadow 0.15s",
          fontFamily: "var(--font-body)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ color: "var(--primary)", display: "inline-flex" }}>
            <IconCalendar />
          </span>
          <span>
            {value
              ? `${formatPickerDate(value)} · ${formatPickerTime(value)}`
              : "Selecciona una fecha"}
          </span>
        </span>
        <span
          style={{
            color: "var(--muted-foreground)",
            fontSize: "0.7rem",
            fontStyle: "italic",
          }}
        >
          {value ? "Cambiar" : ""}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Elegir fecha del evento"
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false)
          }}
          style={{
            position: "absolute",
            zIndex: 50,
            top: "calc(100% + 6px)",
            left: 0,
            width: "min(340px, 100%)",
            backgroundColor: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: 10,
            boxShadow: "0 16px 48px rgba(0,0,0,0.22)",
            padding: "14px",
          }}
        >
          {/* Cabecera: navegación de mes */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 10,
            }}
          >
            <button
              type="button"
              aria-label="Mes anterior"
              onClick={() => shiftMonth(-1)}
              style={calendarNavButton}
            >
              <IconChevron dir="left" />
            </button>
            <span
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 600,
                fontSize: "0.95rem",
                textTransform: "capitalize",
              }}
            >
              {MONTHS_ES[monthIdx]} {year}
            </span>
            <button
              type="button"
              aria-label="Mes siguiente"
              onClick={() => shiftMonth(1)}
              style={calendarNavButton}
            >
              <IconChevron dir="right" />
            </button>
          </div>

          {/* Grid de días */}
          <div
            role="grid"
            aria-label="Días del mes"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              gap: 2,
              marginBottom: 12,
            }}
          >
            {WEEKDAYS.map((w) => (
              <div
                key={w}
                style={{
                  textAlign: "center",
                  fontSize: "0.62rem",
                  fontWeight: 600,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  color: "var(--muted-foreground)",
                  padding: "4px 0",
                }}
              >
                {w}
              </div>
            ))}
            {cells.map((day, i) => {
              if (day === null) return <div key={`e${i}`} />
              const k = `${year}-${monthIdx}-${day}`
              const isSelected = k === selectedK
              const isToday = k === todayK
              return (
                <button
                  key={k}
                  ref={isSelected ? selectedRef : undefined}
                  type="button"
                  aria-label={`${day} de ${MONTHS_ES[monthIdx]} de ${year}`}
                  aria-pressed={isSelected}
                  onClick={() => pickDay(day)}
                  style={{
                    height: 32,
                    borderRadius: 6,
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.8rem",
                    fontFamily: "var(--font-body)",
                    backgroundColor: isSelected
                      ? "var(--primary)"
                      : isToday
                        ? "rgba(43,82,57,0.12)"
                        : "transparent",
                    color: isSelected
                      ? "var(--primary-foreground)"
                      : isToday
                        ? "var(--primary)"
                        : "var(--foreground)",
                    fontWeight: isSelected || isToday ? 700 : 400,
                    boxShadow:
                      isToday && !isSelected
                        ? "inset 0 0 0 1px var(--primary)"
                        : "none",
                  }}
                >
                  {day}
                </button>
              )
            })}
          </div>

          {/* Hora */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <span
              style={{
                fontSize: "0.75rem",
                color: "var(--muted-foreground)",
                marginRight: "auto",
              }}
            >
              Hora del evento
            </span>
            <label style={{ ...visuallyHidden }} htmlFor="ev-date-h">
              Hora
            </label>
            <select
              id="ev-date-h"
              value={selectedMad ? String(selectedMad.h) : "12"}
              onChange={(e) => setHours(e.target.value)}
              disabled={!selected}
              style={selectStyle}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}
                </option>
              ))}
            </select>
            <span style={{ color: "var(--muted-foreground)" }}>:</span>
            <label style={{ ...visuallyHidden }} htmlFor="ev-date-m">
              Minutos
            </label>
            <select
              id="ev-date-m"
              value={selectedMad ? String(selectedMad.min) : "0"}
              onChange={(e) => setMinutes(e.target.value)}
              disabled={!selected}
              style={selectStyle}
            >
              {Array.from({ length: 12 }, (_, m) => (
                <option key={m} value={m * 5}>
                  {String(m * 5).padStart(2, "0")}
                </option>
              ))}
            </select>
          </div>

          {/* Acciones */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderTop: "1px solid var(--border)",
              paddingTop: 10,
            }}
          >
            <button
              type="button"
              onClick={clear}
              style={{ ...calendarTextButton, color: "#b91c1c" }}
            >
              Limpiar
            </button>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                onClick={pickToday}
                style={calendarTextButton}
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  ...calendarTextButton,
                  fontWeight: 700,
                  color: "var(--primary)",
                }}
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const calendarNavButton: React.CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: 6,
  border: "1px solid var(--border)",
  background: "transparent",
  color: "var(--muted-foreground)",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
}

const calendarTextButton: React.CSSProperties = {
  background: "transparent",
  border: "none",
  color: "var(--foreground)",
  fontSize: "0.75rem",
  fontFamily: "var(--font-body)",
  cursor: "pointer",
  padding: "4px 8px",
  borderRadius: 4,
}

const selectStyle: React.CSSProperties = {
  height: 32,
  padding: "0 6px",
  borderRadius: 6,
  border: "1px solid var(--border)",
  backgroundColor: "var(--background)",
  color: "var(--foreground)",
  fontSize: "0.8rem",
  fontFamily: "var(--font-body)",
  cursor: "pointer",
}

const visuallyHidden: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
}

// ─── Entry Card ───────────────────────────────────────────────────────────────

function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = "Cancelar",
  tone = "primary",
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  tone?: "primary" | "danger"
  onConfirm: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  const cancel = () => {
    ref.current?.close()
    onClose()
  }

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <div
        style={{
          padding: "22px 24px 8px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <h3
          id="confirm-dialog-title"
          style={{
            margin: 0,
            fontFamily: "var(--font-display)",
            fontSize: "1.15rem",
            fontWeight: 600,
            lineHeight: 1.3,
          }}
        >
          {title}
        </h3>
        <p
          id="confirm-dialog-message"
          style={{
            margin: 0,
            fontSize: "0.85rem",
            lineHeight: 1.55,
            color: "var(--muted-foreground)",
          }}
        >
          {message}
        </p>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          gap: 8,
          padding: "14px 24px 20px",
        }}
      >
        <button
          type="button"
          onClick={cancel}
          autoFocus
          style={{
            height: 34,
            padding: "0 16px",
            borderRadius: 6,
            border: "1px solid var(--border)",
            background: "transparent",
            color: "var(--foreground)",
            fontSize: "0.8rem",
            fontWeight: 500,
            cursor: "pointer",
            fontFamily: "var(--font-body)",
          }}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            ref.current?.close()
            onConfirm()
          }}
          style={{
            height: 34,
            padding: "0 16px",
            borderRadius: 6,
            border: "none",
            background: tone === "danger" ? "#b91c1c" : "var(--accent)",
            color: "#fff",
            fontSize: "0.8rem",
            fontWeight: 600,
            cursor: "pointer",
            fontFamily: "var(--font-body)",
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}

function StatusBadge({ status }: { status: Status }) {
  const published = status === "published"
  const pending = status === "pending_publish"
  return (
    <span
      style={{
        fontSize: "0.65rem",
        fontWeight: 700,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        padding: "2px 7px",
        borderRadius: 999,
        backgroundColor: published
          ? "rgba(22,101,52,0.12)"
          : pending
            ? "rgba(202,138,4,0.14)"
            : "rgba(180,83,9,0.12)",
        color: published ? "#166534" : pending ? "#a16207" : "#92400e",
      }}
    >
      {published ? "Publicado" : pending ? "Publicando…" : "Borrador"}
    </span>
  )
}

function EntryCard({
  entry,
  onEdit,
  onDelete,
  onPublish,
  publishing,
}: {
  entry: SupabaseEntry
  onEdit: (entry: SupabaseEntry) => void
  onDelete: (entry: SupabaseEntry) => void
  onPublish: (entry: SupabaseEntry) => Promise<void>
  publishing: boolean
}) {
  const [hover, setHover] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirming, setConfirming] = useState<"delete" | "publish" | null>(
    null,
  )
  const isEvent = entry.section === "event"

  const handleDelete = async () => {
    if (deleting) return
    setDeleting(true)
    try {
      await onDelete(entry)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div
      style={{
        backgroundColor: hover ? "var(--secondary)" : "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius)",
        overflow: "hidden",
        cursor: "pointer",
        transition: "background 0.15s, box-shadow 0.15s",
        boxShadow: hover ? "0 2px 12px rgba(0,0,0,0.07)" : "none",
        display: "flex",
        flexDirection: "column",
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        style={{
          height: 120,
          overflow: "hidden",
          flexShrink: 0,
          backgroundColor: "var(--muted)",
        }}
      >
        <MediaThumb
          path={entry.cover_path}
          alt={entry.title}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transition: "transform 0.3s",
          }}
        />
      </div>
      <div
        style={{
          padding: "12px 14px",
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div
          style={{
            display: "flex",
            gap: 6,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              fontSize: "0.65rem",
              fontWeight: 600,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              padding: "2px 6px",
              borderRadius: 3,
              backgroundColor: `rgba(43,82,57,0.1)`,
              color: "var(--primary)",
            }}
          >
            {entry.category}
          </span>
          <StatusBadge status={entry.status} />
        </div>
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 600,
            fontSize: "0.95rem",
            lineHeight: 1.35,
            color: "var(--card-foreground)",
          }}
        >
          {entry.title}
        </div>
        <div
          style={{
            fontSize: "0.75rem",
            color: "var(--muted-foreground)",
            marginTop: "auto",
          }}
        >
          {isEvent
            ? formatDateTime(entry.event_date)
            : formatDate(entry.published_at ?? entry.updated_at)}
        </div>
      </div>
      <div
        style={{
          padding: "8px 14px",
          borderTop: "1px solid var(--border)",
          display: "flex",
          gap: 8,
          alignItems: "center",
        }}
      >
        <button
          onClick={() => onEdit(entry)}
          style={{
            flex: 1,
            height: 28,
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "transparent",
            color: "var(--foreground)",
            fontSize: "0.75rem",
            fontWeight: 500,
            cursor: "pointer",
            transition: "background 0.12s",
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.background = "var(--muted)")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.background = "transparent")
          }
        >
          Editar
        </button>
        {(entry.status === "draft" || entry.status === "pending_publish") && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (entry.status === "pending_publish") {
                setConfirming("publish")
              } else {
                onPublish(entry)
              }
            }}
            disabled={publishing}
            title={
              entry.status === "pending_publish"
                ? "Reenviar la publicación a WordPress"
                : "Publicar en WordPress"
            }
            style={{
              height: 28,
              padding: "0 10px",
              borderRadius: 4,
              backgroundColor: "var(--accent)",
              color: "var(--accent-foreground)",
              border: "none",
              cursor: publishing ? "wait" : "pointer",
              fontSize: "0.72rem",
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: 5,
              opacity: publishing ? 0.7 : 1,
            }}
          >
            <IconSend />
            {publishing
              ? "…"
              : entry.status === "pending_publish"
                ? "Reenviar"
                : "Publicar"}
          </button>
        )}
        {entry.status === "published" && entry.wp_post_id && (
          <a
            href={`${WP_BASE_URL}/?p=${entry.wp_post_id}`}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={`Ver en ${WP_SITE_LABEL}`}
            style={{
              height: 28,
              padding: "0 10px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--muted-foreground)",
              fontSize: "0.72rem",
              fontWeight: 500,
              textDecoration: "none",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              cursor: "pointer",
            }}
          >
            Ver <IconExternal />
          </a>
        )}
        <button
          onClick={() => setConfirming("delete")}
          title="Eliminar"
          disabled={deleting}
          style={{
            width: 28,
            height: 28,
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "transparent",
            color: "var(--muted-foreground)",
            cursor: deleting ? "wait" : "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "color 0.12s, background 0.12s",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = "#b91c1c"
            e.currentTarget.style.background = "rgba(185,28,28,0.07)"
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = "var(--muted-foreground)"
            e.currentTarget.style.background = "transparent"
          }}
        >
          <IconTrash />
        </button>
      </div>
      {confirming === "delete" && (
        <ConfirmDialog
          open
          tone="danger"
          title="Eliminar entrada"
          message={`Se eliminará «${entry.title}» de la plataforma y, si ya estaba publicada, también de ${WP_SITE_LABEL}. Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          cancelLabel="Cancelar"
          onConfirm={() => {
            setConfirming(null)
            handleDelete()
          }}
          onClose={() => setConfirming(null)}
        />
      )}
      {confirming === "publish" && (
        <ConfirmDialog
          open
          title="Reenviar publicación"
          message={`«${entry.title}» ya está en cola de publicación. WordPress la publicará en unos minutos. ¿Quieres reenviarla ahora?`}
          confirmLabel="Reenviar"
          cancelLabel="Cancelar"
          onConfirm={() => {
            setConfirming(null)
            onPublish(entry)
          }}
          onClose={() => setConfirming(null)}
        />
      )}
    </div>
  )
}

// ─── Section Panel ────────────────────────────────────────────────────────────

function SectionPanel({
  section,
  entries,
  onAdd,
  onEdit,
  onDelete,
  onPublish,
  publishingId,
}: {
  section: Section
  entries: SupabaseEntry[]
  onAdd: (section: Section) => void
  onEdit: (entry: SupabaseEntry) => void
  onDelete: (entry: SupabaseEntry) => Promise<void>
  onPublish: (entry: SupabaseEntry) => Promise<void>
  publishingId: string | null
}) {
  const meta = NEWS_LABELS[section]
  const PAGE_SIZE = 8
  const sectionEntries = entries
    .filter((e) => e.section === section)
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
  const totalPages = Math.max(1, Math.ceil(sectionEntries.length / PAGE_SIZE))
  const [page, setPage] = useState(1)
  useEffect(() => {
    setPage((p) => Math.min(p, totalPages))
  }, [totalPages])
  const visible = sectionEntries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  // Números de página visibles (ventana alrededor de la actual) con saltos "…".
  const pageItems: (number | "…")[] = (() => {
    const nums = Array.from(
      new Set([1, totalPages, page - 1, page, page + 1]),
    )
      .filter((n) => n >= 1 && n <= totalPages)
      .sort((a, b) => a - b)
    const items: (number | "…")[] = []
    let last = 0
    for (const n of nums) {
      if (last && n - last > 1) items.push("…")
      items.push(n)
      last = n
    }
    return items
  })()

  return (
    <div
      style={{
        backgroundColor: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "18px 20px 14px",
          borderBottom: "1px solid var(--border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              width: 38,
              height: 38,
              borderRadius: 8,
              backgroundColor: "var(--background)",
              border: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
              flexShrink: 0,
            }}
          >
            {NEWS_ICONS[section]}
          </span>
          <div>
            <div
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 600,
                fontSize: "1.05rem",
                color: "var(--foreground)",
                letterSpacing: "-0.01em",
              }}
            >
              {meta}
            </div>
            <div
              style={{ fontSize: "0.72rem", color: "var(--muted-foreground)" }}
            >
              {sectionEntries.length}{" "}
              {sectionEntries.length === 1 ? "entrada" : "entradas"}
            </div>
          </div>
        </div>

        <button
          onClick={() => onAdd(section)}
          style={{
            height: 34,
            padding: "0 14px",
            borderRadius: "var(--radius)",
            backgroundColor: "var(--primary)",
            color: "var(--primary-foreground)",
            border: "none",
            cursor: "pointer",
            fontFamily: "var(--font-body)",
            fontWeight: 600,
            fontSize: "0.82rem",
            letterSpacing: "0.01em",
            whiteSpace: "nowrap",
            display: "flex",
            alignItems: "center",
            gap: 5,
            transition: "opacity 0.15s",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.opacity = "0.85")}
          onMouseLeave={(e) => (e.currentTarget.style.opacity = "1")}
        >
          <span style={{ fontSize: "1rem", lineHeight: 1 }}>+</span>
          Añadir
        </button>
      </div>

      <div style={{ padding: "16px 20px 20px" }}>
        {sectionEntries.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              padding: "32px 0",
              color: "var(--muted-foreground)",
              fontSize: "0.85rem",
            }}
          >
            <div style={{ fontSize: "2rem", marginBottom: 8, opacity: 0.4 }}>
              {NEWS_ICONS[section]}
            </div>
            Sin entradas todavía
          </div>
        ) : (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                gap: 12,
              }}
            >
              {visible.map((entry) => (
                <EntryCard
                  key={entry.codigo}
                  entry={entry}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  onPublish={onPublish}
                  publishing={publishingId === entry.codigo}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <nav
                aria-label={`Paginación de ${meta.toLowerCase()}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  marginTop: 18,
                }}
              >
                <button
                  type="button"
                  aria-label="Página anterior"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 6,
                    border: "1px solid var(--border)",
                    background: "transparent",
                    color: "var(--muted-foreground)",
                    cursor: page <= 1 ? "default" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: page <= 1 ? 0.4 : 1,
                    fontFamily: "var(--font-body)",
                  }}
                >
                  <IconChevron dir="left" />
                </button>

                {pageItems.map((item, i) =>
                  item === "…" ? (
                    <span
                      key={`e${i}`}
                      style={{
                        color: "var(--muted-foreground)",
                        fontSize: "0.85rem",
                        padding: "0 2px",
                      }}
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      aria-label={`Ir a la página ${item}`}
                      aria-current={item === page ? "page" : undefined}
                      onClick={() => setPage(item)}
                      style={{
                        minWidth: 30,
                        height: 30,
                        padding: "0 8px",
                        borderRadius: 6,
                        border:
                          item === page
                            ? "1px solid var(--primary)"
                            : "1px solid var(--border)",
                        background:
                          item === page ? "var(--primary)" : "transparent",
                        color:
                          item === page
                            ? "var(--primary-foreground)"
                            : "var(--foreground)",
                        cursor: "pointer",
                        fontSize: "0.8rem",
                        fontWeight: item === page ? 700 : 400,
                        fontFamily: "var(--font-body)",
                      }}
                    >
                      {item}
                    </button>
                  ),
                )}

                <button
                  type="button"
                  aria-label="Página siguiente"
                  disabled={page >= totalPages}
                  onClick={() =>
                    setPage((p) => Math.min(totalPages, p + 1))
                  }
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 6,
                    border: "1px solid var(--border)",
                    background: "transparent",
                    color: "var(--muted-foreground)",
                    cursor: page >= totalPages ? "default" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: page >= totalPages ? 0.4 : 1,
                    fontFamily: "var(--font-body)",
                  }}
                >
                  <IconChevron dir="right" />
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

function Dashboard({
  entries,
  onAdd,
  onEdit,
  onDelete,
  onPublish,
  publishingId,
  notification,
}: {
  entries: SupabaseEntry[]
  onAdd: (section: Section) => void
  onEdit: (entry: SupabaseEntry) => void
  onDelete: (entry: SupabaseEntry) => Promise<void>
  onPublish: (entry: SupabaseEntry) => Promise<void>
  publishingId: string | null
  notification: string | null
}) {
  return (
    <main className="flex-1 max-w-6xl mx-auto w-full px-5 sm:px-8 py-10">
      <div style={{ marginBottom: "2rem" }}>
        <h2
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "clamp(1.5rem, 3vw, 2rem)",
            fontWeight: 600,
            color: "var(--foreground)",
            letterSpacing: "-0.025em",
            lineHeight: 1.2,
            marginBottom: 6,
          }}
        >
          Panel de administración
        </h2>
        <p style={{ fontSize: "0.875rem", color: "var(--muted-foreground)" }}>
          Gestiona las noticias y eventos que se publican en la web municipal de{" "}
          {SITE_SHORT_NAME}.
        </p>
      </div>

      {notification && (
        <div
          style={{
            marginBottom: "1.5rem",
            padding: "12px 16px",
            borderRadius: "var(--radius)",
            backgroundColor: "rgba(22,101,52,0.09)",
            border: "1px solid rgba(22,101,52,0.25)",
            color: "#166534",
            fontSize: "0.85rem",
          }}
        >
          {notification}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        {(["news", "event"] as Section[]).map((section) => (
          <SectionPanel
            key={section}
            section={section}
            entries={entries}
            onAdd={onAdd}
            onEdit={onEdit}
            onDelete={onDelete}
            onPublish={onPublish}
            publishingId={publishingId}
          />
        ))}
      </div>
    </main>
  )
}

// ─── Toast ────────────────────────────────────────────────────────────────────

function Toast({
  message,
  tone,
}: {
  message: string
  tone: "success" | "error"
}) {
  const ok = tone === "success"
  return (
    <div
      style={{
        position: "fixed",
        bottom: 20,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 100,
        maxWidth: "92vw",
        padding: "11px 18px",
        borderRadius: "var(--radius)",
        backgroundColor: ok ? "var(--primary)" : "#b91c1c",
        color: ok ? "var(--primary-foreground)" : "#fff",
        fontSize: "0.85rem",
        fontWeight: 500,
        boxShadow: "0 8px 30px rgba(0,0,0,0.25)",
        display: "flex",
        alignItems: "center",
        gap: 8,
      }}
    >
      {ok ? "✓" : "⚠"} {message}
    </div>
  )
}

// ─── Creation / Edit Form ─────────────────────────────────────────────────────

function ContentForm({
  form,
  userId,
  onSave,
  onCancel,
  publishing,
}: {
  form: FormState
  userId: string
  onSave: (f: FormState, action: "draft" | "publish") => Promise<void>
  onCancel: () => void
  publishing: boolean
}) {
  const [state, setState] = useState<FormState>(form)
  const [coverPreview, setCoverPreview] = useState<string | null>(null)
  const [coverBusy, setCoverBusy] = useState(false)
  const [bodyBusy, setBodyBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [bodyThumbs, setBodyThumbs] = useState<Record<string, string | null>>(
    {},
  )
  const coverInputRef = useRef<HTMLInputElement>(null)
  const bodyInputRef = useRef<HTMLInputElement>(null)
  const descriptionRef = useRef<HTMLTextAreaElement>(null)

  const isEvent = state.section === "event"

  // Carga URL firmada de la foto de portada existente
  useEffect(() => {
    if (state.coverPath) mediaUrl(state.coverPath).then(setCoverPreview)
  }, [state.coverPath])

  // Carga thumbnails de las imágenes del cuerpo existentes
  useEffect(() => {
    const paths = extractBodyPaths(state.description)
    paths.forEach((path) => {
      if (bodyThumbs[path] === undefined) {
        mediaUrl(path).then((url) =>
          setBodyThumbs((t) => ({ ...t, [path]: url })),
        )
      }
    })
  }, [state.description])

  const handleCoverUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setCoverBusy(true)
    setError("")
    try {
      const oldCover = state.coverPath
      const path = await uploadMedia(userId, "covers", file)
      if (oldCover && oldCover !== path) await removeMedia([oldCover])
      setState((s) => ({ ...s, coverPath: path }))
      setCoverPreview(await mediaUrl(path))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al subir la imagen.")
    } finally {
      setCoverBusy(false)
      if (coverInputRef.current) coverInputRef.current.value = ""
    }
  }

  const handleBodyUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setBodyBusy(true)
    setError("")
    try {
      const inserted: string[] = []
      for (const file of Array.from(files)) {
        const path = await uploadMedia(userId, "body", file)
        inserted.push(`{{image:${path}}}`)
      }
      setState((s) => ({
        ...s,
        description: `${s.description}${
          s.description ? "\n" : ""
        }${inserted.join("\n")}`,
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al subir la imagen.")
    } finally {
      setBodyBusy(false)
      if (bodyInputRef.current) bodyInputRef.current.value = ""
    }
  }

  const insertBodyMarker = useCallback(() => {
    bodyInputRef.current?.click()
  }, [])

  const [tagInput, setTagInput] = useState("")

  const addTag = (raw: string) => {
    const tag = raw.trim().replace(/^#/, "").replace(/,$/, "")
    if (!tag) return
    setState((s) =>
      s.tags.some((t) => t.toLowerCase() === tag.toLowerCase())
        ? s
        : { ...s, tags: [...s.tags, tag] },
    )
  }

  const removeTag = (tag: string) => {
    setState((s) => ({ ...s, tags: s.tags.filter((t) => t !== tag) }))
  }

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault()
      addTag(tagInput)
      setTagInput("")
    } else if (e.key === "Backspace" && !tagInput && state.tags.length) {
      removeTag(state.tags[state.tags.length - 1])
    }
  }

  const removeBodyImage = (path: string) => {
    setState((s) => ({
      ...s,
      description: s.description
        .split("\n")
        .filter((line) => line.trim() !== `{{image:${path}}}`)
        .join("\n"),
    }))
    // El archivo queda sin referencias: lo borramos del bucket (best-effort).
    removeMedia([path])
  }

  const handleSubmit = async (action: "draft" | "publish") => {
    setError("")
    if (!state.title.trim()) {
      setError("El título es obligatorio.")
      return
    }
    if (action === "publish" && isEvent && !state.eventDate) {
      setError("Para publicar un evento indica la fecha del evento.")
      return
    }
    setSaving(true)
    try {
      await onSave(state, action)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar.")
      setSaving(false)
    }
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "10px 12px",
    borderRadius: "var(--radius)",
    border: "1px solid var(--border)",
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    fontSize: "0.9rem",
    outline: "none",
    transition: "border-color 0.15s",
    fontFamily: "var(--font-body)",
  }

  const labelStyle: React.CSSProperties = {
    display: "block",
    fontSize: "0.8rem",
    fontWeight: 500,
    marginBottom: 6,
    color: "var(--foreground)",
  }

  const optionalBadge = (
    <span
      style={{
        fontSize: "0.7rem",
        fontWeight: 400,
        color: "var(--muted-foreground)",
        marginLeft: 4,
      }}
    >
      (opcional)
    </span>
  )

  const requiredBadge = (
    <span
      style={{
        fontSize: "0.7rem",
        fontWeight: 600,
        color: "var(--accent)",
        marginLeft: 4,
      }}
    >
      * Requerido
    </span>
  )

  const bodyPaths = extractBodyPaths(state.description)

  return (
    <main className="flex-1 max-w-3xl mx-auto w-full px-5 sm:px-8 py-10">
      <div style={{ marginBottom: "2rem" }}>
        <button
          onClick={onCancel}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            fontSize: "0.8rem",
            color: "var(--muted-foreground)",
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: 0,
            marginBottom: 14,
            transition: "color 0.12s",
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.color = "var(--foreground)")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.color = "var(--muted-foreground)")
          }
        >
          <IconChevronLeft />
          Volver al panel
        </button>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginBottom: 4,
          }}
        >
          <span style={{ fontSize: "1.3rem" }}>
            {NEWS_ICONS[state.section]}
          </span>
          <span
            style={{
              fontSize: "0.78rem",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--muted-foreground)",
            }}
          >
            {NEWS_LABELS[state.section]}
          </span>
        </div>
        <h2
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "clamp(1.4rem, 2.5vw, 1.9rem)",
            fontWeight: 600,
            color: "var(--foreground)",
            letterSpacing: "-0.02em",
            lineHeight: 1.2,
          }}
        >
          {state.codigo ? "Editar entrada" : "Nueva entrada"}
        </h2>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          handleSubmit("draft")
        }}
        style={{ display: "flex", flexDirection: "column", gap: 20 }}
      >
        {/* Sección (noticia / evento) — editable solo al crear */}
        {!state.codigo && (
          <div>
            <label style={labelStyle}>Tipo de contenido</label>
            <div style={{ display: "flex", gap: 8 }}>
              {(["news", "event"] as Section[]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() =>
                    setState((s) => ({
                      ...s,
                      section: sec,
                      tags: sec === "event" ? [] : s.tags,
                    }))
                  }
                  style={{
                    flex: 1,
                    height: 42,
                    borderRadius: "var(--radius)",
                    border:
                      state.section === sec
                        ? "2px solid var(--primary)"
                        : "1px solid var(--border)",
                    backgroundColor:
                      state.section === sec
                        ? "var(--primary)"
                        : "var(--background)",
                    color:
                      state.section === sec
                        ? "var(--primary-foreground)"
                        : "var(--foreground)",
                    fontSize: "0.85rem",
                    fontWeight: state.section === sec ? 600 : 400,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    fontFamily: "var(--font-body)",
                  }}
                >
                  <span>{NEWS_ICONS[sec]}</span> {NEWS_LABELS[sec]}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Título — obligatorio */}
        <div>
          <label style={labelStyle} htmlFor="entry-title">
            Título {requiredBadge}
          </label>
          <input
            id="entry-title"
            type="text"
            value={state.title}
            onChange={(e) => {
              setState((s) => ({ ...s, title: e.target.value }))
              setError("")
            }}
            placeholder="Introduce el título de la entrada…"
            style={inputStyle}
            required
          />
        </div>

        {/* Categoría / datos específicos */}
        {!isEvent ? (
          <div>
            <div
              role="radiogroup"
              aria-label="Categoría"
              style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
            >
              {NEWS_CATEGORY_NAMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={state.category === name}
                  onClick={() => setState((s) => ({ ...s, category: name }))}
                  style={{
                    height: 32,
                    padding: "0 14px",
                    borderRadius: 20,
                    border:
                      state.category === name
                        ? "1.5px solid var(--primary)"
                        : "1px solid var(--border)",
                    background:
                      state.category === name
                        ? "var(--primary)"
                        : "transparent",
                    color:
                      state.category === name
                        ? "var(--primary-foreground)"
                        : "var(--foreground)",
                    fontSize: "0.8rem",
                    fontWeight: state.category === name ? 600 : 400,
                    cursor: "pointer",
                    transition: "all 0.15s",
                    fontFamily: "var(--font-body)",
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div>
              <label style={labelStyle} htmlFor="event-date-picker">
                Fecha del evento {requiredBadge}
              </label>
              <EventDateTimePicker
                id="event-date-picker"
                value={state.eventDate}
                onChange={(iso) => setState((s) => ({ ...s, eventDate: iso }))}
                required
              />
            </div>
            <div>
              <label style={labelStyle} htmlFor="event-location">
                Lugar {optionalBadge}
              </label>
              <input
                id="event-location"
                type="text"
                value={state.eventLocation}
                onChange={(e) =>
                  setState((s) => ({ ...s, eventLocation: e.target.value }))
                }
                placeholder="Salón de plenos, frontón, ermita…"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle} htmlFor="event-category">
                Categoría de evento {optionalBadge}
              </label>
              <input
                id="event-category"
                type="text"
                value={state.category}
                onChange={(e) =>
                  setState((s) => ({ ...s, category: e.target.value }))
                }
                placeholder="Cultura, Deporte, Fiestas…"
                style={inputStyle}
              />
              <p
                style={{
                  fontSize: "0.7rem",
                  color: "var(--muted-foreground)",
                  marginTop: 4,
                }}
              >
                Se asocia a la taxonomía de eventos de WordPress; si no existe,
                se crea.
              </p>
            </div>
          </>
        )}

        {/* Photo upload */}
        <div>
          <label style={labelStyle}>Foto principal {optionalBadge}</label>
          <div
            onClick={() => {
              if (!coverBusy) coverInputRef.current?.click()
            }}
            style={{
              border: "2px dashed var(--border)",
              borderRadius: "var(--radius)",
              overflow: "hidden",
              cursor: coverBusy ? "wait" : "pointer",
              minHeight: coverPreview ? "auto" : 120,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
              transition: "border-color 0.15s, opacity 0.15s",
              backgroundColor: "var(--background)",
              opacity: coverBusy ? 0.5 : 1,
            }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.borderColor = "var(--primary)")
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.borderColor = "var(--border)")
            }
          >
            {coverPreview ? (
              <>
                <img
                  src={coverPreview}
                  alt="Vista previa"
                  style={{
                    width: "100%",
                    maxHeight: 220,
                    objectFit: "cover",
                    display: "block",
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: "rgba(0,0,0,0)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    transition: "background 0.2s",
                  }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.background = "rgba(0,0,0,0.35)")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background = "rgba(0,0,0,0)")
                  }
                >
                  <span
                    style={{
                      color: "#fff",
                      fontSize: "0.8rem",
                      fontWeight: 600,
                      opacity: 0,
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                  >
                    {coverBusy ? "Subiendo…" : "Cambiar imagen"}
                  </span>
                </div>
              </>
            ) : (
              <div
                style={{
                  padding: 24,
                  textAlign: "center",
                  color: "var(--muted-foreground)",
                }}
              >
                <div style={{ marginBottom: 8, opacity: 0.5 }}>
                  <IconUpload />
                </div>
                <div style={{ fontSize: "0.82rem", fontWeight: 500 }}>
                  {coverBusy
                    ? "Subiendo imagen…"
                    : "Haz clic para subir una imagen"}
                </div>
                <div style={{ fontSize: "0.72rem", marginTop: 2 }}>
                  JPG, PNG, WebP — máx. 5 MB
                </div>
              </div>
            )}
          </div>
          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={handleCoverUpload}
          />
        </div>

        {/* Description con imágenes intercaladas */}
        <div>
          <label style={labelStyle} htmlFor="entry-description">
            Descripción {optionalBadge}
          </label>
          <textarea
            ref={descriptionRef}
            id="entry-description"
            value={state.description}
            onChange={(e) =>
              setState((s) => ({ ...s, description: e.target.value }))
            }
            placeholder={
              isEvent
                ? "Descripción del evento…"
                : 'Escribe aquí el cuerpo del texto…\n\nPara intercalar fotos, usa el botón "Añadir imagen al texto" y se insertará un marcador en el cursor.'
            }
            rows={8}
            style={{
              ...inputStyle,
              resize: "vertical",
              lineHeight: 1.65,
              minHeight: 160,
            }}
          />

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              marginTop: 8,
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={insertBodyMarker}
              disabled={bodyBusy}
              style={{
                height: 30,
                padding: "0 12px",
                borderRadius: 4,
                border: "1px dashed var(--border)",
                background: "transparent",
                color: "var(--foreground)",
                fontSize: "0.75rem",
                fontWeight: 500,
                cursor: bodyBusy ? "wait" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontFamily: "var(--font-body)",
              }}
            >
              <IconUpload />
              {bodyBusy ? "Subiendo…" : "Añadir imagen al texto"}
            </button>
            <span
              style={{ fontSize: "0.7rem", color: "var(--muted-foreground)" }}
            >
              {bodyPaths.length}{" "}
              {bodyPaths.length === 1
                ? "imagen intercalada"
                : "imágenes intercaladas"}
            </span>
          </div>
          <input
            ref={bodyInputRef}
            type="file"
            accept="image/*"
            multiple
            style={{ display: "none" }}
            onChange={handleBodyUpload}
          />

          {bodyPaths.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                marginTop: 10,
              }}
            >
              {bodyPaths.map((path) => (
                <div
                  key={path}
                  style={{
                    position: "relative",
                    width: 56,
                    height: 56,
                    borderRadius: 6,
                    overflow: "hidden",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--muted)",
                  }}
                >
                  <img
                    src={bodyThumbs[path] ?? undefined}
                    alt="Imagen del cuerpo"
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => removeBodyImage(path)}
                    title="Quitar esta imagen"
                    style={{
                      position: "absolute",
                      top: 2,
                      right: 2,
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      backgroundColor: "rgba(0,0,0,0.55)",
                      color: "#fff",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "0.7rem",
                      lineHeight: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Link */}
        <div>
          <label style={labelStyle} htmlFor="entry-link">
            Enlace de interés {optionalBadge}
          </label>
          <div style={{ position: "relative" }}>
            <span
              style={{
                position: "absolute",
                left: 10,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--muted-foreground)",
                pointerEvents: "none",
              }}
            >
              <IconLink />
            </span>
            <input
              id="entry-link"
              type="url"
              value={state.link}
              onChange={(e) =>
                setState((s) => ({ ...s, link: e.target.value }))
              }
              placeholder="https://…"
              style={{ ...inputStyle, paddingLeft: 34 }}
            />
          </div>
        </div>

        {/* Tags — solo noticias */}
        {!isEvent && (
          <div>
            <label style={labelStyle} htmlFor="entry-tags">
              Etiquetas {optionalBadge}
            </label>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 8,
            }}
          >
            {state.tags.map((tag) => (
              <span
                key={tag}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  height: 30,
                  padding: "0 6px 0 12px",
                  borderRadius: 20,
                  backgroundColor: "var(--secondary)",
                  border: "1px solid var(--border)",
                  fontSize: "0.78rem",
                  fontWeight: 500,
                  color: "var(--foreground)",
                }}
              >
                {tag}
                <button
                  type="button"
                  onClick={() => removeTag(tag)}
                  title="Quitar etiqueta"
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: "50%",
                    border: "none",
                    cursor: "pointer",
                    backgroundColor: "var(--muted-foreground)",
                    color: "var(--muted)",
                    fontSize: "0.65rem",
                    lineHeight: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
          <input
            id="entry-tags"
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={handleTagKeyDown}
            onBlur={() => {
              if (tagInput) {
                addTag(tagInput)
                setTagInput("")
              }
            }}
            placeholder="Escribe una etiqueta y pulsa Enter (ej. senderismo, fotografía…)"
            style={inputStyle}
          />
          </div>
        )}

        {error && (
          <div
            style={{
              padding: "10px 14px",
              borderRadius: "var(--radius)",
              backgroundColor: "rgba(185, 28, 28, 0.08)",
              border: "1px solid rgba(185, 28, 28, 0.2)",
              color: "#b91c1c",
              fontSize: "0.82rem",
            }}
          >
            {error}
          </div>
        )}

        {/* Form footer */}
        <div
          style={{
            padding: "16px 20px",
            border: "1px solid var(--border)",
            borderRadius: 8,
            backgroundColor: "var(--card)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <p style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
            Guarda como borrador o publica directamente en {WP_SITE_LABEL}.
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={onCancel}
              style={{
                height: 38,
                padding: "0 18px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                background: "transparent",
                color: "var(--foreground)",
                cursor: "pointer",
                fontSize: "0.85rem",
                fontWeight: 500,
                transition: "background 0.12s",
              }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.background = "var(--secondary)")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.background = "transparent")
              }
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || coverBusy || bodyBusy}
              style={{
                height: 38,
                padding: "0 18px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                background: "var(--background)",
                color: "var(--foreground)",
                cursor: saving ? "wait" : "pointer",
                fontSize: "0.85rem",
                fontWeight: 600,
                opacity: saving ? 0.7 : 1,
              }}
            >
              {saving ? "Guardando…" : "Guardar borrador"}
            </button>
            <button
              type="button"
              onClick={() => handleSubmit("publish")}
              disabled={saving || publishing || coverBusy || bodyBusy}
              style={{
                height: 38,
                padding: "0 20px",
                borderRadius: "var(--radius)",
                backgroundColor: "var(--accent)",
                color: "var(--accent-foreground)",
                border: "none",
                cursor: saving || publishing ? "wait" : "pointer",
                fontFamily: "var(--font-body)",
                fontWeight: 600,
                fontSize: "0.85rem",
                opacity: saving || publishing ? 0.7 : 1,
                display: "flex",
                alignItems: "center",
                gap: 6,
                letterSpacing: "0.01em",
              }}
            >
              <IconSend />
              {publishing ? `Publicando en ${WP_SITE_LABEL}…` : "Guardar y publicar"}
            </button>
          </div>
        </div>
      </form>
    </main>
  )
}

// ─── Root App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [dark, setDark] = useState(false)
  const [screen, setScreen] = useState<Screen>("login")
  const [entries, setEntries] = useState<SupabaseEntry[]>([])
  const [user, setUser] = useState<{
    id: string
    email?: string
  } | null>(null)
  const [loadingEntries, setLoadingEntries] = useState(false)
  const [activeForm, setActiveForm] = useState<FormState | null>(null)
  const [publishingId, setPublishingId] = useState<string | null>(null)
  const [publishingForm, setPublishingForm] = useState(false)
  const [toast, setToast] = useState<{
    message: string
    tone: "success" | "error"
  } | null>(null)
  const [initializing, setInitializing] = useState(true)
  // Id de la entrada sobre la que ya se ha avisado un conflicto de edición:
  // el siguiente guardado de esa entrada sí que sobrescribe (con aviso previo).
  const [conflictConfirmedId, setConflictConfirmedId] = useState<string | null>(
    null,
  )

  const notify = (message: string, tone: "success" | "error" = "success") => {
    setToast({ message, tone })
    window.setTimeout(() => setToast(null), 5000)
  }

  const loadEntries = useCallback(async () => {
    setLoadingEntries(true)
    const { data, error } = await supabase
      .from("entries")
      .select("*")
      .order("created_at", { ascending: false })
    if (error) {
      notify(`Error al cargar entradas: ${error.message}`, "error")
    } else {
      setEntries((data ?? []) as SupabaseEntry[])
    }
    setLoadingEntries(false)
  }, [])

  // Restaurar sesión al cargar
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const s = data.session
      if (s?.user) {
        setUser({ id: s.user.id, email: s.user.email ?? undefined })
        setScreen("dashboard")
        loadEntries()
      }
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setUser({ id: session.user.id, email: session.user.email ?? undefined })
        setScreen("dashboard")
        loadEntries()
      } else {
        setUser(null)
        setScreen("login")
      }
    })
    setInitializing(false)
    return () => sub.subscription.unsubscribe()
  }, [loadEntries])

  const handleLogin = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })
    if (error) throw new Error(error.message)
    notify("Sesión iniciada correctamente.")
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    setEntries([])
    setScreen("login")
  }

  const handleAdd = (section: Section) => {
    setConflictConfirmedId(null)
    setActiveForm({
      codigo: null,
      section,
      title: "",
      coverPath: null,
      description: "",
      link: "",
      tags: [],
      category: section === "event" ? "" : DEFAULT_NEWS_CATEGORY,
      eventDate: null,
      eventLocation: "",
      updatedAt: null,
    })
    setScreen("form")
  }

  const handleEdit = (entry: SupabaseEntry) => {
    setConflictConfirmedId(null)
    setActiveForm({
      codigo: entry.codigo,
      section: entry.section,
      title: entry.title,
      coverPath: entry.cover_path,
      description: entry.description_md,
      link: entry.link ?? "",
      tags: entry.tags,
      category: entry.category,
      eventDate: entry.event_date,
      eventLocation: entry.event_location ?? "",
      updatedAt: entry.updated_at,
    })
    setScreen("form")
  }

  const handleDelete = async (entry: SupabaseEntry) => {
    // Las imágenes del bucket se borran al final (best-effort).
    const storagePaths = mediaPathsFromEntry(entry)
    // Encolar el borrado del post en WordPress + borrar la entrada: una sola
    // RPC atómica. Si algo falla, no se encola ni se borra nada a medias.
    const { data: deleted, error: rpcError } = await supabase.rpc(
      "delete_entry_with_queue",
      { p_entry_codigo: entry.codigo },
    )
    if (rpcError) {
      notify(`Error al eliminar: ${rpcError.message}`, "error")
      return
    }
    if (deleted !== true) {
      notify("No se pudo eliminar: la entrada ya no existe.", "error")
      await loadEntries()
      return
    }
    setEntries((es) => es.filter((e) => e.codigo !== entry.codigo))
    await removeMedia(storagePaths)
    // Empujón al cron: la web municipal borra el post al momento.
    avisarFagoParaProcesar()
    notify(
      entry.wp_post_id
        ? `Entrada eliminada. Será borrada de ${WP_SITE_LABEL} en unos instantes.`
        : "Entrada eliminada.",
    )
  }

  /**
   * Detecta que la fila cambió desde que se abrió el formulario (otro
   * usuario o el plugin) y devuelve el error de aviso. Se recuerda el aviso
   * para que un nuevo guardado sobrescriba a sabiendas la última versión:
   * primero se avisa, luego se decide.
   */
  const updateConflict = async (f: FormState): Promise<Error> => {
    const { data: latest } = await supabase
      .from("entries")
      .select("codigo, updated_at")
      .eq("codigo", f.codigo as string)
      .maybeSingle()
    if (!latest) {
      return new Error(
        "Esta entrada fue eliminada por otra persona mientras la editabas. No se ha guardado nada.",
      )
    }
    setConflictConfirmedId(f.codigo)
    return new Error(
      "Conflicto: esta entrada fue modificada por otra persona (o por el plugin de publicación) mientras la editabas. No se ha guardado nada; revisa la versión actual y vuelve a guardar para sobrescribirla.",
    )
  }

  const persistEntry = async (
    f: FormState,
    statusOverride?: Status,
  ): Promise<string> => {
    const nowIso = new Date().toISOString()
    const existing = f.codigo ? entries.find((e) => e.codigo === f.codigo) : null
    // Al editar una entrada ya publicada (o en cola de publicación) no la
    // degradamos a borrador: el plugin de publicación actualiza el post existente.
    const status: Status =
      statusOverride ??
      (existing && existing.status !== "draft" ? existing.status : "draft")

    const payload = {
      section: f.section,
      title: f.title.trim(),
      cover_path: f.coverPath,
      description_md: f.description,
      link: f.link.trim() || null,
      tags: f.tags,
      category: f.category,
      event_date: f.eventDate,
      event_location: f.eventLocation.trim() || null,
      status,
      updated_at: nowIso,
    }

    if (f.codigo) {
      // Guarda optimista: solo se aplica si la fila no ha cambiado desde que
      // se abrió el formulario. Es un UPDATE condicional (una sentencia, por
      // lo tanto atómico): si otra persona ha guardado antes, no se pisa nada.
      let query = supabase.from("entries").update(payload).eq("codigo", f.codigo)
      if (f.updatedAt && conflictConfirmedId !== f.codigo) {
        query = query.eq("updated_at", f.updatedAt)
      }
      const { data, error } = await query.select("codigo, updated_at")
      if (error) throw new Error(`Supabase: ${error.message}`)
      if (!data || data.length === 0) throw await updateConflict(f)
      if (conflictConfirmedId === f.codigo) setConflictConfirmedId(null)
      return (data[0].codigo as string) ?? f.codigo
    }

    const { data, error } = await supabase
      .from("entries")
      .insert({ ...payload, status: "draft" as Status, created_by: user?.id })
      .select("codigo")
      .single()
    if (error) throw new Error(`Supabase: ${error.message}`)
    return data.codigo as string
  }

  /** Persiste (si viene del formulario) y marca la entrada para publicación local. */
  const runPublish = async (f: FormState | SupabaseEntry) => {
    setPublishingForm(true)
    try {
      let entryId = f.codigo
      // FormState usa coverPath (camelCase); SupabaseEntry usa cover_path.
      if ("coverPath" in f) {
        entryId = await persistEntry(f)
      }
      if (!entryId) throw new Error("No se pudo identificar la entrada.")
      setPublishingId(entryId)

      const res = await marcarParaPublicar(entryId)
      // Empujón al cron: la web municipal procesa al momento (sin esperar visitas).
      avisarFagoParaProcesar()
      notify(
        res.wpPostId
          ? `Enviado a publicar — ID ${res.wpPostId}`
          : "Enviado a publicar. Será publicado en unos instantes.",
      )
      await loadEntries()
      setActiveForm(null)
      setScreen("dashboard")
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Fallo al conectar con el servicio de publicación."
      notify(`No se pudo enviar: ${msg}`, "error")
      // La entrada queda persistida como borrador
      await loadEntries()
    } finally {
      setPublishingId(null)
      setPublishingForm(false)
    }
  }

  const handleSave = async (f: FormState, action: "draft" | "publish") => {
    if (action === "draft") {
      await persistEntry(f, "draft")
      setScreen("dashboard")
      setActiveForm(null)
      await loadEntries()
      notify("Entrada guardada como borrador.")
      return
    }
    await runPublish(f)
  }

  if (initializing) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "var(--background)",
          color: "var(--muted-foreground)",
          fontSize: "0.9rem",
        }}
      >
        Cargando…
      </div>
    )
  }

  return (
    <div
      className={dark ? "dark" : ""}
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "var(--background)",
      }}
    >
      <Header
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        loggedIn={screen !== "login"}
        onLogout={handleLogout}
      />

      {screen === "login" && <LoginScreen onLogin={handleLogin} authError="" />}

      {screen === "dashboard" && (
        <Dashboard
          entries={entries}
          onAdd={handleAdd}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onPublish={(entry) => runPublish(entry)}
          publishingId={publishingId}
          notification={null}
        />
      )}
      {screen === "form" && activeForm && user && (
        <ContentForm
          form={activeForm}
          userId={user.id}
          onSave={handleSave}
          onCancel={() => setScreen("dashboard")}
          publishing={publishingForm}
        />
      )}

      <footer
        style={{
          marginTop: "auto",
          borderTop: "1px solid var(--border)",
          padding: "14px 20px",
          textAlign: "center",
          fontSize: "0.72rem",
          color: "var(--muted-foreground)",
          backgroundColor: "var(--muted)",
        }}
      >
        {SITE_FOOTER}
      </footer>

      {toast && <Toast message={toast.message} tone={toast.tone} />}
    </div>
  )
}
