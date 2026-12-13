import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule } from '@angular/material/tabs';
import { Router, RouterLink } from '@angular/router';
import { ArticlesService } from '../../core/articles.service';
import {
  AVAILABLE_CATEGORIES,
  JLPT_LEVELS,
  type ArticleSummary,
  type JlptLevel,
} from '../../core/models';
import { SavedWordsService } from '../../core/saved-words.service';

@Component({
  selector: 'app-archive',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatTabsModule,
  ],
  template: `
    <div class="jr-page">
      <div class="jr-page-header">
        <h1>Archive &amp; Saved Words</h1>
        <p>Browse articles, paste your own Japanese text to read, and manage ☆ saved vocabulary.</p>
      </div>

      <mat-tab-group>
        <mat-tab label="Articles">
          <div class="tab-body">
            <div class="top-bar">
              <div class="filters">
                <mat-form-field appearance="outline" subscriptSizing="dynamic" class="filter-field">
                  <mat-label>Source</mat-label>
                  <mat-select [value]="filterSource()" (selectionChange)="onFilterSource($event.value)">
                    <mat-option value="">All</mat-option>
                    <mat-option value="yomimaru">Yomimaru</mat-option>
                    <mat-option value="shinobi">Shinobi</mat-option>
                    <mat-option value="nhk-easy">NHK Easy</mat-option>
                    <mat-option value="yorushika">Yorushika</mat-option>
                    <mat-option value="lrclib">LRCLIB (Songs)</mat-option>
                    <mat-option value="gemini">Gemini AI</mat-option>
                    <mat-option value="manual">Manual</mat-option>
                  </mat-select>
                </mat-form-field>

                <mat-form-field appearance="outline" subscriptSizing="dynamic" class="filter-field">
                  <mat-label>Category</mat-label>
                  <mat-select [value]="filterCategory()" (selectionChange)="onFilterCategory($event.value)">
                    <mat-option value="">All</mat-option>
                    @for (cat of categories; track cat.id) {
                      <mat-option [value]="cat.id">{{ cat.label }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>

                <mat-form-field appearance="outline" subscriptSizing="dynamic" class="filter-field">
                  <mat-label>Level</mat-label>
                  <mat-select [value]="filterLevel()" (selectionChange)="onFilterLevel($event.value)">
                    <mat-option value="">All</mat-option>
                    @for (lvl of jlptLevels; track lvl) {
                      <mat-option [value]="lvl">{{ lvl }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>

                <mat-form-field appearance="outline" subscriptSizing="dynamic" class="filter-field">
                  <mat-label>Status</mat-label>
                  <mat-select [value]="filterRead()" (selectionChange)="onFilterRead($event.value)">
                    <mat-option value="">All</mat-option>
                    <mat-option value="false">Unread</mat-option>
                    <mat-option value="true">Read</mat-option>
                  </mat-select>
                </mat-form-field>
              </div>

              <button
                mat-flat-button
                color="primary"
                type="button"
                (click)="showAddForm.set(!showAddForm())"
              >
                {{ showAddForm() ? 'Hide Form' : '+ Paste Japanese Text' }}
              </button>
            </div>

            @if (showAddForm()) {
              <mat-card appearance="outlined" class="add-card">
                <mat-card-content class="add-form">
                  <mat-form-field appearance="outline">
                    <mat-label>Article Title</mat-label>
                    <input matInput [(ngModel)]="newTitle" placeholder="e.g. 今日のニュース" />
                  </mat-form-field>

                  <div class="form-row">
                    <mat-form-field appearance="outline">
                      <mat-label>Level</mat-label>
                      <mat-select [(ngModel)]="newLevel">
                        @for (lvl of jlptLevels; track lvl) {
                          <mat-option [value]="lvl">{{ lvl }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>

                    <mat-form-field appearance="outline">
                      <mat-label>Category</mat-label>
                      <mat-select [(ngModel)]="newCategory">
                        @for (cat of categories; track cat.id) {
                          <mat-option [value]="cat.id">{{ cat.label }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>
                  </div>

                  <mat-form-field appearance="outline">
                    <mat-label>Japanese Text</mat-label>
                    <textarea
                      matInput
                      rows="6"
                      [(ngModel)]="newBody"
                      placeholder="Paste Japanese text here to tokenize with furigana and tap-to-look-up..."
                    ></textarea>
                  </mat-form-field>

                  @if (addError()) {
                    <div class="err-text">{{ addError() }}</div>
                  }

                  <div class="form-actions">
                    <button
                      mat-flat-button
                      color="primary"
                      type="button"
                      [disabled]="creating()"
                      (click)="createManualArticle()"
                    >
                      {{ creating() ? 'Analyzing...' : 'Analyze & Open in Reader' }}
                    </button>
                  </div>
                </mat-card-content>
              </mat-card>
            }

            @if (articles().length === 0) {
              <mat-card appearance="outlined">
                <mat-card-content class="empty-msg">
                  No articles yet. Paste Japanese text above to try the Reader right away!
                </mat-card-content>
              </mat-card>
            } @else {
              <div class="article-list">
                @for (art of articles(); track art.id) {
                  <mat-card appearance="outlined" class="article-item">
                    <mat-card-content class="article-item-body">
                      <div class="article-info">
                        <a [routerLink]="['/read', art.id]" class="article-title">
                          {{ art.title }}
                        </a>
                        <div class="meta-line">
                          <span class="pill level">≈{{ art.level }}</span>
                          <span class="pill">{{ art.category }}</span>
                          <span class="pill">{{ art.source }}</span>
                          <span class="pill">{{ art.readingTimeMin }} min</span>
                          @if (art.isRead) {
                            <span class="pill read">✓ Read</span>
                          }
                        </div>
                      </div>
                      <div class="item-actions">
                        <a mat-stroked-button [routerLink]="['/read', art.id]">Read</a>
                        <button
                          mat-button
                          color="warn"
                          type="button"
                          (click)="deleteArticle(art.id)"
                        >
                          Delete
                        </button>
                      </div>
                    </mat-card-content>
                  </mat-card>
                }
              </div>
            }
          </div>
        </mat-tab>

        <mat-tab [label]="'☆ Saved Words (' + savedWordsService.words().length + ')'">
          <div class="tab-body">
            <div class="top-bar">
              <span class="muted">Words bookmarked while reading articles.</span>
              <button mat-stroked-button type="button" (click)="exportCsv()">Export CSV</button>
            </div>

            @if (savedWordsService.words().length === 0) {
              <mat-card appearance="outlined">
                <mat-card-content class="empty-msg">
                  No saved words yet. Tap any word in the Reader and click ☆ Save.
                </mat-card-content>
              </mat-card>
            } @else {
              <div class="saved-list">
                @for (w of savedWordsService.words(); track w.id) {
                  <mat-card appearance="outlined">
                    <mat-card-content class="saved-row">
                      <div class="saved-main">
                        <div class="saved-head">
                          <strong>{{ w.headword }}</strong>
                          <span class="saved-reading">{{ w.reading }}</span>
                          @if (w.jlptLevel) {
                            <span class="pill level">{{ w.jlptLevel }}</span>
                          }
                        </div>
                        <div class="saved-meaning">{{ w.meaning }}</div>
                        @if (w.contextSentence) {
                          <div class="saved-context">{{ w.contextSentence }}</div>
                        }
                      </div>
                      <button
                        mat-button
                        color="warn"
                        type="button"
                        (click)="removeSavedWord(w.id)"
                      >
                        Remove
                      </button>
                    </mat-card-content>
                  </mat-card>
                }
              </div>
            }
          </div>
        </mat-tab>
      </mat-tab-group>
    </div>
  `,
  styles: `
    .tab-body {
      padding-top: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .top-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }

    .filters {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }

    .filter-field {
      width: 130px;
    }

    .add-form {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 16px !important;
    }

    .form-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 10px;
    }

    .form-actions {
      display: flex;
      justify-content: flex-end;
    }

    .err-text {
      color: #b3261e;
      font-size: 0.88rem;
    }

    .article-list,
    .saved-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .article-item-body,
    .saved-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      padding: 14px 16px !important;
    }

    .article-title {
      font-size: 1.05rem;
      font-weight: 600;
      color: inherit;
      text-decoration: none;

      &:hover {
        color: var(--jr-accent);
        text-decoration: underline;
      }
    }

    .meta-line {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }

    .pill {
      font-size: 0.74rem;
      padding: 2px 8px;
      border-radius: 999px;
      background: #eef1f6;
      color: #3c4252;

      &.level {
        background: #e8f0fe;
        color: #174ea6;
        font-weight: 600;
      }

      &.read {
        background: #e6f4ea;
        color: #137333;
      }
    }

    .item-actions {
      display: flex;
      gap: 6px;
    }

    .saved-head {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 1.05rem;
    }

    .saved-reading {
      font-size: 0.86rem;
      color: var(--jr-muted);
    }

    .saved-meaning {
      font-size: 0.9rem;
      margin-top: 2px;
    }

    .saved-context {
      font-size: 0.84rem;
      color: var(--jr-muted);
      margin-top: 4px;
    }

    .muted,
    .empty-msg {
      color: var(--jr-muted);
      font-size: 0.9rem;
    }
  `,
})
export class ArchiveComponent implements OnInit {
  private readonly articlesService = inject(ArticlesService);
  protected readonly savedWordsService = inject(SavedWordsService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  protected readonly jlptLevels = JLPT_LEVELS;
  protected readonly categories = AVAILABLE_CATEGORIES;

  protected readonly articles = signal<ArticleSummary[]>([]);
  protected readonly filterSource = signal('');
  protected readonly filterCategory = signal('');
  protected readonly filterLevel = signal('');
  protected readonly filterRead = signal('');

  protected readonly showAddForm = signal(false);
  protected newTitle = '';
  protected newBody = '';
  protected newLevel: JlptLevel = 'N3';
  protected newCategory = 'daily-life';
  protected readonly creating = signal(false);
  protected readonly addError = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadArticles(), this.savedWordsService.load()]);
  }

  protected async loadArticles(): Promise<void> {
    const isRead =
      this.filterRead() === 'true' ? true : this.filterRead() === 'false' ? false : undefined;
    const list = await this.articlesService.list({
      source: this.filterSource() || undefined,
      category: this.filterCategory() || undefined,
      level: this.filterLevel() || undefined,
      isRead,
    });
    this.articles.set(list);
  }

  protected async onFilterSource(val: string): Promise<void> {
    this.filterSource.set(val);
    await this.loadArticles();
  }

  protected async onFilterCategory(val: string): Promise<void> {
    this.filterCategory.set(val);
    await this.loadArticles();
  }

  protected async onFilterLevel(val: string): Promise<void> {
    this.filterLevel.set(val);
    await this.loadArticles();
  }

  protected async onFilterRead(val: string): Promise<void> {
    this.filterRead.set(val);
    await this.loadArticles();
  }

  protected async createManualArticle(): Promise<void> {
    this.addError.set(null);
    if (!this.newTitle.trim() || !this.newBody.trim()) {
      this.addError.set('Please enter both a title and Japanese text.');
      return;
    }

    this.creating.set(true);
    try {
      const created = await this.articlesService.create({
        title: this.newTitle.trim(),
        body: this.newBody.trim(),
        level: this.newLevel,
        category: this.newCategory,
        source: 'manual',
      });
      this.newTitle = '';
      this.newBody = '';
      this.showAddForm.set(false);
      await this.router.navigate(['/read', created.id]);
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.error?.error) {
        this.addError.set(String(err.error.error));
      } else {
        this.addError.set('Failed to create article.');
      }
    } finally {
      this.creating.set(false);
    }
  }

  protected async deleteArticle(id: number): Promise<void> {
    await this.articlesService.remove(id);
    this.articles.update((list) => list.filter((a) => a.id !== id));
  }

  protected async removeSavedWord(id: number): Promise<void> {
    await this.savedWordsService.remove(id);
  }

  protected async exportCsv(): Promise<void> {
    const blob = await firstValueFrom(
      this.http.get('/api/saved-words/export.csv', { responseType: 'blob' }),
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'saved-words.csv';
    link.click();
    URL.revokeObjectURL(url);
  }
}
