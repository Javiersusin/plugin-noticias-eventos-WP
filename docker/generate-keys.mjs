// Genera claves seguras para el stack autoalojado y las escribe en
// supabase/.env (JWT_SECRET + ANON_KEY + SERVICE_ROLE_KEY).
//
// Uso:  node generate-keys.mjs
//
// Ejecútalo SIEMPRE que cambies JWT_SECRET (las claves ANON/SERVICE_ROLE son
// JWTs firmados con ese secreto). Hazlo ANTES de arrancar el stack por primera
// vez si vas a exponerlo a Internet.
import { createHmac, randomBytes } from "node:crypto"
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const envPath = join(here, "supabase", ".env")

if (!existsSync(envPath)) {
  console.error(`No existe ${envPath}. Ejecuta antes: sh setup.sh  (o .\\setup.ps1)`)
  process.exit(1)
}

const b64url = (value) => Buffer.from(value).toString("base64url")

function sign(payload, secret) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  const body = b64url(JSON.stringify(payload))
  const sig = createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest("base64url")
  return `${header}.${body}.${sig}`
}

const secret = randomBytes(32).toString("base64url")
const now = Math.floor(Date.now() / 1000)
const exp = now + 10 * 365 * 24 * 3600 // 10 años

const anonKey = sign({ role: "anon", iss: "supabase-demo", iat: now, exp }, secret)
const serviceKey = sign(
  { role: "service_role", iss: "supabase-demo", iat: now, exp },
  secret,
)

const content = readFileSync(envPath, "utf8")
const replacements = {
  JWT_SECRET: secret,
  ANON_KEY: anonKey,
  SERVICE_ROLE_KEY: serviceKey,
}

let updated = content
for (const [key, value] of Object.entries(replacements)) {
  const re = new RegExp(`^${key}=.*$`, "m")
  if (re.test(updated)) {
    updated = updated.replace(re, `${key}=${value}`)
  } else {
    updated += `\n${key}=${value}\n`
  }
}

writeFileSync(envPath, updated, "utf8")

console.log("Claves nuevas escritas en supabase/.env:")
console.log("  - JWT_SECRET")
console.log("  - ANON_KEY")
console.log("  - SERVICE_ROLE_KEY")
console.log("")
console.log("IMPORTANTE: si el stack ya estaba arrancado, recrea los contenedores")
console.log("para que apliquen las claves nuevas:  sh down.sh && sh up.sh")
