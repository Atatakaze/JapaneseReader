import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { AuthStatus } from './models';
import {
  clearSessionCredentials,
  setSessionGeminiKey,
  setSessionToken,
} from './session-store';

interface AuthTokenResponse {
  ok: boolean;
  token: string;
  username: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly initialized = signal(false);
  readonly authenticated = signal(false);
  readonly username = signal<string | null>(null);
  readonly loaded = signal(false);

  async refreshStatus(): Promise<AuthStatus> {
    const status = await firstValueFrom(this.http.get<AuthStatus>('/api/auth/status'));
    this.initialized.set(status.initialized);
    this.authenticated.set(status.authenticated);
    this.username.set(status.username ?? null);
    this.loaded.set(true);
    return status;
  }

  async setup(username: string, apiKey: string): Promise<void> {
    const res = await firstValueFrom(
      this.http.post<AuthTokenResponse>('/api/auth/setup', { username, apiKey }),
    );
    setSessionToken(res.token);
    setSessionGeminiKey(apiKey.trim());
    this.initialized.set(true);
    this.authenticated.set(true);
    this.username.set(res.username);
    this.loaded.set(true);
  }

  async login(username: string, apiKey: string): Promise<void> {
    const res = await firstValueFrom(
      this.http.post<AuthTokenResponse>('/api/auth/login', { username, apiKey }),
    );
    setSessionToken(res.token);
    setSessionGeminiKey(apiKey.trim());
    this.initialized.set(true);
    this.authenticated.set(true);
    this.username.set(res.username);
    this.loaded.set(true);
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      clearSessionCredentials();
      this.authenticated.set(false);
      this.username.set(null);
    }
  }

  async rotateKey(currentApiKey: string, newApiKey: string): Promise<void> {
    await firstValueFrom(
      this.http.post('/api/auth/rotate-key', { currentApiKey, newApiKey }),
    );
    setSessionGeminiKey(newApiKey.trim());
  }
}
