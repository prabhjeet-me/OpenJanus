import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { toast } from '@spartan-ng/brain/sonner';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../common/services/auth/auth.service';

/**
 * API calls: sends the CSRF header on every request (the API refuses writes
 * without it), shows errors as toasts with the request id, and sends the
 * user back to sign-in when the session has ended.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiBaseUrl)) return next(req);
  const auth = inject(AuthService);
  return next(req.clone({ setHeaders: { 'X-OpenJanus': '1' } })).pipe(
    catchError((err: HttpErrorResponse) => {
      const silent = req.url.endsWith('/auth/me');
      if (err.status === 401 && !req.url.includes('/auth/')) {
        auth.expired();
      } else if (!silent) {
        const message = err.error?.message;
        toast.error(
          Array.isArray(message)
            ? message.join(' · ')
            : message || err.statusText || 'Request failed',
          {
            description: err.headers.get('x-request-id') ?? undefined,
          },
        );
      }
      return throwError(() => err);
    }),
  );
};
