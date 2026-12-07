import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding, withViewTransitions } from '@angular/router';
import { routes } from './app.routes';
import { AuthService } from './common/services/auth/auth.service';
import { errorInterceptor } from './interceptors/error/error-interceptor';
import { provideSpartanHlm } from '@hyperultima/ui/utils';

export const appConfig: ApplicationConfig = {
  providers: [
    // Overlays (dialogs, sheets, menus) in the overlay container, not the
    // browser's top layer, so toasts (z-index) stay above their blurred backdrop
    provideSpartanHlm(),
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withViewTransitions({
        // The page transition is drawn above everything, so it would flash
        // over an open (or closing) overlay such as the phone sidebar
        onViewTransitionCreated: ({ transition }) => {
          if (document.querySelector('.cdk-overlay-pane')) transition.skipTransition();
        },
      }),
      withComponentInputBinding(),
    ),
    provideHttpClient(withInterceptors([errorInterceptor])),
    // Session cookie -> signed-in user, before the first route guard runs
    provideAppInitializer(() => inject(AuthService).load()),
  ],
};
