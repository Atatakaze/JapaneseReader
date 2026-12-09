import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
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
            @if (!auth.loaded()) {
              Checking session...
            } @else if (!auth.initialized()) {
              First-run setup: create your password
            } @else {
              Sign in to continue
            }
          </mat-card-subtitle>
        </mat-card-header>

        <mat-card-content>
          @if (!auth.loaded()) {
            <div class="loading-box">
              <mat-spinner diameter="32" />
            </div>
          } @else {
            <form (ngSubmit)="submit()" class="login-form">
              <mat-form-field appearance="outline">
                <mat-label>Password</mat-label>
                <input
                  matInput
                  type="password"
                  name="password"
                  [(ngModel)]="password"
                  autocomplete="current-password"
                  required
                />
              </mat-form-field>

              @if (!auth.initialized()) {
                <mat-form-field appearance="outline">
                  <mat-label>Confirm password</mat-label>
                  <input
                    matInput
                    type="password"
                    name="confirmPassword"
                    [(ngModel)]="confirmPassword"
                    autocomplete="new-password"
                    required
                  />
                  <mat-hint>Minimum 8 characters</mat-hint>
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
                  Set Password & Enter
                } @else {
                  Sign In
                }
              </button>
            </form>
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
      max-width: 410px;
      padding: 14px 12px;
    }

    mat-card-title {
      font-family: var(--jr-font-serif) !important;
      font-size: 1.6rem !important;
      letter-spacing: 0.02em;
    }

    .loading-box {
      display: flex;
      justify-content: center;
      padding: 24px 0;
    }

    .login-form {
      display: flex;
      flex-direction: column;
      gap: 12px;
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
  `,
})
export class LoginComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected password = '';
  protected confirmPassword = '';
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const status = await this.auth.refreshStatus();
      if (status.authenticated) {
        await this.router.navigate(['/today']);
      }
    } catch {
      this.error.set('Unable to reach server.');
    }
  }

  async submit(): Promise<void> {
    this.error.set(null);

    if (!this.auth.initialized()) {
      if (this.password.length < 8) {
        this.error.set('Password must be at least 8 characters.');
        return;
      }
      if (this.password !== this.confirmPassword) {
        this.error.set('Passwords do not match.');
        return;
      }
    } else if (!this.password) {
      this.error.set('Please enter your password.');
      return;
    }

    this.submitting.set(true);
    try {
      if (!this.auth.initialized()) {
        await this.auth.setup(this.password);
      } else {
        await this.auth.login(this.password);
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
