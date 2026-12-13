import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { ApiConfigService } from '../../core/api-config.service';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <div class="login-backdrop">
      <mat-card class="login-card" appearance="outlined">
        <mat-card-header>
          <mat-card-title>Japanese Reader</mat-card-title>
          <mat-card-subtitle>
            @if (!auth.loaded() && !connectionFailed()) {
              Connecting to server...
            } @else if (!auth.initialized()) {
              First-run setup: register username &amp; Gemini API key
            } @else {
              Sign in with iPhone Keychain or enter credentials
            }
          </mat-card-subtitle>
        </mat-card-header>

        <mat-card-content>
          @if (!auth.loaded() && !connectionFailed()) {
            <div class="loading-box">
              <mat-spinner diameter="32" />
              @if (wakingUp()) {
                <p class="wake-note">
                  Waking up the free Render API server—this can take up to 50 seconds after idle
                  sleep.
                </p>
              }
            </div>
          } @else if (connectionFailed()) {
            <div class="login-form">
              <div class="error-banner">{{ error() }}</div>
              <button mat-flat-button color="primary" type="button" (click)="checkStatus()">
                Retry Connection
              </button>
            </div>
          } @else {
            <form method="post" (ngSubmit)="submit()" class="login-form">
              <mat-form-field appearance="outline">
                <mat-label>Username</mat-label>
                <input
                  matInput
                  type="text"
                  name="username"
                  [(ngModel)]="username"
                  autocomplete="username"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  required
                />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Gemini API Key</mat-label>
                <input
                  matInput
                  type="password"
                  name="password"
                  [(ngModel)]="geminiKey"
                  [attr.autocomplete]="auth.initialized() ? 'current-password' : 'new-password'"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  required
                />
                <mat-hint>
                  Saved in iPhone Keychain &amp; kept only in this browser session until logout.
                  Never stored in the server database.
                </mat-hint>
              </mat-form-field>

              @if (!auth.initialized()) {
                <mat-form-field appearance="outline">
                  <mat-label>Confirm Gemini API Key</mat-label>
                  <input
                    matInput
                    type="password"
                    name="confirmPassword"
                    [(ngModel)]="confirmKey"
                    autocomplete="new-password"
                    required
                  />
                </mat-form-field>
              }

              @if (error()) {
                <div class="error-banner">{{ error() }}</div>
              }

              <button
                mat-flat-button
                color="primary"
                type="submit"
                [disabled]="submitting()"
                class="submit-btn"
              >
                @if (submitting()) {
                  Please wait...
                } @else if (!auth.initialized()) {
                  Create Account &amp; Enter
                } @else {
                  Sign In
                }
              </button>
            </form>
          }

          <div class="server-toggle">
            <button mat-button type="button" (click)="showServerConfig.set(!showServerConfig())">
              {{ showServerConfig() ? 'Hide API Server URL' : 'API Server URL' }}
            </button>
          </div>

          @if (showServerConfig()) {
            <div class="server-box">
              <mat-form-field appearance="outline" subscriptSizing="dynamic">
                <mat-label>API Base URL (blank = same origin)</mat-label>
                <input
                  matInput
                  [(ngModel)]="customApiUrl"
                  placeholder="https://your-api.onrender.com"
                />
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="applyApiUrl()">Save &amp; Reconnect</button>
            </div>
          }
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styles: `
    .login-backdrop {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: radial-gradient(circle at 30% 15%, #efe7d8 0%, #f7f4ee 65%);
    }

    .login-card {
      width: 100%;
      max-width: 420px;
      padding: 14px 12px;
    }

    mat-card-title {
      font-family: var(--jr-font-serif) !important;
      font-size: 1.6rem !important;
      letter-spacing: 0.02em;
    }

    .loading-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding: 24px 0;
    }

    .wake-note {
      margin: 0;
      text-align: center;
      font-size: 0.86rem;
      color: var(--jr-muted);
    }

    .login-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
      margin-top: 16px;
    }

    .error-banner {
      background: #fdecea;
      color: #b3261e;
      border-radius: 6px;
      padding: 10px 12px;
      font-size: 0.9rem;
    }

    .submit-btn {
      height: 44px;
    }

    .server-toggle {
      margin-top: 10px;
      text-align: center;
    }

    .server-box {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 6px;
    }
  `,
})
export class LoginComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly apiConfig = inject(ApiConfigService);
  private readonly router = inject(Router);

  protected username = '';
  protected geminiKey = '';
  protected confirmKey = '';
  protected customApiUrl = '';
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly wakingUp = signal(false);
  protected readonly connectionFailed = signal(false);
  protected readonly showServerConfig = signal(false);

  private wakeTimer: ReturnType<typeof setTimeout> | null = null;

  async ngOnInit(): Promise<void> {
    this.customApiUrl = this.apiConfig.apiBaseUrl();
    await this.checkStatus();
  }

  ngOnDestroy(): void {
    if (this.wakeTimer) {
      clearTimeout(this.wakeTimer);
    }
  }

  protected async checkStatus(): Promise<void> {
    this.error.set(null);
    this.connectionFailed.set(false);
    this.wakingUp.set(false);
    this.auth.loaded.set(false);

    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    this.wakeTimer = setTimeout(() => this.wakingUp.set(true), 3000);

    try {
      const status = await this.auth.refreshStatus();
      if (status.authenticated) {
        await this.router.navigate(['/today']);
      }
    } catch {
      this.connectionFailed.set(true);
      this.error.set(
        'Unable to reach the API server. If using Render Free, wait a moment and tap Retry.',
      );
    } finally {
      if (this.wakeTimer) {
        clearTimeout(this.wakeTimer);
        this.wakeTimer = null;
      }
      this.wakingUp.set(false);
    }
  }

  protected async applyApiUrl(): Promise<void> {
    this.apiConfig.setCustomApiBaseUrl(this.customApiUrl);
    await this.checkStatus();
  }

  async submit(): Promise<void> {
    this.error.set(null);
    const trimmedUser = this.username.trim();
    const trimmedKey = this.geminiKey.trim();

    if (!trimmedUser) {
      this.error.set('Please enter a username.');
      return;
    }

    if (!this.auth.initialized()) {
      if (trimmedKey.length < 8) {
        this.error.set('Gemini API key must be at least 8 characters.');
        return;
      }
      if (trimmedKey !== this.confirmKey.trim()) {
        this.error.set('Gemini API keys do not match.');
        return;
      }
    } else if (!trimmedKey) {
      this.error.set('Please enter your Gemini API key.');
      return;
    }

    this.submitting.set(true);
    try {
      if (!this.auth.initialized()) {
        await this.auth.setup(trimmedUser, trimmedKey);
      } else {
        await this.auth.login(trimmedUser, trimmedKey);
      }
      await this.router.navigate(['/today']);
    } catch (err) {
      if (err instanceof HttpErrorResponse) {
        this.error.set(err.error?.error || 'Authentication failed.');
      } else {
        this.error.set('Authentication failed.');
      }
    } finally {
      this.submitting.set(false);
    }
  }
}
