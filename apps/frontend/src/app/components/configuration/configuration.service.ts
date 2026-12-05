import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

/** One setting: environment (locked) > admin UI > default */
export interface Setting {
  name: string;
  value: string;
  default: string;
  source: 'env' | 'ui' | 'default';
  locked: boolean;
}

export interface SettingsResponse {
  settings: Setting[];
  admin_ui: boolean;
  admin_public: boolean;
  raw_config: boolean;
}

/** nginx, certificate, VPN and log settings */
@Injectable({ providedIn: 'root' })
export class ConfigurationService {
  private readonly _http = inject(HttpClient);
  private readonly _url = `${environment.apiBaseUrl}/settings`;

  get() {
    return this._http.get<SettingsResponse>(this._url);
  }

  /** Editable settings (empty = default); the API answers 400 with the engine's reasons */
  save(values: Record<string, string>) {
    return this._http.put<SettingsResponse>(this._url, { values });
  }
}
