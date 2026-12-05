import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { EngineStatus } from '../../common/dtos/status.dto';

/** Engine status (also used by pages that show a part of it) */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly _http = inject(HttpClient);
  private readonly _url = `${environment.apiBaseUrl}/status`;

  status() {
    return this._http.get<EngineStatus>(this._url);
  }

  /** Re-reads /etc/openjanus/conf and reloads nginx */
  reload() {
    return this._http.post<EngineStatus>(`${this._url}/reload`, {});
  }
}
