import { NginxStatus } from '../../common/dtos/status.dto';

export type SiteType = 'proxy' | 'redirect' | 'static' | 'stream';
export type Access = 'public' | 'vpn' | 'allowlist';

export interface Header {
  name: string;
  value: string;
}

/** An extra path sent to another app: /api -> http://api:8080 */
export interface Route {
  path: string;
  upstream: string;
  strip_path?: boolean;
  websocket?: boolean;
  /** Skips the site's VPN / allowlist rule for this path */
  public?: boolean;
}

/** What the site form sends (fields of other types are ignored by the API) */
export interface SiteInput {
  type: SiteType;
  domain?: string;
  aliases?: string[];
  upstream?: string;
  redirect_to?: string;
  redirect_code?: 301 | 302 | 307 | 308;
  preserve_path?: boolean;
  root?: string;
  spa?: boolean;
  autoindex?: boolean;
  listen_port?: number;
  protocol?: 'tcp' | 'udp';
  access: Access;
  allow?: string[];
  deny?: string[];
  websocket?: boolean;
  timeout?: number | null;
  upstream_host?: boolean;
  request_headers?: Header[];
  routes?: Route[];
  intercept_errors?: boolean;
  strict_headers?: boolean;
  error_pages?: boolean;
  hsts_preload?: boolean;
  no_cache?: boolean;
  headers?: Header[];
  hide_headers?: string[];
  /** null = global limit, 0 = off */
  rate_limit?: number | null;
  /** An empty password keeps the user's current one */
  basic_auth?: { users: { username: string; password?: string }[] } | null;
  max_body_size?: string;
  enabled?: boolean;
}

export interface Site extends Omit<SiteInput, 'basic_auth'> {
  id: string;
  enabled: boolean;
  basic_auth: { users: { username: string }[] } | null;
  created_at: string;
  updated_at: string;
}

/** A site with what the engine made of it */
export interface SiteView extends Site {
  /** applied = live; pending = waiting for its certificate; skipped = nginx refused it */
  state: 'applied' | 'skipped' | 'pending' | 'invalid' | 'disabled';
  error: string | null;
  certificate: { status: string; not_after: string | null; last_error: string | null } | null;
}

export interface SitesResponse {
  sites: SiteView[];
  /** Built-in, admin, raw and hand-written files (read-only here) */
  files: NginxStatus['files'];
}

/** The nginx configuration a site becomes (or why it can't) */
export interface SitePreview {
  conf?: string;
  error?: string;
}
