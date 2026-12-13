import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AuthService } from '../../core/auth.service';
import {
  AVAILABLE_CATEGORIES,
  JLPT_LEVELS,
  type CustomRssFeed,
  type JlptLevel,
  type ModelPrice,
  type PublicSettings,
} from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { UsageService } from '../../core/usage.service';

interface PriceRow {
  model: string;
  inputPer1M: number;
  outputPer1M: number;
}

interface SourceHealthEntry {
  status: 'ok' | 'warning' | 'unknown';
  lastCheckedAt: string | null;
  lastError: string | null;
  itemCount: number;
}

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatChipsModule,
    MatDividerModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  template: `
    <div class="jr-page">
      <div class="jr-page-header">
        <h1>Settings</h1>
        <p>Configure your JLPT level, categories, sources, Gemini NT$ budget, and password.</p>
      </div>

      @if (loaded()) {
        <div class="settings-grid">
          <!-- Study Preferences -->
          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title>Study Preferences</mat-card-title>
            </mat-card-header>
            <mat-card-content class="card-stack">
              <div class="row-2">
                <mat-form-field appearance="outline">
                  <mat-label>Target JLPT Level</mat-label>
                  <mat-select [(ngModel)]="level" name="level">
                    @for (lvl of jlptLevels; track lvl) {
                      <mat-option [value]="lvl">{{ lvl }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>

                <mat-form-field appearance="outline">
                  <mat-label>Explanation Language</mat-label>
                  <mat-select [(ngModel)]="explanationLanguage" name="explanationLanguage">
                    <mat-option value="en">English</mat-option>
                  </mat-select>
                </mat-form-field>
              </div>

              <div>
                <div class="field-label">Categories (at least 1)</div>
                <mat-chip-listbox multiple aria-label="Article categories">
                  @for (cat of availableCategories; track cat.id) {
                    <mat-chip-option
                      [selected]="categories().includes(cat.id)"
                      (selectionChange)="toggleCategory(cat.id, $event.selected)"
                    >
                      {{ cat.label }}
                    </mat-chip-option>
                  }
                </mat-chip-listbox>
              </div>

              <div>
                <div class="field-label">Daily Pack Counts</div>
                <div class="row-4">
                  <mat-form-field appearance="outline">
                    <mat-label>Real articles</mat-label>
                    <input matInput type="number" min="0" max="10" [(ngModel)]="realCount" />
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>AI articles</mat-label>
                    <input matInput type="number" min="0" max="10" [(ngModel)]="llmCount" />
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>Songs (lyrics)</mat-label>
                    <input matInput type="number" min="0" max="5" [(ngModel)]="songCount" />
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>Vocabulary</mat-label>
                    <input matInput type="number" min="0" max="50" [(ngModel)]="vocabCount" />
                  </mat-form-field>
                </div>
              </div>
            </mat-card-content>
          </mat-card>

          <!-- Article Sources -->
          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title>Article Sources</mat-card-title>
            </mat-card-header>
            <mat-card-content class="card-stack">
              <div class="toggle-list">
                <div class="source-row">
                  <mat-slide-toggle [(ngModel)]="yomimaru">
                    Yomimaru (Yominews — leveled feeds)
                  </mat-slide-toggle>
                  <div class="source-status">
                    @if (sourceHealth()['yomimaru']; as h) {
                      <span [class]="h.status === 'ok' ? 'health-ok' : 'health-warn'" [title]="h.lastError || ''">
                        {{ h.status === 'ok' ? '✓ ' + h.itemCount + ' items' : '⚠️ ' + (h.lastError || 'Error') }}
                      </span>
                    }
                    <button mat-button type="button" [disabled]="testingSource() === 'yomimaru'" (click)="testSource('yomimaru')">
                      {{ testingSource() === 'yomimaru' ? 'Testing...' : 'Test' }}
                    </button>
                  </div>
                </div>

                <div class="source-row">
                  <mat-slide-toggle [(ngModel)]="shinobi">
                    Shinobi Japanese (graded stories Pre-N5–N2)
                  </mat-slide-toggle>
                  <div class="source-status">
                    @if (sourceHealth()['shinobi']; as h) {
                      <span [class]="h.status === 'ok' ? 'health-ok' : 'health-warn'" [title]="h.lastError || ''">
                        {{ h.status === 'ok' ? '✓ ' + h.itemCount + ' items' : '⚠️ ' + (h.lastError || 'Error') }}
                      </span>
                    }
                    <button mat-button type="button" [disabled]="testingSource() === 'shinobi'" (click)="testSource('shinobi')">
                      {{ testingSource() === 'shinobi' ? 'Testing...' : 'Test' }}
                    </button>
                  </div>
                </div>

                <div class="source-row">
                  <mat-slide-toggle [(ngModel)]="nhkEasy">
                    NHK News Web Easy (optional)
                  </mat-slide-toggle>
                  <div class="source-status">
                    @if (sourceHealth()['nhk-easy']; as h) {
                      <span [class]="h.status === 'ok' ? 'health-ok' : 'health-warn'" [title]="h.lastError || ''">
                        {{ h.status === 'ok' ? '✓ ' + h.itemCount + ' items' : '⚠️ ' + (h.lastError || 'Error') }}
                      </span>
                    }
                    <button mat-button type="button" [disabled]="testingSource() === 'nhk-easy'" (click)="testSource('nhk-easy')">
                      {{ testingSource() === 'nhk-easy' ? 'Testing...' : 'Test' }}
                    </button>
                  </div>
                </div>
              </div>

              <mat-divider />

              <div>
                <div class="field-label">Custom RSS Feeds</div>
                @if (customRss().length === 0) {
                  <p class="muted-note">No custom RSS feeds added yet.</p>
                } @else {
                  <div class="rss-list">
                    @for (feed of customRss(); track feed.id) {
                      <div class="rss-row">
                        <mat-slide-toggle
                          [checked]="feed.enabled"
                          (change)="toggleRssEnabled(feed.id, $event.checked)"
                        >
                          <strong>{{ feed.name }}</strong> ({{ feed.category }})
                        </mat-slide-toggle>
                        <span class="rss-url">{{ feed.url }}</span>
                        <button
                          mat-button
                          color="warn"
                          type="button"
                          (click)="removeRssFeed(feed.id)"
                        >
                          Remove
                        </button>
                      </div>
                    }
                  </div>
                }

                <div class="add-rss-row">
                  <mat-form-field appearance="outline">
                    <mat-label>Feed name</mat-label>
                    <input matInput [(ngModel)]="newRssName" placeholder="Japanese Tech Blog" />
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>RSS URL</mat-label>
                    <input matInput [(ngModel)]="newRssUrl" placeholder="https://example.com/feed.xml" />
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>Category</mat-label>
                    <mat-select [(ngModel)]="newRssCategory">
                      @for (cat of availableCategories; track cat.id) {
                        <mat-option [value]="cat.id">{{ cat.label }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <button mat-stroked-button type="button" (click)="addRssFeed()">Add Feed</button>
                </div>
              </div>

              <mat-divider />

              <div>
                <div class="field-label">Favorite Artists (for Song Lyrics)</div>
                <p class="muted-note">
                  When generating a pack, a random un-studied song is picked from these artists
                  (using yorushika.com for ヨルシカ, and LRCLIB for other artists).
                </p>

                <div class="artist-chips">
                  @for (artist of favoriteArtists(); track artist) {
                    <span class="artist-chip">
                      🎵 {{ artist }}
                      <button
                        type="button"
                        class="chip-remove"
                        (click)="removeArtist(artist)"
                        aria-label="Remove artist"
                      >
                        ✕
                      </button>
                    </span>
                  }
                </div>

                <div class="add-artist-row">
                  <mat-form-field appearance="outline" subscriptSizing="dynamic">
                    <mat-label>Artist name</mat-label>
                    <input
                      matInput
                      [(ngModel)]="newArtistName"
                      placeholder="e.g. ヨルシカ, YOASOBI, 米津玄師"
                    />
                  </mat-form-field>
                  <button mat-stroked-button type="button" (click)="addArtist()">Add Artist</button>
                </div>
              </div>
            </mat-card-content>
          </mat-card>

          <!-- Gemini & Budget (NT$) -->
          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title>Gemini &amp; Budget (NT$)</mat-card-title>
              <mat-card-subtitle>
                Model prices are in USD per 1M tokens; budgets and meters display in NT$.
              </mat-card-subtitle>
            </mat-card-header>
            <mat-card-content class="card-stack">
              <div class="api-status-row">
                <span>
                  API key status:
                  @if (settingsService.settings()?.gemini?.apiKeySource === 'session') {
                    <strong>
                      Active from current session ({{
                        settingsService.settings()?.gemini?.apiKeyPreview
                      }} — not stored on server)
                    </strong>
                  } @else if (settingsService.settings()?.gemini?.hasApiKey) {
                    <strong>
                      Configured via {{ settingsService.settings()?.gemini?.apiKeySource }} ({{
                        settingsService.settings()?.gemini?.apiKeyPreview
                      }})
                    </strong>
                  } @else {
                    <strong>Not configured</strong>
                  }
                </span>
                @if (settingsService.settings()?.gemini?.apiKeySource === 'settings') {
                  <button mat-button color="warn" type="button" (click)="clearStoredApiKey()">
                    Clear saved key
                  </button>
                }
              </div>

              <div class="row-2">
                <mat-form-field appearance="outline">
                  <mat-label>New Gemini API Key (optional)</mat-label>
                  <input
                    matInput
                    type="password"
                    [(ngModel)]="apiKeyInput"
                    placeholder="Leave blank to keep current key"
                    autocomplete="off"
                  />
                  <mat-hint>Stored server-side only; never returned to the browser.</mat-hint>
                </mat-form-field>

                <mat-form-field appearance="outline">
                  <mat-label>Active Model</mat-label>
                  <input matInput [(ngModel)]="geminiModel" />
                </mat-form-field>
              </div>

              <div class="row-3">
                <mat-form-field appearance="outline">
                  <mat-label>USD → NT$ Rate</mat-label>
                  <input matInput type="number" step="0.1" min="0.1" [(ngModel)]="usdToTwd" />
                  <mat-hint>Manual rate (default 32)</mat-hint>
                </mat-form-field>

                <mat-form-field appearance="outline">
                  <mat-label>Starting Credit (NT$)</mat-label>
                  <input matInput type="number" min="0" [(ngModel)]="startingCreditTwd" />
                </mat-form-field>

                <mat-form-field appearance="outline">
                  <mat-label>Monthly Budget Cap (NT$)</mat-label>
                  <input matInput type="number" min="0" [(ngModel)]="monthlyBudgetTwd" />
                </mat-form-field>
              </div>

              <div>
                <div class="field-label">USD Price Table (per 1M tokens)</div>
                <div class="price-list">
                  @for (row of priceRows(); track $index) {
                    <div class="price-row">
                      <mat-form-field appearance="outline">
                        <mat-label>Model ID</mat-label>
                        <input matInput [(ngModel)]="row.model" />
                      </mat-form-field>
                      <mat-form-field appearance="outline">
                        <mat-label>Input USD / 1M</mat-label>
                        <input matInput type="number" step="0.01" min="0" [(ngModel)]="row.inputPer1M" />
                      </mat-form-field>
                      <mat-form-field appearance="outline">
                        <mat-label>Output USD / 1M</mat-label>
                        <input matInput type="number" step="0.01" min="0" [(ngModel)]="row.outputPer1M" />
                      </mat-form-field>
                      <button
                        mat-button
                        color="warn"
                        type="button"
                        (click)="removePriceRow($index)"
                        [disabled]="priceRows().length <= 1"
                      >
                        Remove
                      </button>
                    </div>
                  }
                </div>
                <button mat-stroked-button type="button" (click)="addPriceRow()">Add Model Price</button>
              </div>

              <p class="muted-note">
                Tip: Use prepay credits, keep auto-reload off, and set a project monthly spend cap at
                <a
                  href="https://aistudio.google.com/spend"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Google AI Studio Spend </a
                >.
              </p>
            </mat-card-content>
          </mat-card>

          <!-- Save bar -->
          <div class="save-bar">
            @if (saveMessage()) {
              <span class="status-ok">{{ saveMessage() }}</span>
            }
            @if (saveError()) {
              <span class="status-err">{{ saveError() }}</span>
            }
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="saving()"
              (click)="saveSettings()"
            >
              {{ saving() ? 'Saving...' : 'Save Settings' }}
            </button>
          </div>

          <!-- Security -->
          <mat-card appearance="outlined">
            <mat-card-header>
              <mat-card-title>Security — Rotate Gemini API Key</mat-card-title>
              <mat-card-subtitle>
                Update your login credential hash if you regenerate your key in Google AI Studio.
              </mat-card-subtitle>
            </mat-card-header>
            <mat-card-content class="card-stack">
              <div class="row-3">
                <mat-form-field appearance="outline">
                  <mat-label>Current Gemini API Key</mat-label>
                  <input matInput type="password" [(ngModel)]="currentPassword" />
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>New Gemini API Key</mat-label>
                  <input matInput type="password" [(ngModel)]="newPassword" />
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Confirm New Key</mat-label>
                  <input matInput type="password" [(ngModel)]="confirmNewPassword" />
                </mat-form-field>
              </div>

              <div class="save-bar">
                @if (pwMessage()) {
                  <span class="status-ok">{{ pwMessage() }}</span>
                }
                @if (pwError()) {
                  <span class="status-err">{{ pwError() }}</span>
                }
                <button
                  mat-stroked-button
                  color="primary"
                  type="button"
                  [disabled]="changingPw()"
                  (click)="changePassword()"
                >
                  {{ changingPw() ? 'Updating...' : 'Rotate API Key' }}
                </button>
              </div>
            </mat-card-content>
          </mat-card>
        </div>
      }
    </div>
  `,
  styles: `
    .settings-grid {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .card-stack {
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding-top: 16px !important;
    }

    .field-label {
      font-size: 0.88rem;
      font-weight: 600;
      margin-bottom: 8px;
    }

    .row-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }

    .row-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
    }

    .row-4 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 12px;
    }

    .toggle-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .source-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }

    .source-status {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.82rem;
    }

    .health-ok {
      color: #137333;
      font-weight: 500;
    }

    .health-warn {
      color: #b06000;
      font-weight: 500;
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .rss-list,
    .price-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 12px;
    }

    .rss-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      padding: 8px 12px;
      background: #f9fafc;
      border: 1px solid var(--jr-border);
      border-radius: 8px;
    }

    .rss-url {
      font-size: 0.85rem;
      color: var(--jr-muted);
      word-break: break-all;
      flex: 1 1 200px;
    }

    .add-rss-row,
    .price-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 10px;
      align-items: center;
    }

    .artist-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 10px 0;
    }

    .artist-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 999px;
      background: #eef4fe;
      color: #174ea6;
      font-size: 0.88rem;
      font-weight: 500;
    }

    .chip-remove {
      border: none;
      background: transparent;
      color: #174ea6;
      cursor: pointer;
      font-size: 0.85rem;
      padding: 0 2px;
    }

    .add-artist-row {
      display: flex;
      gap: 10px;
      align-items: center;
      flex-wrap: wrap;
    }

    .api-status-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 12px;
      background: #f3f6fc;
      border-radius: 8px;
      font-size: 0.9rem;
    }

    .muted-note {
      margin: 0;
      font-size: 0.86rem;
      color: var(--jr-muted);
    }

    .save-bar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 14px;
      flex-wrap: wrap;
    }

    .status-ok {
      color: #137333;
      font-size: 0.9rem;
      font-weight: 500;
    }

    .status-err {
      color: #b3261e;
      font-size: 0.9rem;
      font-weight: 500;
    }
  `,
})
export class SettingsComponent implements OnInit {
  protected readonly settingsService = inject(SettingsService);
  private readonly usageService = inject(UsageService);
  private readonly authService = inject(AuthService);
  private readonly http = inject(HttpClient);

  protected readonly jlptLevels = JLPT_LEVELS;
  protected readonly availableCategories = AVAILABLE_CATEGORIES;
  protected readonly loaded = signal(false);
  protected readonly sourceHealth = signal<Record<string, SourceHealthEntry>>({});
  protected readonly testingSource = signal<string | null>(null);

  protected level: JlptLevel = 'N3';
  protected explanationLanguage: 'en' = 'en';
  protected readonly categories = signal<string[]>([]);
  protected realCount = 2;
  protected llmCount = 2;
  protected songCount = 1;
  protected vocabCount = 10;

  protected yomimaru = true;
  protected shinobi = true;
  protected nhkEasy = false;
  protected readonly customRss = signal<CustomRssFeed[]>([]);
  protected readonly favoriteArtists = signal<string[]>(['ヨルシカ']);
  protected newArtistName = '';
  protected newRssName = '';
  protected newRssUrl = '';
  protected newRssCategory = 'tech';

  protected apiKeyInput = '';
  protected geminiModel = 'gemini-3.8-flash';
  protected usdToTwd = 32;
  protected startingCreditTwd = 320;
  protected monthlyBudgetTwd = 100;
  protected readonly priceRows = signal<PriceRow[]>([]);

  protected readonly saving = signal(false);
  protected readonly saveMessage = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);

  protected currentPassword = '';
  protected newPassword = '';
  protected confirmNewPassword = '';
  protected readonly changingPw = signal(false);
  protected readonly pwMessage = signal<string | null>(null);
  protected readonly pwError = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    const [current, healthRes] = await Promise.all([
      this.settingsService.settings() ? Promise.resolve(this.settingsService.settings()!) : this.settingsService.load(),
      firstValueFrom(this.http.get<{ health: Record<string, SourceHealthEntry> }>('/api/sources/status')).catch(() => ({ health: {} })),
    ]);
    this.hydrateForm(current);
    this.sourceHealth.set(healthRes.health);
    this.loaded.set(true);
  }

  protected async testSource(source: 'yomimaru' | 'shinobi' | 'nhk-easy'): Promise<void> {
    this.testingSource.set(source);
    try {
      const res = await firstValueFrom(
        this.http.post<{ sourceId: string; health: SourceHealthEntry }>('/api/sources/test', { source }),
      );
      this.sourceHealth.update((map) => ({ ...map, [res.sourceId]: res.health }));
    } finally {
      this.testingSource.set(null);
    }
  }

  private hydrateForm(s: PublicSettings): void {
    this.level = s.level;
    this.explanationLanguage = s.explanationLanguage;
    this.categories.set([...s.categories]);
    this.realCount = s.dailyPack.realCount;
    this.llmCount = s.dailyPack.llmCount;
    this.songCount = s.dailyPack.songCount;
    this.vocabCount = s.dailyPack.vocabCount;

    this.yomimaru = s.sources.yomimaru;
    this.shinobi = s.sources.shinobi;
    this.nhkEasy = s.sources.nhkEasy;
    this.customRss.set(s.sources.customRss.map((f) => ({ ...f })));
    this.favoriteArtists.set([...s.sources.favoriteArtists]);

    this.geminiModel = s.gemini.model;
    this.usdToTwd = s.gemini.usdToTwd;
    this.startingCreditTwd = s.gemini.startingCreditTwd;
    this.monthlyBudgetTwd = s.gemini.monthlyBudgetTwd;
    this.priceRows.set(
      Object.entries(s.gemini.priceTableUsd).map(([model, p]) => ({
        model,
        inputPer1M: p.inputPer1M,
        outputPer1M: p.outputPer1M,
      })),
    );
  }

  protected toggleCategory(id: string, selected: boolean): void {
    const next = new Set(this.categories());
    if (selected) {
      next.add(id);
    } else if (next.size > 1) {
      next.delete(id);
    }
    this.categories.set([...next]);
  }

  protected toggleRssEnabled(id: string, enabled: boolean): void {
    this.customRss.update((list) => list.map((f) => (f.id === id ? { ...f, enabled } : f)));
  }

  protected removeRssFeed(id: string): void {
    this.customRss.update((list) => list.filter((f) => f.id !== id));
  }

  protected addArtist(): void {
    const name = this.newArtistName.trim();
    if (!name) return;
    if (!this.favoriteArtists().includes(name)) {
      this.favoriteArtists.update((list) => [...list, name]);
    }
    this.newArtistName = '';
  }

  protected removeArtist(artist: string): void {
    this.favoriteArtists.update((list) => list.filter((a) => a !== artist));
  }

  protected addRssFeed(): void {
    const name = this.newRssName.trim();
    const url = this.newRssUrl.trim();
    if (!name || !url) {
      this.saveError.set('Please enter both a feed name and URL.');
      return;
    }
    this.saveError.set(null);
    this.customRss.update((list) => [
      ...list,
      {
        id: crypto.randomUUID(),
        name,
        url,
        category: this.newRssCategory,
        enabled: true,
      },
    ]);
    this.newRssName = '';
    this.newRssUrl = '';
  }

  protected addPriceRow(): void {
    this.priceRows.update((rows) => [...rows, { model: '', inputPer1M: 0, outputPer1M: 0 }]);
  }

  protected removePriceRow(index: number): void {
    this.priceRows.update((rows) => rows.filter((_, i) => i !== index));
  }

  protected async clearStoredApiKey(): Promise<void> {
    this.saving.set(true);
    this.saveError.set(null);
    this.saveMessage.set(null);
    try {
      const updated = await this.settingsService.update({ gemini: { apiKey: '' } });
      this.hydrateForm(updated);
      this.saveMessage.set('Saved API key cleared.');
    } catch (err) {
      this.saveError.set(this.extractError(err, 'Failed to clear API key.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected async saveSettings(): Promise<void> {
    this.saveMessage.set(null);
    this.saveError.set(null);

    const priceTableUsd: Record<string, ModelPrice> = {};
    for (const row of this.priceRows()) {
      const name = row.model.trim();
      if (!name) {
        this.saveError.set('Every price table row must have a model ID.');
        return;
      }
      priceTableUsd[name] = {
        inputPer1M: Number(row.inputPer1M),
        outputPer1M: Number(row.outputPer1M),
      };
    }

    this.saving.set(true);
    try {
      const geminiPatch: {
        model: string;
        priceTableUsd: Record<string, ModelPrice>;
        usdToTwd: number;
        startingCreditTwd: number;
        monthlyBudgetTwd: number;
        apiKey?: string;
      } = {
        model: this.geminiModel.trim(),
        priceTableUsd,
        usdToTwd: Number(this.usdToTwd),
        startingCreditTwd: Number(this.startingCreditTwd),
        monthlyBudgetTwd: Number(this.monthlyBudgetTwd),
      };

      if (this.apiKeyInput.trim()) {
        geminiPatch.apiKey = this.apiKeyInput.trim();
      }

      const updated = await this.settingsService.update({
        level: this.level,
        categories: this.categories(),
        explanationLanguage: this.explanationLanguage,
        dailyPack: {
          realCount: Number(this.realCount),
          llmCount: Number(this.llmCount),
          songCount: Number(this.songCount),
          vocabCount: Number(this.vocabCount),
        },
        sources: {
          yomimaru: this.yomimaru,
          shinobi: this.shinobi,
          nhkEasy: this.nhkEasy,
          customRss: this.customRss(),
          favoriteArtists: this.favoriteArtists(),
        },
        gemini: geminiPatch,
      });

      this.apiKeyInput = '';
      this.hydrateForm(updated);
      await this.usageService.load();
      this.saveMessage.set('Settings saved.');
    } catch (err) {
      this.saveError.set(this.extractError(err, 'Failed to save settings.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected async changePassword(): Promise<void> {
    this.pwMessage.set(null);
    this.pwError.set(null);

    if (this.newPassword.length < 8) {
      this.pwError.set('New password must be at least 8 characters.');
      return;
    }
    if (this.newPassword !== this.confirmNewPassword) {
      this.pwError.set('New passwords do not match.');
      return;
    }

    this.changingPw.set(true);
    try {
      await this.authService.rotateKey(this.currentPassword, this.newPassword);
      this.currentPassword = '';
      this.newPassword = '';
      this.confirmNewPassword = '';
      await this.settingsService.load();
      this.pwMessage.set('Gemini API key rotated. Update it in iPhone Keychain on next login.');
    } catch (err) {
      this.pwError.set(this.extractError(err, 'Failed to rotate Gemini API key.'));
    } finally {
      this.changingPw.set(false);
    }
  }

  private extractError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse && err.error?.error) {
      return String(err.error.error);
    }
    return fallback;
  }
}
