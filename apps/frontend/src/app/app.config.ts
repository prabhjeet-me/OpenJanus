import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { AuthService } from './common/services/auth/auth.service';
import { errorInterceptor } from './interceptors/error/error-interceptor';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';

export const appConfig: ApplicationConfig = {
  providers: [
    // Overlays (dialogs, sheets, menus) in the overlay container, not the
    // browser's top layer, so toasts (z-index) stay above their blurred backdrop
    provideSpartanHlm(),
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([errorInterceptor])),
    // Session cookie -> signed-in user, before the first route guard runs
    provideAppInitializer(() => inject(AuthService).load()),
  ],
};
