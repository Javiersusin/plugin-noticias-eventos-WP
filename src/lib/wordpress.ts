// Lógica de publicación hacia la web municipal (WordPress).
//
// El flujo NO usa la REST API de WordPress desde el navegador: la app solo
// marca la entrada como "pending_publish" y el plugin Puente de Publicación
// (fago-bridge) instalado en la web la publica localmente. Esto evita que el
// firewall del hosting bloquee peticiones externas.

import { supabase } from "./supabase"
import { NEWS_CATEGORIES, WP_BASE_URL } from "./config"

// Reexportado para que la UI y las pruebas sigan importándolo de aquí.
export { NEWS_CATEGORIES }

export type PublicarResult = {
  ok: true
  wpPostId: number | null
  url: string | null
}

/**
 * Marca una entrada como pendiente de publicación. El plugin Puente de
 * Publicación instalado en la web municipal la detecta y publica localmente
 * (wp_insert_post), sin pasar por la REST API externa que el firewall del
 * hosting bloquea.
 */
export async function marcarParaPublicar(
  entryId: string,
): Promise<PublicarResult> {
  const { data, error } = await supabase
    .from("entries")
    .update({
      status: "pending_publish",
      publish_requested_at: new Date().toISOString(),
      // Nueva petición: soltamos cualquier reclamo anterior para que el
      // plugin pueda publicarla sin esperar a que caduque.
      claimed_at: null,
    })
    .eq("codigo", entryId)
    .select("codigo, wp_post_id")
    .single()
  if (error) {
    throw new Error(`Supabase: ${error.message}`)
  }
  return {
    ok: true,
    wpPostId: data?.wp_post_id ?? null,
    url: null,
  }
}

/**
 * Dispara una petición GET a la web municipal para que WordPress ejecute el
 * cron del plugin al instante (sin esperar a que entre una visita). El plugin
 * corre en `wp_loaded`, que se dispara con cualquier carga de página.
 * No leemos la respuesta (CORS), solo queremos tocar el servidor.
 */
export function avisarFagoParaProcesar(): void {
  try {
    void fetch(WP_BASE_URL, {
      mode: "no-cors",
      cache: "no-store",
    }).catch(() => {})
  } catch {
    /* silencioso: es solo un empujón al cron */
  }
}
