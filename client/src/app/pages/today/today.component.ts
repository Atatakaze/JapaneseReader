import { Component, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { DailyPackDetail, PackProgressEvent, PackVocabItem } from '../../core/models';
import { PacksService } from '../../core/packs.service';
import { SavedWordsService } from '../../core/saved-words.service';
import { UsageService } from '../../core/usage.service';
import { GenerateDialogComponent } from './generate-dialog.component';

@Component({
  selector: 'app-today',
  standalone: true,
  imports: [
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatDialogModule,
    MatProgressBarModule,
  ],
  template: `
    <div class="jr-page">
      <div class="today-header">
        <div>
          <h1>Today's Practice</h1>
          <p class="date-sub">{{ todayDate() }}</p>
        </div>

        <div class="header-actions">
          @if (pack()) {
            <button
              mat-stroked-button
              type="button"
              [disabled]="generating()"
              (click)="openGenerateDialog('add-one')"
            >
              + Add 1 AI Article
            </button>
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="generating()"
              (click)="openGenerateDialog('replace')"
            >
              Regenerate Pack
            </button>
          } @else {
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="generating()"
              (click)="openGenerateDialog('replace')"
            >
              Generate Today's Pack
            </button>
          }
        </div>
      </div>

      @if (generating()) {
        <mat-card appearance="outlined" class="progress-card">
          <mat-card-content class="progress-body">
            <div class="progress-title">Preparing today's pack...</div>
            <mat-progress-bar mode="determinate" [value]="progressPercent()" />
            <ul class="step-list">
              @for (ev of progressLog(); track $index) {
                <li [class]="ev.status">
                  <span>
                    @if (ev.status === 'done') { ✓ }
                    @else if (ev.status === 'warning') { ⚠️ }
                    @else { ⋯ }
                  </span>
                  {{ ev.message }}
                </li>
              }
            </ul>
          </mat-card-content>
        </mat-card>
      }

      @if (error()) {
        <mat-card appearance="outlined" class="error-card">
          <mat-card-content>{{ error() }}</mat-card-content>
        </mat-card>
      }

      @if (pack(); as p) {
        @if (p.warnings.length > 0) {
          <mat-card appearance="outlined" class="warn-card">
            <mat-card-content>
              <strong>Notes:</strong>
              <ul class="warn-list">
                @for (w of p.warnings; track $index) {
                  <li>{{ w }}</li>
                }
              </ul>
            </mat-card-content>
          </mat-card>
        }

        <!-- Articles -->
        <section class="section-block">
          <h2>Table of Contents ({{ p.articles.length }})</h2>
          <div class="articles-grid">
            @for (art of p.articles; track art.id; let idx = $index) {
              <mat-card appearance="outlined" class="article-card">
                <mat-card-content class="article-card-body">
                  <div class="chapter-num">Chapter {{ idx + 1 < 10 ? '0' + (idx + 1) : idx + 1 }}</div>
                  <a [routerLink]="['/read', art.id]" class="art-title">{{ art.title }}</a>
                  <div class="pills">
                    <span class="pill level">≈{{ art.level }}</span>
                    <span class="pill">{{ art.category }}</span>
                    <span class="pill">{{ art.source }}</span>
                    <span class="pill">{{ art.readingTimeMin }} min</span>
                    @if (art.isAiGenerated) {
                      <span class="pill ai">🤖 AI</span>
                    }
                    @if (art.category === 'music' || art.source === 'yorushika' || art.source === 'lrclib') {
                      <span class="pill song">🎵 Song</span>
                    }
                    @if (art.isRead) {
                      <span class="pill read">✓ Read</span>
                    }
                  </div>
                  <div class="card-footer">
                    <a mat-stroked-button color="primary" [routerLink]="['/read', art.id]">
                      Open in Reader
                    </a>
                  </div>
                </mat-card-content>
              </mat-card>
            }
          </div>
        </section>

        <!-- Vocabulary of the day -->
        @if (p.vocab.length > 0) {
          <section class="section-block">
            <h2>Vocabulary of the Day ({{ p.vocab.length }})</h2>
            <div class="vocab-grid">
              @for (v of p.vocab; track v.headword + v.reading) {
                <mat-card appearance="outlined">
                  <mat-card-content class="vocab-card">
                    <div>
                      <div class="vocab-head">
                        <strong>{{ v.headword }}</strong>
                        <span class="vocab-reading">{{ v.reading }}</span>
                      </div>
                      <div class="vocab-meaning">{{ v.meaning }}</div>
                    </div>
                    <button
                      mat-button
                      type="button"
                      (click)="toggleSaveVocab(v)"
                    >
                      {{ isVocabSaved(v) ? '★' : '☆' }}
                    </button>
                  </mat-card-content>
                </mat-card>
              }
            </div>
          </section>
        }
      } @else if (!loading() && !generating()) {
        <mat-card appearance="outlined">
          <mat-card-content class="empty-state">
            <h2>No pack generated for today yet</h2>
            <p>
              Click <strong>Generate Today's Pack</strong> to preview token &amp; NT$ estimates and
              prepare today's Japanese articles and vocabulary.
            </p>
            <button
              mat-flat-button
              color="primary"
              type="button"
              (click)="openGenerateDialog('replace')"
            >
              Generate Today's Pack
            </button>
          </mat-card-content>
        </mat-card>
      }
    </div>
  `,
  styles: `
    .today-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 24px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--jr-border);

      h1 {
        margin: 0;
        font-family: var(--jr-font-serif);
        font-size: 1.85rem;
        font-weight: 600;
        letter-spacing: 0.01em;
      }
    }

    .date-sub {
      margin: 4px 0 0;
      color: var(--jr-muted);
      font-size: 0.82rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }

    .header-actions {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }

    .progress-card,
    .error-card,
    .warn-card {
      margin-bottom: 18px;
    }

    .progress-body {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 16px !important;
    }

    .progress-title {
      font-weight: 600;
    }

    .step-list {
      margin: 0;
      padding-left: 18px;
      font-size: 0.88rem;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .error-card {
      background: #fdecea;
      color: #b3261e;
    }

    .warn-card {
      background: #fef7e0;
      color: #8a5300;
    }

    .warn-list {
      margin: 6px 0 0;
      padding-left: 18px;
      font-size: 0.86rem;
    }

    .section-block {
      margin-bottom: 32px;

      h2 {
        margin: 0 0 14px;
        font-family: var(--jr-font-serif);
        font-size: 1.25rem;
        font-weight: 600;
        letter-spacing: 0.02em;
      }
    }

    .articles-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(295px, 1fr));
      gap: 16px;
    }

    .article-card {
      transition: transform 160ms ease, border-color 160ms ease;

      &:hover {
        transform: translateY(-2px);
        border-color: #c8beac !important;
      }
    }

    .article-card-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 18px !important;
      height: 100%;
    }

    .chapter-num {
      font-size: 0.72rem;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--jr-muted);
    }

    .art-title {
      font-family: var(--jr-font-serif);
      font-size: 1.16rem;
      font-weight: 600;
      color: var(--jr-ink);
      text-decoration: none;
      line-height: 1.5;

      &:hover {
        color: var(--jr-accent);
      }
    }

    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .pill {
      font-size: 0.72rem;
      letter-spacing: 0.03em;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--jr-surface-alt);
      border: 1px solid var(--jr-border);
      color: var(--jr-muted);

      &.level {
        background: var(--jr-accent-soft);
        border-color: #cad5e4;
        color: var(--jr-accent);
        font-weight: 600;
      }

      &.ai {
        background: #f3edf5;
        border-color: #dfd0e4;
        color: #633974;
      }

      &.song {
        background: #faeee9;
        border-color: #ebc9be;
        color: var(--jr-terracotta);
      }

      &.read {
        background: #e9f2ed;
        border-color: #c5ded0;
        color: var(--jr-sage);
      }
    }

    .card-footer {
      margin-top: auto;
      padding-top: 6px;
    }

    .vocab-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 10px;
    }

    .vocab-card {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      padding: 12px 14px !important;
    }

    .vocab-head {
      display: flex;
      gap: 8px;
      align-items: baseline;
    }

    .vocab-reading {
      font-size: 0.84rem;
      color: var(--jr-muted);
    }

    .vocab-meaning {
      font-size: 0.86rem;
      color: #3c4252;
      margin-top: 2px;
    }

    .empty-state {
      text-align: center;
      padding: 36px 20px !important;

      h2 {
        margin: 0 0 8px;
      }

      p {
        color: var(--jr-muted);
        margin: 0 0 18px;
      }
    }
  `,
})
export class TodayComponent implements OnInit {
  private readonly packsService = inject(PacksService);
  private readonly usageService = inject(UsageService);
  private readonly savedWordsService = inject(SavedWordsService);
  private readonly dialog = inject(MatDialog);

  protected readonly todayDate = signal('');
  protected readonly pack = signal<DailyPackDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly generating = signal(false);
  protected readonly progressPercent = signal(0);
  protected readonly progressLog = signal<PackProgressEvent[]>([]);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const [today] = await Promise.all([
        this.packsService.getToday(),
        this.savedWordsService.load(),
      ]);
      this.todayDate.set(today.date);
      this.pack.set(today.pack);
    } finally {
      this.loading.set(false);
    }
  }

  protected async openGenerateDialog(mode: 'replace' | 'add-one'): Promise<void> {
    this.error.set(null);
    try {
      const estimate = await this.packsService.estimate(mode);
      const ref = this.dialog.open(GenerateDialogComponent, {
        data: { mode, estimate },
      });
      const confirmed = await firstValueFrom(ref.afterClosed());
      if (!confirmed) {
        return;
      }
      await this.runGeneration(mode);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Failed to prepare estimate.');
    }
  }

  private async runGeneration(mode: 'replace' | 'add-one'): Promise<void> {
    this.generating.set(true);
    this.progressPercent.set(5);
    this.progressLog.set([]);
    this.error.set(null);

    try {
      const generated = await this.packsService.generateWithProgress(mode, (ev) => {
        this.progressPercent.set(ev.progress);
        this.progressLog.update((log) => [...log, ev]);
      });
      this.pack.set(generated);
      await this.usageService.load();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Generation failed.');
      await this.usageService.load();
    } finally {
      this.generating.set(false);
    }
  }

  protected isVocabSaved(v: PackVocabItem): boolean {
    return this.savedWordsService.findSaved(v.headword, v.reading) !== undefined;
  }

  protected async toggleSaveVocab(v: PackVocabItem): Promise<void> {
    const existing = this.savedWordsService.findSaved(v.headword, v.reading);
    if (existing) {
      await this.savedWordsService.remove(existing.id);
      return;
    }
    await this.savedWordsService.save({
      dictEntryId: v.dictEntryId,
      headword: v.headword,
      reading: v.reading,
      meaning: v.meaning,
      articleId: v.articleId,
    });
  }
}
