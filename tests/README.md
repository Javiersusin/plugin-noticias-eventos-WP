# Pruebas del gestor de contenidos de Fago

Tres niveles de prueba separados, todos contra el **Supabase local en Docker**.
No se usa el proyecto de producción ni se publica nada en `fago.es`.

```
tests/
  unit/          Funciones del cliente. No necesitan Docker.
  integration/   API real: Auth, PostgREST, Storage y RLS.
  acceptance/    Flujos de usuario sobre la app real con backend real (jsdom).
  helpers/       Utilidades compartidas (clientes, usuarios, limpieza).
  setup/         Dobles de jsdom (<dialog>).
  vitest.config.ts
```

## Requisitos

- Node 20 o superior (probado con Node 24).
- Docker en marcha.
- Supabase CLI (`supabase --version`).

## Puesta en marcha

```bash
pnpm install          # o npm install
supabase start        # levanta el stack local y aplica las migraciones
pnpm test             # los tres niveles
```

Si el stack no está levantado, integración y aceptación se marcan como
*skipped*; las unitarias se ejecutan igualmente.

El proyecto usa **puertos propios** (`54421` API, `54422` base de datos,
`54423` Studio, `54424` Mailpit) para no chocar con otros proyectos Supabase
locales. Están en `supabase/config.toml`.

## Scripts

| Comando | Qué hace |
|---|---|
| `pnpm test` | Los tres niveles |
| `pnpm test:unit` | Solo unitarias (sin Docker) |
| `pnpm test:integration` | Auth, PostgREST, Storage, RLS |
| `pnpm test:acceptance` | Flujos de usuario |
| `pnpm test:cov` | Cobertura de `src/lib` |
| `pnpm db:reset` | Reaplica migraciones desde cero |
| `pnpm db:stop` | Para el stack local |
| `pnpm typecheck` | `tsc --noEmit` (ver hallazgo H-04) |

## Variables de entorno

Opcionales: por defecto se usan las claves de demostración del CLI, que solo
son válidas contra `127.0.0.1`.

| Variable | Uso |
|---|---|
| `SUPABASE_LOCAL_URL` | URL del stack (`http://127.0.0.1:54421`) |
| `SUPABASE_LOCAL_ANON_KEY` | Clave anónima local |
| `SUPABASE_LOCAL_SERVICE_KEY` | Solo para limpiar filas que RLS no deja borrar |

`supabase status -o env` imprime los valores reales.

## Seguridad

- Todo apunta a `127.0.0.1`; no hay ninguna URL de producción en la configuración.
- Las pruebas de aceptación interceptan las peticiones a `https://fago.es` y las
  responden en local: no se genera tráfico hacia la web municipal.
- Los datos de prueba usan el prefijo `QA ` y se borran antes y después de cada
  caso.
- No se toca el plugin ni se despliega nada.

## Qué cubre cada nivel

**Unitarias** (`src/lib/supabase.ts`, `src/lib/wordpress.ts`)

- Construcción de rutas de almacenamiento, extensión y unicidad.
- Extracción de rutas de imágenes del cuerpo (incluida su falta de deduplicado).
- `mediaUrl` sin ruta.
- Mapeo de categorías a WordPress.
- `marcarParaPublicar`: estado `pending_publish` y marca temporal.
- `avisarFagoParaProcesar`: petición opaca y fallo silencioso.

**Integración** (API real de Supabase local)

- Auth: alta, acceso, contraseña incorrecta y ausencia de sesión.
- `entries`: alta, autor, estado inicial, `updated_at`, título obligatorio.
- RLS: lectura y escritura entre usuarios, borrado del autor y del ajeno,
  acceso anónimo.
- Storage `entry-media`: subida, URL firmada, límite de 5 MB, MIME permitido,
  borrado propio y ajeno.
- `wp_delete_queue`: alta autenticada, alta anónima rechazada, lectura denegada.

**Aceptación** (app real + backend real, DOM simulado)

1. Crear una noticia como borrador y verla en el panel.
2. Rechazar «Guardar y publicar» sin título.
3. Rechazar publicar un evento sin fecha.
4. Publicar → `pending_publish` → simular el puente → «Publicado» y enlace
   `?p=999`.

## Hallazgos confirmados por ejecución

**H-01 · La instalación limpia fallaba (corregido).**
`pending_publish.sql` añadía el valor `pending_publish` al enum y
creaba un índice parcial que lo usaba en la misma transacción. PostgreSQL lo
prohíbe (`SQLSTATE 55P04`), así que `supabase start` abortaba. El índice se movió
a `pending_index.sql`; cualquier despliegue nuevo habría fallado.

**H-02 · Un usuario autenticado puede modificar entradas de otro.**
Confirmado: B lee y actualiza la entrada de A. Solo el borrado queda limitado al
autor (`created_by`). También puede insertar con `created_by` ajeno.

**H-03 · Un usuario puede escribir en la carpeta de otro en Storage.**
Confirmado: la política de subida solo comprueba el bucket, no el primer nivel de
la ruta. El borrado sí queda restringido al dueño de la carpeta.

**H-04 · `tsc --noEmit` no está en verde.**
Cuatro errores en `src/App.tsx` (componentes de icono tipados como `"left" |
"right"` y usados con `dir`). No rompen el build porque `build` solo ejecuta
`vite build`.

**H-05 · El formulario de acceso no asocia etiqueta e input.**
Las etiquetas no tienen `htmlFor`, así que las pruebas localizan los campos por
`placeholder`. Es una barrera de accesibilidad real, no solo un problema de test.

## Limitaciones

- No hay WordPress real: la publicación se verifica hasta `pending_publish`; el
  paso a `published` se simula escribiendo en la base de datos.
- No hay navegador real (jsdom): no se evalúan estilos ni comportamiento visual.
- Las funciones internas de `src/App.tsx` (`extractBodyPaths`, fechas, estado
  derivado) no están exportadas y no se prueban de forma unitaria.
- No se prueban el plugin `fago-bridge` ni la Edge Function heredada.
