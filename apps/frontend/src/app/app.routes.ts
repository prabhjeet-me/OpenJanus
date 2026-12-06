import { Routes } from '@angular/router';
import { authGuard } from './guards/auth/auth-guard';
import { unauthGuard } from './guards/unauth/unauth-guard';

/**
 * Sign-in (and first-account setup) at /login; everything else needs a
 * session. The shell is rendered by AppComponent, so signed-in routes have
 * no parent component. Query params bind to inputs (withComponentInputBinding).
 */
export const routes: Routes = [
  {
    path: 'login',
    canActivate: [unauthGuard],
    loadComponent: () => import('./components/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    canActivate: [authGuard],
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./components/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'sites',
        loadComponent: () =>
          import('./components/sites/sites.component').then((m) => m.SitesComponent),
      },
      {
        path: 'certificates',
        loadComponent: () =>
          import('./components/certificates/certificates.component').then(
            (m) => m.CertificatesComponent,
          ),
      },
      {
        path: 'vpn',
        loadComponent: () =>
          import('./components/peers/peers.component').then((m) => m.PeersComponent),
      },
      {
        path: 'configuration',
        loadComponent: () =>
          import('./components/configuration/configuration.component').then(
            (m) => m.ConfigurationComponent,
          ),
      },
      {
        path: 'raw',
        loadComponent: () => import('./components/raw/raw.component').then((m) => m.RawComponent),
      },
      {
        path: 'system',
        loadComponent: () =>
          import('./components/system/system.component').then((m) => m.SystemComponent),
      },
      {
        path: 'logs',
        loadComponent: () =>
          import('./components/logs/logs.component').then((m) => m.LogsComponent),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./components/settings/settings.component').then((m) => m.SettingsComponent),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
