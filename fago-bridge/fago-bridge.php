<?php
/**
 * Plugin Name: Puente de Publicacion
 * Description: Publica en WordPress las entradas (noticias y eventos) que la
 *              plataforma de contenidos del ayuntamiento marca como pendientes
 *              en Supabase. Publica localmente (wp_insert_post), sin pasar por
 *              la REST API externa, para evitar bloqueos del firewall del
 *              hosting.
 * Version:     1.2.0
 * Author:      Gestor de Contenidos Municipales
 * Text Domain: fago-bridge
 */

if (!defined('ABSPATH')) {
  exit;
}

define('FAGO_BRIDGE_VERSION', '1.2.0');

final class FagoBridge {
  const OPTION_KEY = 'fago_bridge_settings';
  const TRANSIENT = 'fago_bridge_last_run';
  // Vigencia del reclamo de una entrada (claimed_at). Si un proceso muere a
  // mitad de publicación, la entrada vuelve a ser publicable pasado este
  // tiempo en lugar de quedarse bloqueada para siempre.
  const CLAIM_TTL_SECONDS = 300;
  // Valores por defecto configurables desde Ajustes => Puente de Publicacion.
  const DEFAULT_EVENT_POST_TYPE = 'lsvr_event';
  const DEFAULT_EVENT_TIMEZONE = 'Europe/Madrid';

  private function settings(): array {
    return (array) get_option(self::OPTION_KEY, []);
  }

  private function config(string $key): string {
    $s = $this->settings();
    return isset($s[$key]) ? trim((string) $s[$key]) : '';
  }

  /** CPT de eventos configurado (por defecto: lsvr_event, del tema LSVR). */
  private function event_post_type(): string {
    $v = $this->config('event_post_type');
    return $v !== '' ? $v : self::DEFAULT_EVENT_POST_TYPE;
  }

  /** Zona horaria de los eventos configurada (por defecto: Europe/Madrid). */
  private function event_timezone(): string {
    $v = $this->config('event_timezone');
    if ($v !== '' && in_array($v, DateTimeZone::listIdentifiers(), true)) {
      return $v;
    }
    return self::DEFAULT_EVENT_TIMEZONE;
  }

  private function supabase_url(): string {
    return rtrim($this->config('supabase_url'), '/');
  }

  private function service_key(): string {
    return $this->config('service_role_key');
  }

  public function __construct() {
    add_action('admin_menu', [$this, 'add_menu']);
    add_action('admin_init', [$this, 'register_settings']);
    // El procesado se lanza en cada carga razonable del sitio (con trottling)
    // y en la carga del admin, para que no dependa de visitas ni del cron.
    add_action('wp_loaded', [$this, 'maybe_process']);
    add_action('admin_init', [$this, 'maybe_process']);
    add_action('fago_bridge_cron', [$this, 'process_pending']);
    add_action('fago_bridge_cron', [$this, 'process_deletes']);
    add_action('wp_ajax_fago_bridge_run_now', [$this, 'run_now']);
    add_filter('cron_schedules', function ($schedules) {
      $schedules['fago_bridge_2m'] = [
        'interval' => 2 * MINUTE_IN_SECONDS,
        'display' => 'Puente de Publicacion: cada 2 minutos',
      ];
      return $schedules;
    });
  }

  public function activate() {
    if (!wp_next_scheduled('fago_bridge_cron')) {
      wp_schedule_event(time(), 'fago_bridge_2m', 'fago_bridge_cron');
    }
  }

  public function deactivate() {
    wp_clear_scheduled_hook('fago_bridge_cron');
  }

  public function maybe_process() {
    if (get_transient(self::TRANSIENT)) {
      return;
    }
    set_transient(self::TRANSIENT, 1, 2 * MINUTE_IN_SECONDS);
    $this->process_pending();
    $this->process_deletes();
  }

  public function run_now() {
    check_ajax_referer('fago_bridge_nonce');
    if (!current_user_can('manage_options')) {
      wp_send_json_error('Sin permisos.');
    }
    set_transient(self::TRANSIENT, 1, 2 * MINUTE_IN_SECONDS);
    $this->process_pending();
    $this->process_deletes();
    wp_send_json_success([
      'publicados' => $this->last_count,
      'borrados' => $this->last_deletes,
      // Entradas que otro proceso tenía reclamadas en este mismo momento.
      'omitidas' => $this->last_skipped,
    ]);
  }

  private int $last_count = 0;
  private int $last_deletes = 0;
  private int $last_skipped = 0;

  public function process_deletes() {
    $url = $this->supabase_url();
    $key = $this->service_key();
    if (!$url || !$key) {
      return;
    }

    try {
      $queue = $this->supabase_get('/rest/v1/wp_delete_queue', [
        'select' => '*',
      ]);
    } catch (Throwable $e) {
      error_log('FagoBridge delete queue: ' . $e->getMessage());
      return;
    }
    if (!is_array($queue)) {
      return;
    }

    $this->last_deletes = 0;
    foreach ($queue as $row) {
      try {
        $postId = isset($row['wp_post_id']) ? (int) $row['wp_post_id'] : 0;
        if ($postId && get_post($postId)) {
          wp_delete_post($postId, true);
        }
        $this->supabase_delete('/rest/v1/wp_delete_queue', ['wp_post_id' => 'eq.' . $postId]);
        $this->last_deletes++;
      } catch (Throwable $e) {
        error_log('FagoBridge delete: ' . $e->getMessage());
      }
    }
  }

  public function process_pending() {
    $url = $this->supabase_url();
    $key = $this->service_key();
    if (!$url || !$key) {
      return;
    }

    $entries = $this->supabase_get('/rest/v1/entries', [
      'status' => 'eq.pending_publish',
      'select' => '*',
      'order' => 'publish_requested_at.asc',
    ]);
    if (!is_array($entries)) {
      return;
    }

    $this->last_count = 0;
    $this->last_skipped = 0;
    foreach ($entries as $entry) {
      try {
        // Reclamo condicional: si otra ejecución (otra visita, el cron o el
        // botón «Ejecutar ahora») tiene la entrada reclamada, la saltamos.
        if (!$this->claim_entry($entry)) {
          $this->last_skipped++;
          continue;
        }
        $this->publish_entry($entry);
        $this->last_count++;
      } catch (Throwable $e) {
        error_log('FagoBridge: ' . $e->getMessage());
        // Liberamos el reclamo para que el siguiente intento no espere al TTL.
        $this->release_claim(is_array($entry) ? (string) ($entry['codigo'] ?? '') : '');
      }
    }
  }

  /**
   * Reclama la entrada con la RPC `claim_entry`: en el servidor es un único
   * UPDATE condicional (por lo tanto atómico) que solo escribe `claimed_at`
   * si la entrada sigue pendiente y el reclamo está libre o caducado.
   * Devuelve false cuando otra ejecución la tiene reclamada ahora mismo:
   * en ese caso no se publica.
   */
  private function claim_entry($entry): bool {
    $id = is_array($entry) && !empty($entry['codigo']) ? (string) $entry['codigo'] : '';
    if (!$id) {
      return false;
    }
    try {
      $won = $this->supabase_post('/rest/v1/rpc/claim_entry', [
        'p_entry_codigo' => $id,
        'p_ttl_seconds' => self::CLAIM_TTL_SECONDS,
      ]);
    } catch (Throwable $e) {
      // Sin respuesta no hay reclamo: mejor no publicar que duplicar.
      error_log('FagoBridge claim: ' . $e->getMessage());
      return false;
    }
    return $won === true;
  }

  /** Devuelve el reclamo (best-effort) tras un fallo de publicación. */
  private function release_claim(string $id): void {
    if (!$id) {
      return;
    }
    try {
      $this->supabase_patch('/rest/v1/entries', ['codigo' => 'eq.' . $id], ['claimed_at' => null]);
    } catch (Throwable $e) {
      error_log('FagoBridge release: ' . $e->getMessage());
    }
  }

  // ─── publicación ─────────────────────────────────────────────────────────

  private function publish_entry(array $entry): void {
    $mediaMap = [];
    if (!empty($entry['wp_media_map']) && is_array($entry['wp_media_map'])) {
      $mediaMap = $entry['wp_media_map'];
    }

    // 1. Foto principal -> imagen destacada
    $featuredId = 0;
    if (!empty($entry['cover_path'])) {
      $featuredId = $this->ensure_media($entry['cover_path'], $mediaMap);
    }

    // 2. Cuerpo: bloques Gutenberg con imágenes intercaladas
    $content = $this->build_content((string) $entry['description_md'], $mediaMap);

    // 3. Fecha de publicación: siempre ya, al momento. La fecha del evento
    // (event_date) es informativa y solo se guarda en los campos del CPT.
    $postGmt = current_time('mysql', true);
    $postLocal = current_time('mysql');

    // 4. Tipo de contenido y taxonomías
    $isEvent = ($entry['section'] ?? 'news') === 'event';
    // El CPT de eventos es configurable (Ajustes => Puente de Publicación) y
    // solo se usa si está registrado en WordPress. Si el tema no lo tiene
    // (p. ej. otro municipio sin LSVR Events), el evento se publica como una
    // noticia normal en vez de fallar.
    $eventPostType = $this->event_post_type();
    $useEvent = $isEvent && post_type_exists($eventPostType);
    $postType = $useEvent ? $eventPostType : 'post';

    $payload = [
      'post_type' => $postType,
      'post_status' => 'publish',
      'post_title' => (string) $entry['title'],
      'post_content' => $content,
      'post_date' => $postLocal,
      'post_date_gmt' => $postGmt,
      'post_modified' => $postLocal,
      'post_modified_gmt' => $postGmt,
    ];

    // Para noticias (y eventos sin CPT propio): enlace adicional al final
    if (!$useEvent && !empty($entry['link'])) {
      $content .= $this->gutenberg_paragraph_link((string) $entry['link']);
      $payload['post_content'] = $content;
    }

    // Re-publicación: si ya existe wp_post_id, actualizamos en vez de duplicar.
    $wpPostId = 0;
    if (!empty($entry['wp_post_id'])) {
      $existing = get_post((int) $entry['wp_post_id']);
      if ($existing && $existing->post_type === $postType) {
        $wpPostId = (int) $entry['wp_post_id'];
        $payload['ID'] = $wpPostId;
      }
    }

    $postId = wp_insert_post($payload, true);
    if (is_wp_error($postId)) {
      throw new RuntimeException('wp_insert_post: ' . $postId->get_error_message());
    }
    if (!$wpPostId) {
      $wpPostId = (int) $postId;
    }

    // Campos específicos de eventos (si el CPT los soporta). Deben guardarse
    // como postmeta con update_post_meta (wp_insert_post ignora claves desconocidas).
    if ($useEvent) {
      if (!empty($entry['event_date'])) {
        // La app guarda event_date en ISO (UTC). La hora que el usuario eligió
        // es la local; la convertimos a la zona horaria configurada en
        // Ajustes => Puente de Publicación (por defecto Europe/Madrid).
        // El tema LSVR lee las claves *_date_utc en formato "Y-m-d H:i:s" y las
        // muestra tal cual (el sitio está en UTC), por lo que guardamos la hora
        // en el huso configurado para que aparezca la hora que eligió el usuario.
        $ts = strtotime((string) $entry['event_date']);
        $start = $ts ? (new DateTime('@' . $ts))->setTimezone(new DateTimeZone($this->event_timezone())) : null;
        if ($start) {
          $startUtc = $start->format('Y-m-d H:i:s');
          update_post_meta($wpPostId, 'lsvr_event_start_date_utc', $startUtc);
          update_post_meta($wpPostId, 'lsvr_event_end_date_utc', $startUtc);
          update_post_meta($wpPostId, 'lsvr_event_allday', 'false');
          update_post_meta($wpPostId, 'lsvr_event_end_time_enable', 'false');
          // 'false' = "Do Not Repeat" segun el metabox de LSVR (cualquier otro
          // valor lo trata como evento recurrente y la fecha queda en blanco).
          update_post_meta($wpPostId, 'lsvr_event_repeat', 'false');
          // Claves no _utc (compatibilidad con temas/plugins antiguos y con la
          // regeneración de ocurrencias de LSVR), en hora de Madrid.
          update_post_meta($wpPostId, 'lsvr_event_start_date', $start->format('Y-m-d'));
          update_post_meta($wpPostId, 'lsvr_event_start_time', $start->format('H:i'));
          update_post_meta($wpPostId, 'lsvr_event_end_date', $start->format('Y-m-d'));
          update_post_meta($wpPostId, 'lsvr_event_end_time', $start->format('H:i'));
          update_post_meta($wpPostId, 'event_start_date', $start->format('Y-m-d'));
          update_post_meta($wpPostId, 'event_start_time', $start->format('H:i'));
          update_post_meta($wpPostId, 'event_end_date', $start->format('Y-m-d'));
          update_post_meta($wpPostId, 'event_end_time', $start->format('H:i'));
          // LSVR guarda las occurrences en su propia tabla y el tema las lee de
          // ahi; sin ellas la fecha no aparece en la web. La funcion
          // lsvr_events_save_event_occurrences() vive en inc/event-occurrences.php,
          // que LSVR solo carga en admin. La publicacion puede dispararse desde
          // WP-Cron o desde una visita web (is_admin() false), asi que cargamos
          // el archivo nosotros si hace falta antes de llamarla.
          if (!function_exists('lsvr_events_save_event_occurrences')) {
            $lsvrOccFile = WP_PLUGIN_DIR . '/lsvr-events/inc/event-occurrences.php';
            if (is_file($lsvrOccFile)) {
              require_once $lsvrOccFile;
            }
          }
          if (function_exists('lsvr_events_save_event_occurrences')) {
            lsvr_events_save_event_occurrences($wpPostId, get_post($wpPostId));
          }
        }
      }
      if (!empty($entry['event_location']) && taxonomy_exists('lsvr_event_location')) {
        // El lugar es una taxonomía (lsvr_event_location) y además LSVR guarda
        // un postmeta con el formato "lsvr_event_location,<term_id>".
        $locationId = $this->resolve_term('lsvr_event_location', (string) $entry['event_location']);
        wp_set_object_terms($wpPostId, [$locationId], 'lsvr_event_location', false);
        update_post_meta($wpPostId, 'lsvr_event_location', 'lsvr_event_location,' . $locationId);
        update_post_meta($wpPostId, 'event_location', (string) $entry['event_location']);
      }
      if (!empty($entry['link'])) {
        update_post_meta($wpPostId, 'lsvr_event_url', (string) $entry['link']);
        update_post_meta($wpPostId, 'event_url', (string) $entry['link']);
      }
    }

    // Imagen destacada
    if ($featuredId && !has_post_thumbnail($wpPostId)) {
      set_post_thumbnail($wpPostId, $featuredId);
    }

    // Taxonomías
    if ($useEvent) {
      if (taxonomy_exists('lsvr_event_cat')) {
        $this->set_term($wpPostId, 'lsvr_event_cat', (string) $entry['category']);
      }
    } else {
      $catId = $this->news_category_id((string) $entry['category']);
      if ($catId) {
        wp_set_post_categories($wpPostId, [$catId]);
      }
    }
    if (!empty($entry['tags']) && is_array($entry['tags'])) {
      $this->set_tags($wpPostId, $entry['tags']);
    }

    // 5. Marcar como publicada en Supabase (y soltar el reclamo)
    $this->supabase_patch('/rest/v1/entries', ['codigo' => 'eq.' . $entry['codigo']], [
      'status' => 'published',
      'published_at' => gmdate('c'),
      'wp_post_id' => $wpPostId,
      'wp_media_map' => $mediaMap,
      'publish_requested_at' => null,
      'claimed_at' => null,
    ]);
  }

  // ─── Supabase REST ───────────────────────────────────────────────────────

  private function supabase_headers(): array {
    return [
      'apikey' => $this->service_key(),
      'Authorization' => 'Bearer ' . $this->service_key(),
      'Content-Type' => 'application/json',
      'Accept' => 'application/json',
    ];
  }

  private function supabase_get(string $path, array $params = []) {
    $url = $this->supabase_url() . $path;
    if ($params) {
      $url .= '?' . http_build_query($params);
    }
    $res = wp_remote_get($url, [
      'timeout' => 30,
      'headers' => $this->supabase_headers(),
    ]);
    return $this->handle_response($res);
  }

  // Busca la entrada de Supabase asociada a un post de WP (para diagnóstico).
  // Devuelve null si no hay configuración o no se encuentra; nunca lanza.
  private function supabase_find_entry_by_post(int $wpPostId) {
    $url = $this->supabase_url();
    $key = $this->service_key();
    if (!$url || !$key || !$wpPostId) {
      return null;
    }
    try {
      $rows = $this->supabase_get('/rest/v1/entries', [
        'wp_post_id' => 'eq.' . $wpPostId,
        'select' => 'codigo,section,title,event_date,event_location,category,status,created_at,updated_at,published_at',
      ]);
      if (!is_array($rows)) {
        return ['error' => 'Respuesta inesperada de Supabase'];
      }
      if (!$rows) {
        return ['error' => 'No hay ninguna entrada de Supabase con wp_post_id = ' . $wpPostId];
      }
      return array_map(function ($r) {
        if (isset($r['event_date'])) {
          $ts = strtotime((string) $r['event_date']);
          $r['event_date_raw'] = (string) $r['event_date'];
          $r['event_date_iso'] = $ts ? gmdate('c', $ts) : null;
          $r['event_date_madrid'] = $ts
            ? (new DateTime('@' . $ts))->setTimezone(new DateTimeZone($this->event_timezone()))->format('Y-m-d H:i:s')
            : null;
        }
        return $r;
      }, $rows);
    } catch (Throwable $e) {
      return ['error' => $e->getMessage()];
    }
  }

  private function supabase_post(string $path, array $body) {
    $res = wp_remote_request($this->supabase_url() . $path, [
      'method' => 'POST',
      'timeout' => 30,
      'headers' => $this->supabase_headers(),
      'body' => wp_json_encode($body),
    ]);
    return $this->handle_response($res);
  }

  private function supabase_patch(string $path, array $params, array $body) {
    $url = $this->supabase_url() . $path;
    if ($params) {
      $url .= '?' . http_build_query($params);
    }
    $res = wp_remote_request($url, [
      'method' => 'PATCH',
      'timeout' => 30,
      'headers' => $this->supabase_headers(),
      'body' => wp_json_encode($body),
    ]);
    return $this->handle_response($res);
  }

  private function supabase_delete(string $path, array $params) {
    $url = $this->supabase_url() . $path;
    if ($params) {
      $url .= '?' . http_build_query($params);
    }
    $res = wp_remote_request($url, [
      'method' => 'DELETE',
      'timeout' => 30,
      'headers' => $this->supabase_headers(),
    ]);
    return $this->handle_response($res);
  }

  private function supabase_download(string $path): string {
    $url = $this->supabase_url() . $path;
    $res = wp_remote_get($url, [
      'timeout' => 30,
      'headers' => [
        'apikey' => $this->service_key(),
        'Authorization' => 'Bearer ' . $this->service_key(),
      ],
    ]);
    if (is_wp_error($res) || wp_remote_retrieve_response_code($res) !== 200) {
      throw new RuntimeException('Descarga de imagen fallida: ' . $path);
    }
    return wp_remote_retrieve_body($res);
  }

  private function handle_response($res) {
    if (is_wp_error($res)) {
      throw new RuntimeException('Supabase: ' . $res->get_error_message());
    }
    $code = wp_remote_retrieve_response_code($res);
    $body = wp_remote_retrieve_body($res);
    $json = json_decode($body, true);
    if ($code >= 400) {
      $msg = is_array($json) ? wp_json_encode($json) : $body;
      throw new RuntimeException("Supabase HTTP $code: $msg");
    }
    return $json;
  }

  // ─── Media (imágenes) ────────────────────────────────────────────────────

  private function ensure_media(string $storagePath, array &$mediaMap): int {
    if (!empty($mediaMap[$storagePath]['id'])) {
      $id = (int) $mediaMap[$storagePath]['id'];
      if (get_post($id)) {
        return $id;
      }
    }
    $path = '/storage/v1/object/entry-media/' . ltrim($storagePath, '/');
    $data = $this->supabase_download($path);
    $id = $this->sideload_image($data, basename($storagePath));
    $mediaMap[$storagePath] = ['id' => $id, 'url' => wp_get_attachment_url($id)];
    return $id;
  }

  private function sideload_image(string $data, string $filename): int {
    require_once ABSPATH . 'wp-admin/includes/image.php';
    require_once ABSPATH . 'wp-admin/includes/file.php';
    require_once ABSPATH . 'wp-admin/includes/media.php';

    $tmp = wp_tempnam($filename);
    if (!$tmp) {
      throw new RuntimeException('No se pudo crear archivo temporal.');
    }
    file_put_contents($tmp, $data);

    $file = [
      'name' => $filename,
      'tmp_name' => $tmp,
      'size' => strlen($data),
      'error' => 0,
    ];
    $id = media_handle_sideload($file, 0, basename($filename));
    @unlink($tmp);
    if (is_wp_error($id)) {
      throw new RuntimeException('media_handle_sideload: ' . $id->get_error_message());
    }
    return (int) $id;
  }

  // ─── Contenido Gutenberg ────────────────────────────────────────────────

  private function gutenberg_paragraph(string $text): string {
    return "<!-- wp:paragraph -->\n<p>$text</p>\n<!-- /wp:paragraph -->";
  }

  private function gutenberg_paragraph_link(string $url): string {
    $safe = esc_url($url);
    return $this->gutenberg_paragraph('<a href="' . $safe . '">Más información</a>');
  }

  private function gutenberg_image(int $id, string $url, string $alt): string {
    $safeAlt = esc_attr($alt);
    return "<!-- wp:image {\"id\":$id,\"sizeSlug\":\"large\",\"linkDestination\":\"none\"} -->\n" .
      "<figure class=\"wp-block-image size-large\"><img src=\"$url\" alt=\"$safeAlt\" class=\"wp-image-$id\"/></figure>\n" .
      "<!-- /wp:image -->";
  }

  private function build_content(string $md, array &$mediaMap): string {
    $blocks = [];
    $buffer = [];
    $lines = preg_split('/\r?\n/', $md) ?: [];
    foreach ($lines as $line) {
      $line = trim($line);
      if (preg_match('/^\{\{image:(.+)\}\}$/', $line, $m)) {
        $path = trim($m[1]);
        if ($buffer) {
          $blocks[] = $this->gutenberg_paragraph(esc_html(implode(' ', $buffer)));
          $buffer = [];
        }
        $id = $this->ensure_media($path, $mediaMap);
        $blocks[] = $this->gutenberg_image($id, $mediaMap[$path]['url'], '');
      } elseif ($line !== '') {
        $buffer[] = $line;
      }
    }
    if ($buffer) {
      $blocks[] = $this->gutenberg_paragraph(esc_html(implode(' ', $buffer)));
    }
    return implode("\n\n", $blocks);
  }

  // ─── Taxonomías ─────────────────────────────────────────────────────────

  private function news_category_id(string $name): int {
    if ($name === '') {
      return 0;
    }
    // 1) La categoría ya existe en WordPress: se usa tal cual (así siguen
    //    funcionando las instalaciones existentes, con sus mismos IDs).
    $existing = get_cat_by('name', $name);
    if ($existing) {
      return (int) $existing->term_id;
    }
    // 2) No existe: se crea. Así funciona en cualquier municipio sin depender
    //    de una tabla fija de IDs (los IDs de categoría cambian en cada web).
    $created = wp_insert_term($name, 'category');
    if (!is_wp_error($created) && isset($created['term_id'])) {
      return (int) $created['term_id'];
    }
    // 3) Respaldo: mapa histórico del Ayuntamiento de Fago.
    $legacy = ['Actualidad' => 2, 'Cultura' => 3, 'Deportes' => 4];
    return isset($legacy[$name]) ? (int) $legacy[$name] : 0;
  }

  private function resolve_term(string $taxonomy, string $name): int {
    $term = get_term_by('name', $name, $taxonomy);
    if ($term) {
      return (int) $term->term_id;
    }
    $created = wp_insert_term($name, $taxonomy);
    if (is_wp_error($created)) {
      throw new RuntimeException("wp_insert_term($taxonomy, $name): " . $created->get_error_message());
    }
    return (int) $created['term_id'];
  }

  private function set_term(int $postId, string $taxonomy, string $name): void {
    if (!$name) {
      return;
    }
    $id = $this->resolve_term($taxonomy, $name);
    wp_set_object_terms($postId, [$id], $taxonomy, false);
  }

  private function set_tags(int $postId, array $tags): void {
    $ids = [];
    foreach ($tags as $tag) {
      $tag = trim((string) $tag);
      if ($tag !== '') {
        $ids[] = $this->resolve_term('post_tag', $tag);
      }
    }
    if ($ids) {
      wp_set_object_terms($postId, $ids, 'post_tag', false);
    }
  }

  // ─── Administración ─────────────────────────────────────────────────────

  // Lee y lista los archivos del plugin LSVR Events (para diagnosticar como
  // genera las occurrences). Solo se usa en la pagina de administracion.
  private function lsvr_plugin_dir(): string {
    return WP_PLUGIN_DIR . '/lsvr-events';
  }

  private function lsvr_list_files(string $dir = null, string $prefix = ''): array {
    $dir = $dir ?: $this->lsvr_plugin_dir();
    if (!is_dir($dir)) {
      return [];
    }
    $out = [];
    foreach (scandir($dir) as $name) {
      if ($name === '.' || $name === '..') {
        continue;
      }
      $path = $dir . '/' . $name;
      $rel = $prefix . $name;
      if (is_dir($path)) {
        $out[] = ['path' => $rel . '/', 'type' => 'dir'];
        $out = array_merge($out, $this->lsvr_list_files($path, $rel . '/'));
      } else {
        $out[] = ['path' => $rel, 'type' => 'file', 'size' => filesize($path)];
      }
    }
    return $out;
  }

  private function lsvr_read_file(string $rel): ?string {
    $base = $this->lsvr_plugin_dir();
    $full = realpath($base . '/' . ltrim($rel, '/'));
    $baseReal = realpath($base);
    if (!$full || !$baseReal || strpos($full, $baseReal) !== 0) {
      return null;
    }
    if (!is_file($full) || !is_readable($full)) {
      return null;
    }
    if (filesize($full) > 200000) {
      return '[archivo demasiado grande para volcarlo en el diagnostico: ' . filesize($full) . ' bytes]';
    }
    return (string) file_get_contents($full);
  }

  public function add_menu() {
    add_options_page(
      'Puente de Publicación',
      'Puente de Publicación',
      'manage_options',
      'fago-bridge',
      [$this, 'render_page']
    );
  }

  public function register_settings() {
    register_setting('fago_bridge', self::OPTION_KEY, [
      'type' => 'array',
      'sanitize_callback' => function ($input) {
        $out = [];
        $keys = ['supabase_url', 'service_role_key', 'event_post_type', 'event_timezone'];
        foreach ($keys as $k) {
          $out[$k] = isset($input[$k]) ? sanitize_text_field($input[$k]) : '';
        }
        // Solo se aceptan zonas horarias conocidas por PHP.
        if ($out['event_timezone'] !== '' && !in_array($out['event_timezone'], DateTimeZone::listIdentifiers(), true)) {
          $out['event_timezone'] = '';
        }
        // El tipo de contenido debe ser un slug válido de WordPress.
        $out['event_post_type'] = preg_replace('/[^a-z0-9_\-]/', '', strtolower($out['event_post_type']));
        return $out;
      },
    ]);
  }

  public function render_page() {
    $runNowUrl = wp_nonce_url(
      admin_url('admin-ajax.php?action=fago_bridge_run_now'),
      'fago_bridge_nonce'
    );

    $debugPostId = isset($_GET['fago_debug_post']) ? (int) $_GET['fago_debug_post'] : 0;
    $debugData = null;
    if ($debugPostId && current_user_can('manage_options')) {
      $post = get_post($debugPostId);
      $meta = get_post_meta($debugPostId);
      $terms = wp_get_object_terms($debugPostId, get_object_taxonomies('lsvr_event'));
      $debugData = [
        'post' => $post ? [
          'ID' => $post->ID,
          'post_type' => $post->post_type,
          'post_date' => $post->post_date,
          'post_date_gmt' => $post->post_date_gmt,
          'post_status' => $post->post_status,
        ] : null,
        'meta' => $meta,
        'terms' => array_map(function ($t) {
          return ['term_id' => $t->term_id, 'taxonomy' => $t->taxonomy, 'name' => $t->name, 'slug' => $t->slug];
        }, $terms),
        'wp' => [
          'timezone_string' => get_option('timezone_string'),
          'gmt_offset' => get_option('gmt_offset'),
          'wp_timezone' => wp_timezone_string(),
          'date_format' => get_option('date_format'),
          'time_format' => get_option('time_format'),
        ],
        'supabase_entry' => $this->supabase_find_entry_by_post($debugPostId),
      ];
    }

    // Diagnóstico del código fuente de LSVR Events.
    $lsvrFiles = null;
    $lsvrFileContent = null;
    $lsvrFileRel = '';
    if (current_user_can('manage_options')) {
      $lsvrFiles = $this->lsvr_list_files();
      $lsvrFileRel = isset($_GET['fago_lsvr_file']) ? trim((string) $_GET['fago_lsvr_file']) : '';
      if ($lsvrFileRel) {
        $lsvrFileContent = $this->lsvr_read_file($lsvrFileRel);
      }
    }
    ?>
    <div class="wrap">
      <h1>Puente de Publicación</h1>
      <p>Publica localmente en WordPress las entradas pendientes de la plataforma de contenidos del ayuntamiento (Supabase).</p>
      <form method="post" action="options.php">
        <?php settings_fields('fago_bridge'); ?>
        <table class="form-table" role="presentation">
          <tr>
            <th scope="row"><label for="supabase_url">Supabase URL</label></th>
            <td>
              <input type="url" id="supabase_url" name="fago_bridge_settings[supabase_url]"
                value="<?php echo esc_attr($this->config('supabase_url')); ?>" class="regular-text"
                placeholder="https://xxxx.supabase.co" required />
            </td>
          </tr>
          <tr>
            <th scope="row"><label for="service_role_key">Service Role Key</label></th>
            <td>
              <input type="password" id="service_role_key" name="fago_bridge_settings[service_role_key]"
                value="<?php echo esc_attr($this->config('service_role_key')); ?>" class="regular-text"
                placeholder="Clave service_role de Supabase" required />
              <p class="description">Se guarda en este servidor y solo se usa para leer la lista de pendientes y marcar publicadas.</p>
            </td>
          </tr>
          <tr>
            <th scope="row"><label for="event_post_type">Tipo de contenido de eventos</label></th>
            <td>
              <input type="text" id="event_post_type" name="fago_bridge_settings[event_post_type]"
                value="<?php echo esc_attr($this->config('event_post_type')); ?>" class="regular-text"
                placeholder="<?php echo esc_attr(self::DEFAULT_EVENT_POST_TYPE); ?>" />
              <p class="description">Slug del CPT de eventos registrado en WordPress (por defecto <code>lsvr_event</code>, del plugin LSVR Events). Si el tipo no está registrado, los eventos se publican como noticias normales.</p>
            </td>
          </tr>
          <tr>
            <th scope="row"><label for="event_timezone">Zona horaria de los eventos</label></th>
            <td>
              <input type="text" id="event_timezone" name="fago_bridge_settings[event_timezone]"
                value="<?php echo esc_attr($this->config('event_timezone')); ?>" class="regular-text"
                placeholder="<?php echo esc_attr(self::DEFAULT_EVENT_TIMEZONE); ?>" />
              <p class="description">Zona horaria IANA en la que se guardan las horas de los eventos (por defecto <code>Europe/Madrid</code>). Ejemplos: <code>Atlantic/Canary</code>, <code>UTC</code>.</p>
            </td>
          </tr>
        </table>
        <?php submit_button('Guardar configuración'); ?>
      </form>
      <p>
        <a class="button button-secondary" href="<?php echo esc_url($runNowUrl); ?>">Publicar pendientes ahora</a>
      </p>

      <hr />
      <h2>Diagnóstico de un evento</h2>
      <p>Introduce un ID de post (p. ej. 143 para el evento de demostración) para volcar sus metadatos y taxonomías.</p>
      <form method="get">
        <input type="hidden" name="page" value="fago-bridge" />
        <label for="fago_debug_post">ID de post:</label>
        <input type="number" id="fago_debug_post" name="fago_debug_post" value="<?php echo esc_attr($debugPostId ?: ''); ?>" min="1" />
        <?php submit_button('Ver diagnóstico', 'secondary'); ?>
      </form>
      <?php if ($debugData): ?>
        <h3>Post <?php echo esc_html($debugPostId); ?></h3>
        <pre style="max-height: 480px; overflow: auto; background: #fff; border: 1px solid #ccd0d4; padding: 12px;"><?php echo esc_html(wp_json_encode($debugData, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)); ?></pre>
      <?php elseif ($debugPostId): ?>
        <p>No existe un post con ID <?php echo esc_html($debugPostId); ?>.</p>
      <?php endif; ?>

      <hr />
      <h2>Fuente del plugin LSVR Events</h2>
      <p>Listado de archivos de <code>wp-content/plugins/lsvr-events/</code>. Usa el checkbox para leer un archivo PHP y ver como genera las occurrences.</p>
      <form method="get">
        <input type="hidden" name="page" value="fago-bridge" />
        <input type="hidden" name="fago_debug_post" value="<?php echo esc_attr($debugPostId ?: ''); ?>" />
        <select name="fago_lsvr_file" style="min-width: 40em;">
          <option value="">-- Selecciona un archivo --</option>
          <?php foreach (($lsvrFiles ?: []) as $f): ?>
            <?php if ($f['type'] === 'file' && preg_match('/\.(php|js)$/', $f['path'])): ?>
              <option value="<?php echo esc_attr($f['path']); ?>" <?php selected($lsvrFileRel, $f['path']); ?>><?php echo esc_html($f['path']); ?></option>
            <?php endif; ?>
          <?php endforeach; ?>
        </select>
        <?php submit_button('Leer archivo', 'secondary'); ?>
      </form>
      <?php if ($lsvrFileRel): ?>
        <h3>Archivo: <?php echo esc_html($lsvrFileRel); ?></h3>
        <?php if ($lsvrFileContent !== null): ?>
          <pre style="max-height: 480px; overflow: auto; background: #fff; border: 1px solid #ccd0d4; padding: 12px;"><?php echo esc_html($lsvrFileContent); ?></pre>
        <?php else: ?>
          <p>No se pudo leer el archivo (fuera de la ruta del plugin o no legible).</p>
        <?php endif; ?>
      <?php endif; ?>
    </div>
    <?php
  }
}

$fago_bridge = new FagoBridge();
register_activation_hook(__FILE__, [$fago_bridge, 'activate']);
register_deactivation_hook(__FILE__, [$fago_bridge, 'deactivate']);