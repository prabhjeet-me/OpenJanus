import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface Admin {
  id: string;
  username: string;
  totp_enabled: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface TotpSetup {
  secret: string;
  otpauth_url: string;
  /** null when the server has no qrencode (development) */
  qr_svg: string | null;
}

/** Own account (password, 2-step sign-in) and other admins */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly _http = inject(HttpClient);
  private readonly _account = `${environment.apiBaseUrl}/account`;
  private readonly _admins = `${environment.apiBaseUrl}/admins`;

  changePassword(current: string, password: string) {
    return this._http.post<void>(`${this._account}/password`, { current, password });
  }

  setup2fa() {
    return this._http.post<TotpSetup>(`${this._account}/2fa/setup`, {});
  }

  enable2fa(code: string) {
    return this._http.post<void>(`${this._account}/2fa/enable`, { code });
  }

  disable2fa(password: string) {
    return this._http.post<void>(`${this._account}/2fa/disable`, { password });
  }

  admins() {
    return this._http.get<Admin[]>(this._admins);
  }

  addAdmin(username: string, password: string) {
    return this._http.post<Admin>(this._admins, { username, password });
  }

  removeAdmin(id: string) {
    return this._http.delete<void>(`${this._admins}/${id}`);
  }
}
