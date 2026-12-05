import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface Versions {
  openjanus: string;
  openresty: string;
  nginx: string;
  certbot: string;
  wireguard_tools: string;
  openssl: string;
  dnsmasq: string;
  node: string;
  alpine: string;
  kernel: string;
}

export interface UpdateInfo {
  enabled: boolean;
  current: string;
  latest: string | null;
  available: boolean;
  checked_at: string | null;
  error: string | null;
}

/** Versions, updates and the live nginx configuration */
@Injectable({ providedIn: 'root' })
export class SystemService {
  private readonly _http = inject(HttpClient);
  private readonly _url = `${environment.apiBaseUrl}/system`;

  info() {
    return this._http.get<{ versions: Versions; update: UpdateInfo }>(this._url);
  }

  /** nginx -t on the live configuration */
  test() {
    return this._http.post<{ ok: boolean; output: string }>(`${this._url}/nginx/test`, {});
  }

  /** Everything nginx loads (nginx -T) */
  config() {
    return this._http.get<{ config: string }>(`${this._url}/nginx/config`);
  }
}
