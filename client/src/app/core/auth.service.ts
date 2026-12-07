import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { AuthStatus } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly initialized = signal(false);
  readonly authenticated = signal(false);
  readonly loaded = signal(false);

  async refreshStatus(): Promise<AuthStatus> {
    const status = await firstValueFrom(this.http.get<AuthStatus>('/api/auth/status'));
    this.initialized.set(status.initialized);
    this.authenticated.set(status.authenticated);
    this.loaded.set(true);
    return status;
  }

  async setup(password: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/setup', { password }));
    this.initialized.set(true);
    this.authenticated.set(true);
    this.loaded.set(true);
  }

  async login(password: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/login', { password }));
    this.initialized.set(true);
    this.authenticated.set(true);
    this.loaded.set(true);
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/logout', {}));
    this.authenticated.set(false);
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await firstValueFrom(
      this.http.post('/api/auth/change-password', { currentPassword, newPassword }),
    );
  }
}
