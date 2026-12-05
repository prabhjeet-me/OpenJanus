import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

export type RawKind = 'conf' | 'stream';

/** A raw nginx file with what nginx made of it */
export interface RawFile {
  kind: RawKind;
  name: string;
  content: string;
  applied: boolean;
  error: string | null;
}

/** Raw nginx files (only with ADMIN_RAW_CONFIG=true) */
@Injectable({ providedIn: 'root' })
export class RawService {
  private readonly _http = inject(HttpClient);
  private readonly _url = `${environment.apiBaseUrl}/raw`;

  list() {
    return this._http.get<{ enabled: boolean; files: RawFile[] }>(this._url);
  }

  /** Creates or replaces the file and applies it */
  save(kind: RawKind, name: string, content: string) {
    return this._http.put<RawFile>(`${this._url}/${kind}/${name}`, { content });
  }

  remove(kind: RawKind, name: string) {
    return this._http.delete<void>(`${this._url}/${kind}/${name}`);
  }
}
