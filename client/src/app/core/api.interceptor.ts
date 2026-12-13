import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { ApiConfigService } from './api-config.service';
import {
  clearSessionCredentials,
  getSessionGeminiKey,
  getSessionToken,
} from './session-store';

export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) {
    return next(req);
  }

  const apiConfig = inject(ApiConfigService);
  const router = inject(Router);

  const setHeaders: Record<string, string> = {};
  const token = getSessionToken();
  if (token) {
    setHeaders['Authorization'] = `Bearer ${token}`;
  }
  const geminiKey = getSessionGeminiKey();
  if (geminiKey) {
    setHeaders['X-Gemini-Key'] = geminiKey;
  }

  const rewritten = req.clone({
    url: apiConfig.apiUrl(req.url),
    setHeaders,
  });

  const isAuthEndpoint = req.url.startsWith('/api/auth/');

  return next(rewritten).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401 && !isAuthEndpoint) {
        clearSessionCredentials();
        void router.navigate(['/login']);
      }
      return throwError(() => err);
    }),
  );
};
