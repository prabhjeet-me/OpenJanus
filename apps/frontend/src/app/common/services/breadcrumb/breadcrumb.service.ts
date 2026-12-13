import { computed, inject, Service, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';

/** One link of the top bar trail; label null = still loading (skeleton) */
export interface Crumb {
  label: string | null;
  url: string;
}

/** Fixed labels by full path */
const LABELS: Record<string, string> = {
  '/sites': 'Sites',
  '/certificates': 'Certificates',
  '/vpn': 'VPN',
  '/configuration': 'Configuration',
  '/raw': 'Raw nginx',
  '/system': 'System',
  '/logs': 'Logs & activity',
  '/settings': 'Settings',
};

/** Labels of a last path segment under a record (e.g. `/things/:id/settings`) */
const SEGMENTS: Record<string, string> = {};

/** Paths that are not pages of their own (no crumb) */
const SKIP = new Set<string>([]);

/**
 * The top bar breadcrumbs, built from the URL: Dashboard, then one crumb per
 * path segment. Pages with an id in the URL name their crumb with `name()`
 * once they have loaded the record.
 */
@Service()
export class BreadcrumbService {
  private readonly _router = inject(Router);
  /** Names pages gave to their URL */
  private readonly _names = signal<Record<string, string>>({});
  /** Current path, without query or fragment */
  private readonly _path = toSignal(
    this._router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this._router.url.split(/[?#]/)[0]),
    ),
    { initialValue: this._router.url.split(/[?#]/)[0] },
  );

  readonly crumbs = computed<Crumb[]>(() => {
    const segments = this._path().split('/').filter(Boolean);
    const trail: Crumb[] = [{ label: 'Dashboard', url: '/' }];
    let url = '';
    for (const s of segments) {
      url += `/${s}`;
      if (SKIP.has(url)) continue;
      const label =
        LABELS[url] ?? this._names()[url] ?? (trail.length > 1 ? SEGMENTS[s] : undefined);
      trail.push({ label: label ?? null, url });
    }
    return trail;
  });

  /** The page one level up (phones show it as a back button); null on the home page */
  readonly parent = computed(() => {
    const c = this.crumbs();
    return c.length > 1 ? c[c.length - 2] : null;
  });

  /** Names the crumb of a URL (e.g. a record's id → its name) */
  name(url: string, label: string) {
    this._names.update((n) => ({ ...n, [url]: label }));
  }
}
