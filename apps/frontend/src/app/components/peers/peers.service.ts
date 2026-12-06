import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { PeerStatus, VpnStatus } from '../../common/dtos/status.dto';

/** A peer's client configuration (contains its private key) */
export interface PeerConfig {
  name: string;
  conf: string;
  qr_svg: string;
}

/** WireGuard peers */
@Injectable({ providedIn: 'root' })
export class PeersService {
  private readonly _http = inject(HttpClient);
  private readonly _url = `${environment.apiBaseUrl}/peers`;

  vpn() {
    return this._http.get<VpnStatus>(this._url);
  }

  /** ip is optional: the next free address is used */
  create(name: string, ip?: string, note?: string) {
    return this._http.post<PeerStatus>(this._url, {
      name,
      ...(ip ? { ip } : {}),
      ...(note ? { note } : {}),
    });
  }

  update(name: string, change: { enabled?: boolean; ip?: string; note?: string }) {
    return this._http.patch<PeerStatus>(`${this._url}/${encodeURIComponent(name)}`, change);
  }

  /** Revokes the peer at once */
  remove(name: string) {
    return this._http.delete<void>(`${this._url}/${encodeURIComponent(name)}`);
  }

  /** New keys for the peer (its old config stops working) */
  rotate(name: string) {
    return this._http.post<PeerStatus>(`${this._url}/${encodeURIComponent(name)}/rotate`, {});
  }

  /** New server keys (every client must import its config again) */
  rotateServerKey() {
    return this._http.post<VpnStatus>(`${this._url}/rotate-server-key`, {});
  }

  config(name: string) {
    return this._http.get<PeerConfig>(`${this._url}/${encodeURIComponent(name)}/config`);
  }
}
