# Guía 03 — El plugin de WordPress: «Puente de Publicación»

El plugin es la pieza que conecta el panel del ayuntamiento con la web
municipal. Se instala en **cualquier WordPress** y no necesita cambiar nada de esa web.

- **Nombre en WordPress:** Puente de Publicación
- **Archivo:** `fago-bridge.zip` (en la raíz del proyecto)

---

## 1. Cómo funciona

```
   Panel del ayuntamiento                    WordPress (web municipal)
   ─────────────────────                    ─────────────────────────
   "Publicar" → estado                      El plugin consulta cada 2 min:
   pending_publish en Supabase        ◄──   GET /rest/v1/entries?
                                              status=eq.pending_publish
                                            │
                                            └─► wp_insert_post()  (¡dentro
                                                del propio WordPress!)
```

El panel **nunca** habla con WordPress: solo deja la entrada marcada como
pendiente. El plugin la coge y la publica **localmente**, con `wp_insert_post`.
Por eso funciona aunque el hosting tenga firewall que bloquea peticiones
externas (el motivo original de este diseño).

Además, cada visita a la web dispara el mismo proceso (`wp_loaded`), y el
panel envía un pequeño empujón al publicar para que salga al instante.

---

## 2. Requisitos

- WordPress 5.8 o superior y PHP 7.4 o superior.
- El plugin **sube fotos** al servidor: necesita permisos de subida normales.
- Para publicar eventos como *eventos* (y no como noticias), el tema o plugin
   **LSVR Events** debe estar instalado. Si no está, no pasa nada: los eventos
   se publican como entradas normales (ver apartado 6).

---

## 3. Instalar el plugin

### Opción A — Subir el ZIP (la habitual)

1. En WordPress: **Plugins → Añadir nuevo → Subir plugin**.
2. Pulsa **Elegir archivo** y selecciona `fago-bridge.zip`.
3. **Instalar ahora** y después **Activar**.

### Opción B — Copiar la carpeta (si tienes acceso por FTP)

Copia la carpeta `fago-bridge/` (del repositorio) dentro de
`wp-content/plugins/` y actívalo en **Plugins** de WordPress.

> **Actualizar:** repite cualquiera de las dos opciones con la versión nueva.
> La configuración se guarda en la base de datos de WordPress, así que **no se
> pierde** al actualizar.

---

## 4. Configurar (lo único obligatorio)

Ve a **Ajustes → Puente de Publicación** y rellena:

| Campo | Qué poner | Dónde se saca |
|---|---|---|
| **Supabase URL** | La URL del proyecto | Nube: `https://xxxxxxxx.supabase.co` (Supabase → Project Settings → API → **Project URL**). Docker: `http://localhost:8000` |
| **Service role key** | La clave superusuario | Supabase → Project Settings → API → **service_role**. Docker: línea `SERVICE_ROLE_KEY` de `docker/supabase/.env` |
| **Tipo de contenido de eventos** | `lsvr_event` (viene por defecto) | Solo cámbialo si tu web registra el CPT con otro nombre |
| **Zona horaria de los eventos** | `Europe/Madrid` (por defecto) | IANA; p. ej. `Atlantic/Canary`, `UTC` |

Pulsa **Guardar configuración** y comprueba que aparece el mensaje de
conexión correcta.

### Prueba rápida

En la página de ajustes del plugin hay un botón **Ejecutar ahora**: procesa la
cola de pendientes en ese momento. Si el panel tiene algo *En cola de
publicación*, el artículo debe salir en segundos.

---

## 5. Qué hace exactamente cada ejecución

Útil para entender los mensajes de diagnóstico:

1. Lee de Supabase las entradas con `status = pending_publish` (y las de la
   cola de borrados `wp_delete_queue`).
2. Para cada una:
   - **La reclama** con la RPC `claim_entry`: un UPDATE condicional que solo
     gana quien encuentra `claimed_at` libre o caducado (caduca a los 5
     minutos). Si otra ejecución la tiene ahora mismo, **se salta** y cuenta
     como `omitidas` en la respuesta del botón.
   - Sube la foto de portada y las fotos del cuerpo a la **biblioteca de
     medios** de WordPress (desde el bucket `entry-media`).
   - Construye el contenido en bloques Gutenberg.
   - Crea el artículo (`wp_insert_post`) con categoría, etiquetas y enlace.
   - Guarda en el artículo los datos del evento (fecha, lugar…).
   - Escribe en Supabase el `wp_post_id`, lo marca como `published` y suelta
     el reclamo.
3. Los borrados en cola se ejecutan con `wp_delete_post`.

Si algo falla, **la entrada se queda en cola** (con el reclamo liberado) y se
reintenta en la siguiente ejecución (nunca se pierde información). El reclamo
evita que dos ejecuciones simultáneas creen dos veces el mismo artículo.

---

## 6. Categorías y eventos

### Categorías de noticias

Las categorías se resuelven **por nombre**:

- Si en WordPress ya existe una categoría con ese nombre, se usa (mismo ID).
- Si no existe, **se crea automáticamente**.
- Por eso el panel puede funcionar en cualquier pueblo sin depender de
  números fijos: da igual el ID que tenga la categoría en esa web.

Si quieres elegir qué nombres usar, están en `VITE_NEWS_CATEGORIES`
(ver [GUIA-04-CONFIGURAR-MARCA.md](GUIA-04-CONFIGURAR-MARCA.md)).

### Eventos

- **Con LSVR Events instalado:** el evento se publica como tipo `lsvr_event`,
  con su taxonomía `lsvr_event_cat`, ubicación y campos de fecha/hora.
- **Sin ese tema:** el evento se publica como una **noticia normal** (no
  falla). Si tu web usa otro CPT para eventos, pon su nombre en
  *Tipo de contenido de eventos* en los ajustes del plugin.

---

## 7. Seguridad (léelo)

- La **service_role key** es la llave maestra de la base de datos: quien la
  tenga puede leer y borrar todo. Vive **solo** en los ajustes del plugin.
  - No la pegues en foros, chats ni en el código de la web.
  - Si crees que se ha filtrado: en Supabase → Project Settings → API →
    **Rotate keys**, y guarda la nueva en el plugin.
- Usa **HTTPS** en la web municipal: viaja la clave por la red.
- El plugin solo **lee** pendientes y **escribe** el resultado; no expone
  datos de WordPress al exterior.
- Recomendado: restringir por IP en el firewall del hosting el acceso al
  panel de WordPress (`/wp-admin`) si solo lo usan unas pocas personas.

---

## 8. Diagnóstico de problemas

### La entrada no se publica

Comprueba en este orden:

1. **¿El plugin está activo?** (Plugins de WordPress).
2. **¿Está configurado?** (Ajustes → Puente de Publicación → mensaje de
   conexión).
3. **¿La URL y la clave son correctas?** La URL debe ser exactamente la del
   proyecto, sin barra al final.
4. Pulsa **Ejecutar ahora** y observa.
5. Mira el **diagnóstico** de la propia página: botón *Ver diagnóstico* junto
   a un ID de post (sirve para inspeccionar cómo queda un artículo publicado).

### Ver los mensajes de error del plugin

El plugin escribe errores con el prefijo `FagoBridge` en el `error_log` de
WordPress. Para verlos:

1. En `wp-config.php` añade:
   ```php
   define('WP_DEBUG', true);
   define('WP_DEBUG_LOG', true);
   define('WP_DEBUG_DISPLAY', false);
   ```
2. Repite la operación y abre `wp-content/debug.log`.

### Errores típicos

| Mensaje / síntoma | Causa | Solución |
|---|---|---|
| `Supabase: ...401` o `permission denied` | Clave incorrecta o de otro proyecto | Revisar `service_role` (no la anon) |
| `Supabase: ...404` / relación no existe | Faltan migraciones | Ejecutar los SQL de `supabase/migrations/` |
| `FagoBridge claim: ...` en `debug.log` | Falta la RPC `claim_entry` (migración 7) | Ejecutar `entry_claims.sql` y `entry_claim_rpc.sql` |
| *Ejecutar ahora* devuelve `omitidas: 1` | Otra ejecución tiene la entrada reclamada ahora mismo | Normal: el reclamo caduca a los 5 minutos y se reintenta |
| Nada aparece en cola | La app no guarda / otro estado | Revisar que la entrada está en *En cola de publicación* |
| El artículo sale sin categoría | Nombre de categoría inexistente | Revisar `VITE_NEWS_CATEGORIES`; el plugin la crea sola |
| Los eventos salen como noticias | Falta LSVR Events o el CPT | Instalar LSVR o ajustar *Tipo de contenido de eventos* |
| No publica nada ni con *Ejecutar ahora* | PHP con errores fatales | Ver `debug.log` (apartado anterior) |

Si nada funciona, la combinación casi siempre acierta: **reinstalar el plugin
(activar de nuevo) tras guardar los ajustes**.

---

## 9. Desinstalar

1. **Plugins → Puente de Publicación → Desactivar**.
2. **Eliminar** (borra la carpeta).
3. La configuración queda guardada en la tabla `wp_options`
   (`fago_bridge_settings`). Si quieres borrarla del todo, elimina esa línea
   con un gestor de bases de datos o un plugin de limpieza.

> Mientras el plugin esté desactivado, nada se publica ni se borra: las
> entradas esperan en cola y se publican al reactivarlo.

---

## Siguientes pasos

- Cambiar categorías, nombre o URL: [GUIA-04-CONFIGURAR-MARCA.md](GUIA-04-CONFIGURAR-MARCA.md)
- Algo no va: [GUIA-05-SOLUCIONAR-PROBLEMAS.md](GUIA-05-SOLUCIONAR-PROBLEMAS.md)
