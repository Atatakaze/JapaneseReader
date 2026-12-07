import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.loaded()) {
    try {
      await auth.refreshStatus();
    } catch {
      return router.createUrlTree(['/login']);
    }
  }

  if (auth.authenticated()) {
    return true;
  }

  return router.createUrlTree(['/login']);
};
