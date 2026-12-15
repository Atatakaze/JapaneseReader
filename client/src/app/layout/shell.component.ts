import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatListModule } from '@angular/material/list';
import { MatSelectModule } from '@angular/material/select';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { JLPT_LEVELS, type JlptLevel } from '../core/models';
import { SettingsService } from '../core/settings.service';
import { formatNtd, formatTokens, UsageService } from '../core/usage.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatButtonModule,
    MatFormFieldModule,
    MatListModule,
    MatSelectModule,
    MatSidenavModule,
    MatToolbarModule,
  ],
  template: `
    <mat-sidenav-container class="shell-container">
      <mat-sidenav
        #drawer
        [mode]="isHandset() ? 'over' : 'side'"
        [opened]="sidebarOpen()"
        (openedChange)="sidebarOpen.set($event)"
        class="shell-sidenav"
      >
        <div class="brand-block">
          <span class="brand-jp">日本語リーダー</span>
          <span class="brand-sub">Daily Reading & Lookup</span>
        </div>

        <mat-nav-list>
          <a
            mat-list-item
            routerLink="/today"
            routerLinkActive="nav-active"
            (click)="isHandset() && drawer.close()"
          >
            Today
          </a>
          <a
            mat-list-item
            routerLink="/conversation"
            routerLinkActive="nav-active"
            (click)="isHandset() && drawer.close()"
          >
            Conversation
          </a>
          <a
            mat-list-item
            routerLink="/dictionary"
            routerLinkActive="nav-active"
            (click)="isHandset() && drawer.close()"
          >
            Dictionary
          </a>
          <a
            mat-list-item
            routerLink="/archive"
            routerLinkActive="nav-active"
            (click)="isHandset() && drawer.close()"
          >
            Archive & Saved
          </a>
          <a
            mat-list-item
            routerLink="/settings"
            routerLinkActive="nav-active"
            (click)="isHandset() && drawer.close()"
          >
            Settings
          </a>
        </mat-nav-list>
      </mat-sidenav>

      <mat-sidenav-content class="shell-content">
        <mat-toolbar class="shell-toolbar">
          <button
            mat-button
            type="button"
            (click)="drawer.toggle()"
            aria-label="Toggle menu"
            class="menu-toggle"
          >
            ☰
          </button>

          <span class="toolbar-title">Japanese Reader</span>
          <span class="spacer"></span>

          @if (settingsService.settings(); as s) {
            <mat-form-field appearance="outline" subscriptSizing="dynamic" class="level-select">
              <mat-select
                [value]="s.level"
                (selectionChange)="changeLevel($event.value)"
                aria-label="JLPT Level"
              >
                @for (lvl of jlptLevels; track lvl) {
                  <mat-option [value]="lvl">{{ lvl }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          }

          @if (usageMeterText(); as meter) {
            <a
              class="usage-meter"
              [href]="usageService.summary()?.spendUrl || 'https://aistudio.google.com/spend'"
              target="_blank"
              rel="noopener noreferrer"
              title="Open Google AI Studio Spend page"
            >
              {{ meter }}
            </a>
          }

          <button mat-button type="button" (click)="logout()">Log out</button>
        </mat-toolbar>

        <main class="shell-main">
          <router-outlet />
        </main>
      </mat-sidenav-content>
    </mat-sidenav-container>
  `,
  styles: `
    .shell-container {
      height: 100vh;
    }

    .shell-sidenav {
      width: 214px;
      border-right: 1px solid var(--jr-border);
      background: var(--jr-surface);
    }

    .menu-toggle {
      min-width: 36px;
      padding: 0 8px;
    }

    .brand-block {
      display: flex;
      flex-direction: column;
      padding: 22px 18px 16px;
      border-bottom: 1px solid var(--jr-border);
      gap: 2px;
    }

    .brand-jp {
      font-family: var(--jr-font-serif);
      font-weight: 700;
      font-size: 1.2rem;
      letter-spacing: 0.04em;
      color: var(--jr-ink);
    }

    .brand-sub {
      font-size: 0.72rem;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--jr-muted);
    }

    .nav-active {
      background: var(--jr-accent-soft) !important;
      color: var(--jr-accent) !important;
      font-weight: 600;
      border-right: 3px solid var(--jr-accent);
    }

    .shell-toolbar {
      background: var(--jr-surface);
      border-bottom: 1px solid var(--jr-border);
      gap: 12px;
      flex-wrap: wrap;
      min-height: 64px;
      height: auto;
      padding: 8px 20px;
    }

    .toolbar-title {
      font-family: var(--jr-font-serif);
      font-weight: 600;
      font-size: 1.15rem;
      letter-spacing: 0.02em;
    }

    .spacer {
      flex: 1 1 auto;
    }

    .level-select {
      width: 86px;
      font-size: 0.85rem;
    }

    .usage-meter {
      display: inline-flex;
      align-items: center;
      padding: 5px 12px;
      border-radius: 999px;
      background: var(--jr-surface-alt);
      border: 1px solid var(--jr-border);
      color: var(--jr-ink);
      font-size: 0.78rem;
      font-weight: 500;
      text-decoration: none;
      white-space: nowrap;
      transition: background-color 150ms ease;

      &:hover {
        background: #e8e1d3;
      }
    }

    .shell-main {
      min-height: calc(100vh - 61px);
      background: var(--jr-bg);
    }
  `,
})
export class ShellComponent implements OnInit {
  protected readonly settingsService = inject(SettingsService);
  protected readonly usageService = inject(UsageService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly breakpointObserver = inject(BreakpointObserver);

  protected readonly jlptLevels = JLPT_LEVELS;
  protected readonly levelUpdating = signal(false);
  protected readonly sidebarOpen = signal(
    !this.breakpointObserver.isMatched(Breakpoints.Handset),
  );

  protected readonly isHandset = toSignal(
    this.breakpointObserver.observe([Breakpoints.Handset]).pipe(map((r) => r.matches)),
    { initialValue: false },
  );

  protected readonly usageMeterText = computed(() => {
    const u = this.usageService.summary();
    if (!u) {
      return null;
    }
    return `Today ${formatTokens(u.todayTokens)} tok · Month ${formatNtd(u.monthCostTwd)} / est. ${formatNtd(u.estimatedRemainingCreditTwd)} left`;
  });

  async ngOnInit(): Promise<void> {
    await Promise.all([this.settingsService.load(), this.usageService.load()]);
  }

  async changeLevel(level: JlptLevel): Promise<void> {
    if (this.levelUpdating()) {
      return;
    }
    this.levelUpdating.set(true);
    try {
      await this.settingsService.update({ level });
    } finally {
      this.levelUpdating.set(false);
    }
  }

  async logout(): Promise<void> {
    await this.authService.logout();
    await this.router.navigate(['/login']);
  }
}
