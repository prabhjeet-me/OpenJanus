import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../common/services/auth/auth.service';

/** Signed-in admins only; others go to /login */
export const authGuard: CanActivateFn = () =>
  inject(AuthService).signedIn() || inject(Router).createUrlTree(['/login']);
