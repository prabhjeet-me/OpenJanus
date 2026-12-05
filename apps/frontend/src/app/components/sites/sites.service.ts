import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';
import { SiteInput, SitePreview, SitesResponse, SiteView } from './sites.service.dto';

/** Sites managed in the admin UI */
@Injectable({ providedIn: 'root' })
export class SitesService {
  private readonly _http = inject(HttpClient);
  private readonly _url = `${environment.apiBaseUrl}/sites`;

  list() {
    return this._http.get<SitesResponse>(this._url);
  }

  create(site: SiteInput) {
    return this._http.post<SiteView>(this._url, site);
  }

  update(id: string, site: SiteInput) {
    return this._http.put<SiteView>(`${this._url}/${id}`, site);
  }

  setEnabled(id: string, enabled: boolean) {
    return this._http.patch<SiteView>(`${this._url}/${id}`, { enabled });
  }

  remove(id: string) {
    return this._http.delete<void>(`${this._url}/${id}`);
  }

  /** The nginx configuration the form would produce (nothing is saved) */
  preview(site: SiteInput, id?: string) {
    return this._http.post<SitePreview>(`${this._url}/preview`, site, { params: id ? { id } : {} });
  }

  /** The nginx configuration of a saved site */
  config(id: string) {
    return this._http.get<{ conf: string }>(`${this._url}/${id}/config`);
  }
}
