import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { CertificatesStatus } from '../../common/dtos/status.dto';

/** Certificates plus the domains added on this page */
export interface CertificatesResponse extends CertificatesStatus {
  extra: string[];
}

/** `openjanus certs show` */
export interface CertificateDetails {
  name: string;
  subject: string;
  issuer: string;
  serial: string;
  not_before: string;
  not_after: string;
  sha256: string;
  domains: string[];
  key: { algorithm: string; bits: number | null };
  renewal_key_type: string | null;
}

/** Let's Encrypt certificates */
@Injectable({ providedIn: 'root' })
export class CertificatesService {
  private readonly _http = inject(HttpClient);
  private readonly _url = `${environment.apiBaseUrl}/certificates`;

  list() {
    return this._http.get<CertificatesResponse>(this._url);
  }

  details(name: string) {
    return this._http.get<CertificateDetails>(`${this._url}/${encodeURIComponent(name)}`);
  }

  /** Requests one now, even after a recent failure (background) */
  issue(domain: string) {
    return this._http.post<{ started: boolean }>(
      `${this._url}/${encodeURIComponent(domain)}/issue`,
      {},
    );
  }

  /** Replaces a valid certificate now (background) */
  reissue(domain: string) {
    return this._http.post<{ started: boolean }>(
      `${this._url}/${encodeURIComponent(domain)}/reissue`,
      {},
    );
  }

  /** Renews due certificates now (background) */
  renew() {
    return this._http.post<{ started: boolean }>(`${this._url}/renew`, {});
  }

  revoke(name: string) {
    return this._http.post<void>(`${this._url}/${encodeURIComponent(name)}/revoke`, {});
  }

  delete(name: string) {
    return this._http.delete<void>(`${this._url}/${encodeURIComponent(name)}`);
  }

  addDomain(domain: string) {
    return this._http.post<CertificatesResponse>(`${this._url}/domains`, { domain });
  }

  removeDomain(domain: string) {
    return this._http.delete<void>(`${this._url}/domains/${encodeURIComponent(domain)}`);
  }
}
