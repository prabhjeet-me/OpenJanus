import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

export type LogName = 'openjanus' | 'nginx' | 'certbot';

export interface AuditEntry {
  at: string;
  actor: string;
  action: string;
  target: string | null;
  details?: Record<string, unknown>;
}

/** Recent log lines and the audit trail */
@Injectable({ providedIn: 'root' })
export class LogsService {
  private readonly _http = inject(HttpClient);

  lines(name: LogName, lines = 300) {
    return this._http.get<{ name: string; lines: string[] }>(
      `${environment.apiBaseUrl}/logs/${name}`,
      {
        params: new HttpParams().set('lines', lines),
      },
    );
  }

  audit(limit = 200) {
    return this._http.get<AuditEntry[]>(`${environment.apiBaseUrl}/audit`, {
      params: new HttpParams().set('limit', limit),
    });
  }
}
