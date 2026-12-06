import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, of } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** The signed-in admin (GET /api/auth/me) */
export interface Me {
  id: string;
  name: string;
  kind: 'local' | 'oidc';
  totp_enabled: boolean;
}

/** What the sign-in page needs before anyone is signed in */
export interface AuthConfig {
  setup_required: boolean;
  oidc: { enabled: boolean; name: string };
}

/** Session state: loaded once at start, kept in a signal */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly _http = inject(HttpClient);
  private readonly _router = inject(Router);
  private readonly _url = `${environment.apiBaseUrl}/auth`;

  readonly me = signal<Me | null>(null);
  readonly signedIn = computed(() => !!this.me());

  /** Reads the session cookie's user (null when signed out) */
  async load() {
    this.me.set(
      await firstValueFrom(
        this._http.get<Me | null>(`${this._url}/me`).pipe(catchError(() => of(null))),
      ),
    );
    return this.me();
  }

  config() {
    return this._http.get<AuthConfig>(`${this._url}/config`);
  }

  /** Answers { totp_required: true } when the account needs a 2-step code */
  login(username: string, password: string, code?: string) {
    return this._http.post<{ totp_required: boolean }>(`${this._url}/login`, {
      username,
      password,
      code,
    });
  }

  setup(token: string, username: string, password: string) {
    return this._http.post(`${this._url}/setup`, { token, username, password });
  }

  /** Full page navigation: the provider redirects back to /api/auth/oidc/callback */
  ssoUrl() {
    return `${this._url}/oidc/start`;
  }

  async logout() {
    await firstValueFrom(
      this._http.post(`${this._url}/logout`, {}).pipe(catchError(() => of(null))),
    );
    this.me.set(null);
    await this._router.navigateByUrl('/login');
  }

  /** Session ended on the server (expired, password changed): back to sign-in */
  expired() {
    if (!this.me()) return;
    this.me.set(null);
    void this._router.navigate(['/login'], {
      queryParams: { error: 'Your session ended. Please sign in again.' },
    });
  }
}
