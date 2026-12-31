import { inject } from '@angular/core';
import { Router, CanActivateFn, UrlTree } from '@angular/router';
import { Observable, map } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = (route, state): boolean | UrlTree | Observable<boolean | UrlTree> => {
  const authService = inject(AuthService);
  const router = inject(Router);
  
  if (authService.isAuthenticated()) {
    return true;
  }
  
  // Return UrlTree instead of imperative navigation
  const toLogin = () => router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

  if (!authService.canRefresh()) {
    return toLogin();
  }

  // The access token lives 15 minutes, the refresh token 7 days. Renew instead of logging out.
  return authService.ensureAuthenticated().pipe(map(ok => ok || toLogin()));
};
