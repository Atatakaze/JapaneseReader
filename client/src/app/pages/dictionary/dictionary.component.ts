import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { ChatService } from '../../core/chat.service';
import { DictService } from '../../core/dict.service';
import { UsageService } from '../../core/usage.service';
import {
  JLPT_LEVELS,
  type DictTab,
  type GrammarDetail,
  type GrammarPoint,
  type KanjiDetail,
  type KanjiItem,
  type WordDetail,
  type WordSearchItem,
} from '../../core/models';

const TABS: DictTab[] = ['words', 'kanji', 'grammar'];

@Component({
  selector: 'app-dictionary',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatChipsModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatTabsModule,
  ],
  template: `
    <div class="jr-page">
      <div class="jr-page-header">
        <h1>Dictionary</h1>
        <p>
          Search offline JMdict words, KANJIDIC characters, and JLPT N5–N1 grammar by kanji, kana,
          rōmaji, or English.
        </p>
      </div>

      <!-- First-run / import status banner -->
      @if (dictService.status(); as st) {
        @if (!st.ready || st.importJob.state === 'running' || st.importJob.state === 'error') {
          <mat-card appearance="outlined" class="setup-banner">
            <mat-card-content class="setup-body">
              @if (st.importJob.state === 'running') {
                <div class="setup-title">Building offline dictionary ({{ st.importJob.mode }})...</div>
                <p class="setup-desc">{{ st.importJob.phase }} ({{ st.importJob.progress }}%)</p>
                <mat-progress-bar mode="determinate" [value]="st.importJob.progress" />
              } @else {
                <div class="setup-title">Offline JMdict &amp; KANJIDIC not installed yet</div>
                <p class="setup-desc">
                  Grammar search ({{ st.grammarCount }} points) works right now. Download the
                  offline dictionary once for instant word and kanji lookup (no internet needed
                  afterward).
                </p>
                @if (st.importJob.state === 'error' && st.importJob.error) {
                  <div class="error-text">Last import failed: {{ st.importJob.error }}</div>
                }
                @if (importError()) {
                  <div class="error-text">{{ importError() }}</div>
                }
                <div class="setup-actions">
                  <button
                    mat-flat-button
                    color="primary"
                    type="button"
                    (click)="triggerImport('common')"
                  >
                    Download Common Words (~22k, fast)
                  </button>
                  <button mat-stroked-button type="button" (click)="triggerImport('full')">
                    Download Full JMdict (~210k)
                  </button>
                </div>
              }
            </mat-card-content>
          </mat-card>
        } @else {
          <div class="dict-meta-line">
            Offline dictionary ready: {{ st.wordCount.toLocaleString() }} words &middot;
            {{ st.kanjiCount.toLocaleString() }} kanji &middot; {{ st.grammarCount }} grammar points
          </div>
        }
      }

      <!-- Search input -->
      <mat-form-field appearance="outline" class="search-field" subscriptSizing="dynamic">
        <mat-label>Search kanji, kana, rōmaji, or English...</mat-label>
        <input
          matInput
          [ngModel]="query()"
          (ngModelChange)="onQueryChange($event)"
          placeholder="e.g. 食べる, taberu, eat, わけではない"
        />
      </mat-form-field>

      <!-- Tabs -->
      <mat-tab-group [selectedIndex]="tabIndex()" (selectedIndexChange)="onTabChange($event)">
        <mat-tab label="Words" />
        <mat-tab label="Kanji" />
        <mat-tab label="Grammar" />
      </mat-tab-group>

      @if (activeTab() === 'grammar') {
        <div class="level-filter">
          <mat-chip-listbox [value]="grammarLevel()" (change)="onGrammarLevelChange($event.value)">
            <mat-chip-option value="">All Levels</mat-chip-option>
            @for (lvl of jlptLevels; track lvl) {
              <mat-chip-option [value]="lvl">{{ lvl }}</mat-chip-option>
            }
          </mat-chip-listbox>
        </div>
      }

      <!-- Results + Detail split -->
      <div class="split-layout">
        <div class="results-pane">
          @if (searching()) {
            <mat-progress-bar mode="indeterminate" />
          }

          @if (activeTab() === 'words') {
            @if (!query().trim()) {
              <p class="empty-hint">Type a Japanese word, reading, rōmaji, or English gloss.</p>
            } @else if (wordResults().length === 0 && !searching()) {
              <p class="empty-hint">No matching words found.</p>
            } @else {
              @for (item of wordResults(); track item.id) {
                <button
                  type="button"
                  class="result-row"
                  [class.selected]="selectedWord()?.id === item.id"
                  (click)="selectWord(item.id)"
                >
                  <div class="result-head">
                    <span class="jp-head">{{ item.primaryKanji || item.primaryKana }}</span>
                    @if (item.primaryKanji) {
                      <span class="jp-reading">{{ item.primaryKana }}</span>
                    }
                    @if (item.common) {
                      <span class="badge common">common</span>
                    }
                  </div>
                  <div class="result-gloss">{{ item.glossPreview }}</div>
                </button>
              }
            }
          }

          @if (activeTab() === 'kanji') {
            @if (!query().trim()) {
              <p class="empty-hint">Type a kanji character, English meaning, or reading.</p>
            } @else if (kanjiResults().length === 0 && !searching()) {
              <p class="empty-hint">No matching kanji found.</p>
            } @else {
              @for (item of kanjiResults(); track item.literal) {
                <button
                  type="button"
                  class="result-row kanji-row"
                  [class.selected]="selectedKanji()?.literal === item.literal"
                  (click)="selectKanji(item.literal)"
                >
                  <span class="kanji-glyph">{{ item.literal }}</span>
                  <div class="kanji-summary">
                    <div class="result-gloss">{{ item.meanings.join(', ') }}</div>
                    <div class="kanji-readings">
                      {{ item.onReadings.slice(0, 3).join('・') }}
                      @if (item.kunReadings.length) {
                        / {{ item.kunReadings.slice(0, 3).join('・') }}
                      }
                    </div>
                  </div>
                </button>
              }
            }
          }

          @if (activeTab() === 'grammar') {
            @if (grammarResults().length === 0 && !searching()) {
              <p class="empty-hint">No matching grammar points found.</p>
            } @else {
              @for (item of grammarResults(); track item.id) {
                <button
                  type="button"
                  class="result-row"
                  [class.selected]="selectedGrammar()?.id === item.id"
                  (click)="selectGrammar(item.id)"
                >
                  <div class="result-head">
                    <span class="jp-head">{{ item.pattern }}</span>
                    <span class="badge level">{{ item.level }}</span>
                  </div>
                  <div class="result-gloss">{{ item.meaning }}</div>
                </button>
              }
            }
          }
        </div>

        <div class="detail-pane">
          @if (activeTab() === 'words' && selectedWord(); as w) {
            <mat-card appearance="outlined">
              <mat-card-content class="detail-body">
                <div class="detail-header">
                  <div>
                    <div class="detail-jp">{{ w.primaryKanji || w.primaryKana }}</div>
                    @if (w.primaryKanji) {
                      <div class="detail-reading">{{ w.primaryKana }}</div>
                    }
                  </div>
                  <div class="detail-badges">
                    @if (w.common) {
                      <span class="badge common">common</span>
                    }
                    @if (w.jlpt) {
                      <span class="badge level">{{ w.jlpt }}</span>
                    }
                  </div>
                </div>

                <ol class="sense-list">
                  @for (sense of w.senses; track $index) {
                    <li>
                      @if (sense.pos.length) {
                        <span class="pos-tag">{{ sense.pos.join(', ') }}</span>
                      }
                      <div>{{ sense.glosses.join('; ') }}</div>
                    </li>
                  }
                </ol>

                <div class="external-links">
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    [disabled]="explaining()"
                    (click)="askGemini('word', w.primaryKanji || w.primaryKana)"
                  >
                    {{ explaining() ? 'Asking Gemini...' : '💬 Ask Gemini' }}
                  </button>
                  <a mat-stroked-button [href]="w.jishoUrl" target="_blank" rel="noopener noreferrer">
                    Open in Jisho
                  </a>
                  <a
                    mat-stroked-button
                    [href]="w.weblioUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open in Weblio
                  </a>
                </div>

                @if (aiExplanation()) {
                  <div class="ai-box">{{ aiExplanation() }}</div>
                }
              </mat-card-content>
            </mat-card>
          } @else if (activeTab() === 'kanji' && selectedKanji(); as k) {
            <mat-card appearance="outlined">
              <mat-card-content class="detail-body">
                <div class="kanji-detail-top">
                  <div class="kanji-big">{{ k.literal }}</div>
                  <div class="kanji-meta">
                    <div class="kanji-meanings">{{ k.meanings.join(', ') }}</div>
                    <div class="meta-pills">
                      @if (k.strokeCount) {
                        <span>{{ k.strokeCount }} strokes</span>
                      }
                      @if (k.grade) {
                        <span>Grade {{ k.grade }}</span>
                      }
                      @if (k.jlpt) {
                        <span>Old JLPT {{ k.jlpt }}</span>
                      }
                      @if (k.frequency) {
                        <span>Freq #{{ k.frequency }}</span>
                      }
                    </div>
                  </div>
                </div>

                @if (k.onReadings.length) {
                  <div>
                    <div class="section-label">Onyomi</div>
                    <div class="reading-chips">{{ k.onReadings.join(' ・ ') }}</div>
                  </div>
                }

                @if (k.kunReadings.length) {
                  <div>
                    <div class="section-label">Kunyomi</div>
                    <div class="reading-chips">{{ k.kunReadings.join(' ・ ') }}</div>
                  </div>
                }

                <div class="external-links">
                  <a mat-stroked-button [href]="k.jishoUrl" target="_blank" rel="noopener noreferrer">
                    Open Kanji in Jisho
                  </a>
                </div>
              </mat-card-content>
            </mat-card>
          } @else if (activeTab() === 'grammar' && selectedGrammar(); as g) {
            <mat-card appearance="outlined">
              <mat-card-content class="detail-body">
                <div class="detail-header">
                  <div>
                    <div class="detail-jp">{{ g.pattern }}</div>
                    <div class="detail-reading">{{ g.reading }}</div>
                  </div>
                  <span class="badge level">{{ g.level }}</span>
                </div>

                <div>
                  <div class="section-label">Meaning</div>
                  <div>{{ g.meaning }}</div>
                </div>

                <div>
                  <div class="section-label">Formation</div>
                  <div class="formation-box">{{ g.formation }}</div>
                </div>

                <div>
                  <div class="section-label">Usage Note</div>
                  <div>{{ g.note }}</div>
                </div>

                <div class="example-box">
                  <div class="section-label">Example</div>
                  <div class="example-jp">{{ g.exampleJp }}</div>
                  <div class="example-en">{{ g.exampleEn }}</div>
                </div>

                <div>
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    [disabled]="explaining()"
                    (click)="askGemini('grammar', g.pattern, g.id)"
                  >
                    {{ explaining() ? 'Asking Gemini...' : '💬 Ask Gemini for Nuance' }}
                  </button>
                </div>

                @if (aiExplanation() || g.detailedExplanation) {
                  <div class="ai-box">{{ aiExplanation() || g.detailedExplanation }}</div>
                }
              </mat-card-content>
            </mat-card>
          } @else {
            <mat-card appearance="outlined">
              <mat-card-content class="empty-detail">
                Select an entry from the list to inspect full details.
              </mat-card-content>
            </mat-card>
          }
        </div>
      </div>
    </div>
  `,
  styles: `
    .setup-banner {
      margin-bottom: 16px;
      background: #f3f7ff;
      border-color: #c5d9f8 !important;
    }

    .setup-body {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 16px !important;
    }

    .setup-title {
      font-weight: 600;
      font-size: 1rem;
    }

    .setup-desc {
      margin: 0;
      color: var(--jr-muted);
      font-size: 0.9rem;
    }

    .setup-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }

    .error-text {
      color: #b3261e;
      font-size: 0.88rem;
    }

    .dict-meta-line {
      font-size: 0.84rem;
      color: var(--jr-muted);
      margin-bottom: 12px;
    }

    .search-field {
      width: 100%;
      margin-bottom: 12px;
    }

    .level-filter {
      margin: 12px 0 4px;
    }

    .split-layout {
      display: grid;
      grid-template-columns: minmax(260px, 1fr) minmax(300px, 1.3fr);
      gap: 16px;
      margin-top: 14px;
      align-items: start;
    }

    @media (max-width: 780px) {
      .split-layout {
        grid-template-columns: 1fr;
      }
    }

    .results-pane {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 68vh;
      overflow-y: auto;
    }

    .result-row {
      text-align: left;
      width: 100%;
      background: var(--jr-surface);
      border: 1px solid var(--jr-border);
      border-radius: 8px;
      padding: 10px 12px;
      cursor: pointer;
      font: inherit;

      &:hover {
        border-color: #9bb8e8;
      }

      &.selected {
        border-color: var(--jr-accent);
        background: #eef4fe;
      }
    }

    .result-head {
      display: flex;
      align-items: baseline;
      gap: 8px;
      flex-wrap: wrap;
    }

    .jp-head {
      font-size: 1.05rem;
      font-weight: 600;
    }

    .jp-reading {
      font-size: 0.85rem;
      color: var(--jr-muted);
    }

    .result-gloss {
      font-size: 0.86rem;
      color: #3c4252;
      margin-top: 2px;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .kanji-row {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .kanji-glyph {
      font-size: 2rem;
      font-weight: 500;
      min-width: 40px;
      text-align: center;
    }

    .kanji-readings {
      font-size: 0.8rem;
      color: var(--jr-muted);
      margin-top: 2px;
    }

    .badge {
      font-size: 0.72rem;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      text-transform: uppercase;

      &.common {
        background: #e6f4ea;
        color: #137333;
      }

      &.level {
        background: #e8f0fe;
        color: #174ea6;
      }
    }

    .detail-body {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 18px !important;
    }

    .detail-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }

    .detail-jp {
      font-size: 1.7rem;
      font-weight: 600;
    }

    .detail-reading {
      font-size: 0.98rem;
      color: var(--jr-muted);
    }

    .detail-badges {
      display: flex;
      gap: 6px;
    }

    .sense-list {
      margin: 0;
      padding-left: 20px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .pos-tag {
      display: inline-block;
      font-size: 0.75rem;
      color: var(--jr-muted);
      margin-bottom: 2px;
    }

    .kanji-detail-top {
      display: flex;
      align-items: center;
      gap: 18px;
    }

    .kanji-big {
      font-size: 4rem;
      line-height: 1;
      padding: 8px 14px;
      background: #f6f8fc;
      border: 1px solid var(--jr-border);
      border-radius: 10px;
    }

    .kanji-meanings {
      font-size: 1.05rem;
      font-weight: 600;
      margin-bottom: 6px;
    }

    .meta-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 0.8rem;
      color: var(--jr-muted);
    }

    .section-label {
      font-size: 0.78rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--jr-muted);
      margin-bottom: 4px;
    }

    .formation-box {
      padding: 8px 10px;
      background: #f6f8fc;
      border-radius: 6px;
      font-size: 0.92rem;
    }

    .example-box {
      padding: 12px;
      background: #f9fafc;
      border-left: 3px solid var(--jr-accent);
      border-radius: 6px;
    }

    .example-jp {
      font-size: 1.02rem;
      margin-bottom: 4px;
    }

    .example-en {
      font-size: 0.9rem;
      color: var(--jr-muted);
    }

    .external-links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 4px;
    }

    .ai-box {
      padding: 12px;
      border-radius: 8px;
      background: #f3f7ff;
      border: 1px solid #c5d9f8;
      white-space: pre-wrap;
      font-size: 0.88rem;
      line-height: 1.5;
    }

    .empty-hint,
    .empty-detail {
      color: var(--jr-muted);
      font-size: 0.9rem;
      padding: 16px 8px;
      margin: 0;
    }
  `,
})
export class DictionaryComponent implements OnInit, OnDestroy {
  protected readonly dictService = inject(DictService);
  private readonly chatService = inject(ChatService);
  private readonly usageService = inject(UsageService);
  protected readonly jlptLevels = JLPT_LEVELS;

  protected readonly explaining = signal(false);
  protected readonly aiExplanation = signal<string | null>(null);

  protected readonly query = signal('');
  protected readonly tabIndex = signal(0);
  protected readonly activeTab = signal<DictTab>('words');
  protected readonly grammarLevel = signal('');
  protected readonly searching = signal(false);
  protected readonly importError = signal<string | null>(null);

  protected readonly wordResults = signal<WordSearchItem[]>([]);
  protected readonly kanjiResults = signal<KanjiItem[]>([]);
  protected readonly grammarResults = signal<GrammarPoint[]>([]);

  protected readonly selectedWord = signal<WordDetail | null>(null);
  protected readonly selectedKanji = signal<KanjiDetail | null>(null);
  protected readonly selectedGrammar = signal<GrammarDetail | null>(null);

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  async ngOnInit(): Promise<void> {
    const status = await this.dictService.loadStatus();
    if (status.importJob.state === 'running') {
      this.startPolling();
    }
    // Preload grammar list so switching to Grammar tab feels instant
    const grammar = await this.dictService.searchGrammar('');
    this.grammarResults.set(grammar);
    if (grammar.length > 0) {
      this.selectedGrammar.set({ ...grammar[0], examples: [] });
    }
  }

  ngOnDestroy(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
  }

  protected async triggerImport(mode: 'common' | 'full'): Promise<void> {
    this.importError.set(null);
    try {
      await this.dictService.startImport(mode);
      this.startPolling();
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.error?.error) {
        this.importError.set(String(err.error.error));
      } else {
        this.importError.set('Failed to start dictionary import.');
      }
    }
  }

  private startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(async () => {
      try {
        const st = await this.dictService.loadStatus();
        if (st.importJob.state !== 'running') {
          if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
          }
          if (this.query().trim()) {
            await this.runSearch();
          }
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1500);
  }

  protected onQueryChange(value: string): void {
    this.query.set(value);
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.runSearch();
    }, 250);
  }

  protected onTabChange(index: number): void {
    this.tabIndex.set(index);
    this.activeTab.set(TABS[index] ?? 'words');
    void this.runSearch();
  }

  protected onGrammarLevelChange(level: string | undefined): void {
    this.grammarLevel.set(level ?? '');
    void this.runSearch();
  }

  protected async runSearch(): Promise<void> {
    const tab = this.activeTab();
    const q = this.query().trim();

    if ((tab === 'words' || tab === 'kanji') && !q) {
      if (tab === 'words') this.wordResults.set([]);
      if (tab === 'kanji') this.kanjiResults.set([]);
      return;
    }

    this.searching.set(true);
    try {
      if (tab === 'words') {
        const results = await this.dictService.searchWords(q);
        this.wordResults.set(results);
        if (results.length > 0) {
          await this.selectWord(results[0].id);
        } else {
          this.selectedWord.set(null);
        }
      } else if (tab === 'kanji') {
        const results = await this.dictService.searchKanji(q);
        this.kanjiResults.set(results);
        if (results.length > 0) {
          await this.selectKanji(results[0].literal);
        } else {
          this.selectedKanji.set(null);
        }
      } else {
        const results = await this.dictService.searchGrammar(q, this.grammarLevel() || undefined);
        this.grammarResults.set(results);
        if (results.length > 0) {
          await this.selectGrammar(results[0].id);
        } else {
          this.selectedGrammar.set(null);
        }
      }
    } finally {
      this.searching.set(false);
    }
  }

  protected async selectWord(id: string): Promise<void> {
    this.aiExplanation.set(null);
    const detail = await this.dictService.getWord(id);
    this.selectedWord.set(detail);
  }

  protected async selectKanji(literal: string): Promise<void> {
    this.aiExplanation.set(null);
    const detail = await this.dictService.getKanji(literal);
    this.selectedKanji.set(detail);
  }

  protected async selectGrammar(id: string): Promise<void> {
    this.aiExplanation.set(null);
    const detail = await this.dictService.getGrammar(id);
    this.selectedGrammar.set(detail);
  }

  protected async askGemini(
    kind: 'word' | 'kanji' | 'grammar',
    term: string,
    id?: string,
  ): Promise<void> {
    this.explaining.set(true);
    try {
      const res = await this.chatService.explainDictItem({ kind, term, id });
      this.aiExplanation.set(res.explanation);
      if (!res.cached) {
        await this.usageService.load();
      }
    } catch (err) {
      this.aiExplanation.set(err instanceof Error ? err.message : 'Failed to explain.');
    } finally {
      this.explaining.set(false);
    }
  }
}
