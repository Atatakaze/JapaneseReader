import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ArticlesService } from '../../core/articles.service';
import { DictService } from '../../core/dict.service';
import type {
  ArticleDetail,
  ArticleGrammarMatch,
  ArticleToken,
  WordLookupResponse,
} from '../../core/models';
import { SavedWordsService } from '../../core/saved-words.service';
import { SettingsService } from '../../core/settings.service';
import { ChatPanelComponent } from './chat-panel.component';
import { WordPopupComponent } from './word-popup.component';

type FuriganaMode = 'all' | 'above-level' | 'none';

const LEVEL_RANK: Record<string, number> = {
  N5: 1,
  N4: 2,
  N3: 3,
  N2: 4,
  N1: 5,
};

@Component({
  selector: 'app-reader',
  standalone: true,
  imports: [
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatChipsModule,
    MatProgressBarModule,
    ChatPanelComponent,
    WordPopupComponent,
  ],
  template: `
    <div class="jr-page reader-page">
      <div class="reader-toolbar">
        <a mat-button routerLink="/archive">← Archive</a>

        <mat-button-toggle-group
          [value]="furiganaMode()"
          (change)="furiganaMode.set($event.value)"
          aria-label="Furigana mode"
        >
          <mat-button-toggle value="all">Furigana: All</mat-button-toggle>
          <mat-button-toggle value="above-level">Above Level</mat-button-toggle>
          <mat-button-toggle value="none">Off</mat-button-toggle>
        </mat-button-toggle-group>

        <div class="size-controls">
          <button mat-stroked-button type="button" (click)="adjustFontSize(-2)">A-</button>
          <button mat-stroked-button type="button" (click)="adjustFontSize(2)">A+</button>
          <button mat-stroked-button type="button" (click)="vertical.set(!vertical())">
            {{ vertical() ? 'Horizontal' : 'Vertical' }}
          </button>
        </div>

        @if (article(); as art) {
          <button
            mat-stroked-button
            type="button"
            [color]="art.isRead ? 'primary' : undefined"
            (click)="toggleRead()"
          >
            {{ art.isRead ? '✓ Read' : 'Mark as Read' }}
          </button>

          <button
            mat-flat-button
            color="primary"
            type="button"
            (click)="chatOpen.set(!chatOpen())"
          >
            💬 {{ chatOpen() ? 'Hide Tutor' : 'Tutor Chat' }}
          </button>
        }
      </div>

      @if (selectedText()) {
        <div class="selection-bar">
          <span class="selection-preview">Selected: 「{{ selectedText() }}」</span>
          <button mat-flat-button color="primary" type="button" (click)="explainSelectedSentence()">
            💬 Explain this sentence
          </button>
        </div>
      }

      @if (loading()) {
        <mat-progress-bar mode="indeterminate" />
      } @else if (error()) {
        <mat-card appearance="outlined">
          <mat-card-content>{{ error() }}</mat-card-content>
        </mat-card>
      } @else if (article(); as art) {
        <div class="reader-layout">
          <mat-card appearance="outlined" class="article-card">
            <mat-card-content class="article-content">
              <header class="article-header">
                <h1>{{ art.title }}</h1>
                <div class="meta-row">
                  <span class="pill level">≈{{ art.level }}</span>
                  <span class="pill">{{ art.category }}</span>
                  <span class="pill">{{ art.source }}</span>
                  <span class="pill">{{ art.readingTimeMin }} min read</span>
                  @if (art.isAiGenerated) {
                    <span class="pill ai">🤖 AI</span>
                  }
                  @if (art.url) {
                    <a
                      class="orig-link"
                      [href]="art.url"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Original source ↗
                    </a>
                  }
                </div>
              </header>

              @if (art.grammar.length > 0) {
                <div class="grammar-strip">
                  <span class="strip-label">Grammar in article:</span>
                  @for (gm of art.grammar; track gm.id) {
                    <button
                      type="button"
                      class="grammar-chip"
                      [class.active]="selectedGrammar()?.id === gm.id"
                      (click)="selectGrammar(gm)"
                    >
                      {{ gm.pattern }} <small>({{ gm.level }})</small>
                    </button>
                  }
                </div>
              }

              <div
                class="article-body"
                [class.vertical-mode]="vertical()"
                [style.font-size.px]="fontSize()"
                (mouseup)="captureSelection()"
                (touchend)="captureSelection()"
              >
                @for (paragraph of paragraphs(); track $index) {
                  <p class="jp-paragraph">
                    @for (tok of paragraph; track tok.id) {
                      @if (isPunctuation(tok)) {
                        <span class="tok-punct">{{ tok.surface }}</span>
                      } @else {
                        <span
                          class="tok-word"
                          [class.tok-selected]="selectedToken()?.id === tok.id"
                          [class.tok-grammar]="grammarForToken(tok) !== null"
                          (click)="onTokenClick(tok)"
                        >
                          @for (seg of tok.segments; track $index) {
                            @if (seg.ruby && shouldShowRuby(tok)) {
                              <ruby>{{ seg.text }}<rt>{{ seg.ruby }}</rt></ruby>
                            } @else {
                              <span>{{ seg.text }}</span>
                            }
                          }
                        </span>
                      }
                    }
                  </p>
                }
              </div>
            </mat-card-content>
          </mat-card>

          <!-- Side / sticky lookup & chat panel -->
          <aside class="lookup-column">
            @if (chatOpen()) {
              <app-chat-panel
                [articleId]="art.id"
                [attachedSentence]="attachedSentence()"
                (closePanel)="chatOpen.set(false)"
                (clearAttached)="attachedSentence.set(null)"
              />
            }

            @if (selectedToken(); as tok) {
              <app-word-popup
                [token]="tok"
                [lookup]="wordLookup()"
                [loading]="lookupLoading()"
                [isSaved]="isCurrentWordSaved()"
                (toggleSave)="toggleSaveCurrentWord()"
                (closePopup)="selectedToken.set(null)"
              />
            }

            @if (selectedGrammar(); as gm) {
              <mat-card appearance="outlined" class="grammar-card">
                <mat-card-content class="grammar-body">
                  <div class="grammar-top">
                    <div>
                      <div class="grammar-pattern">{{ gm.pattern }}</div>
                      <div class="grammar-reading">{{ gm.reading }} &middot; {{ gm.level }}</div>
                    </div>
                    <button mat-button type="button" (click)="selectedGrammar.set(null)">✕</button>
                  </div>

                  <div><strong>Meaning:</strong> {{ gm.meaning }}</div>
                  <div class="formation-line"><strong>Formation:</strong> {{ gm.formation }}</div>
                  <div>{{ gm.note }}</div>

                  <div class="grammar-example">
                    <div class="ex-label">In this article</div>
                    <div>{{ gm.sentence }}</div>
                  </div>
                </mat-card-content>
              </mat-card>
            }

            @if (!selectedToken() && !selectedGrammar() && !chatOpen()) {
              <mat-card appearance="outlined">
                <mat-card-content class="hint-box">
                  Tap any word in the article for an instant offline dictionary lookup, click an
                  underlined grammar pattern, or select any sentence to ask the Gemini Tutor.
                </mat-card-content>
              </mat-card>
            }
          </aside>
        </div>
      }
    </div>
  `,
  styles: `
    .reader-page {
      max-width: 1200px;
    }

    .reader-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-bottom: 16px;
    }

    .selection-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 14px;
      margin-bottom: 14px;
      border-radius: 8px;
      background: #e8f0fe;
      color: #174ea6;
      font-size: 0.88rem;
    }

    .selection-preview {
      max-width: 680px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .size-controls {
      display: flex;
      gap: 6px;
    }

    .reader-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 340px;
      gap: 18px;
      align-items: start;
    }

    @media (max-width: 920px) {
      .reader-layout {
        grid-template-columns: 1fr;
      }
    }

    .article-content {
      padding: 30px 32px !important;
    }

    .article-header {
      margin-bottom: 20px;
      border-bottom: 1px solid var(--jr-border);
      padding-bottom: 16px;

      h1 {
        margin: 0 0 12px;
        font-family: var(--jr-font-serif);
        font-size: 1.7rem;
        font-weight: 600;
        line-height: 1.45;
      }
    }

    .meta-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .pill {
      font-size: 0.78rem;
      padding: 2px 9px;
      border-radius: 999px;
      background: #eef1f6;
      color: #3c4252;

      &.level {
        background: #e8f0fe;
        color: #174ea6;
        font-weight: 600;
      }

      &.ai {
        background: #f3e8fd;
        color: #7627bb;
      }
    }

    .orig-link {
      font-size: 0.82rem;
      color: var(--jr-accent);
      text-decoration: none;

      &:hover {
        text-decoration: underline;
      }
    }

    .grammar-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-bottom: 18px;
    }

    .strip-label {
      font-size: 0.82rem;
      color: var(--jr-muted);
      font-weight: 600;
    }

    .grammar-chip {
      border: 1px solid #c5d9f8;
      background: #f3f7ff;
      color: #174ea6;
      border-radius: 999px;
      padding: 3px 10px;
      font: inherit;
      font-size: 0.82rem;
      cursor: pointer;

      &.active,
      &:hover {
        background: #dce7fa;
      }
    }

    .article-body {
      line-height: 2.35;
      letter-spacing: 0.02em;
    }

    .article-body.vertical-mode {
      writing-mode: vertical-rl;
      max-height: 70vh;
      overflow-x: auto;
      padding: 8px 4px;
    }

    .jp-paragraph {
      margin: 0 0 1em;
    }

    .tok-word {
      cursor: pointer;
      border-radius: 4px;
      padding: 1px 1px;
      transition: background-color 120ms ease;

      &:hover {
        background: var(--jr-accent-soft);
      }

      &.tok-selected {
        background: #dbe5f2;
      }

      &.tok-grammar {
        border-bottom: 1.5px dashed var(--jr-terracotta);
      }
    }

    ruby rt {
      font-size: 0.55em;
      color: #5f6678;
      user-select: none;
    }

    .lookup-column {
      position: sticky;
      top: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .grammar-body {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 14px 16px !important;
      font-size: 0.9rem;
    }

    .grammar-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }

    .grammar-pattern {
      font-size: 1.15rem;
      font-weight: 700;
    }

    .grammar-reading {
      font-size: 0.82rem;
      color: var(--jr-muted);
    }

    .formation-line {
      background: #f6f8fc;
      padding: 6px 8px;
      border-radius: 6px;
    }

    .grammar-example {
      background: #f9fafc;
      border-left: 3px solid var(--jr-accent);
      padding: 8px 10px;
      border-radius: 4px;
    }

    .ex-label {
      font-size: 0.74rem;
      text-transform: uppercase;
      color: var(--jr-muted);
      font-weight: 600;
      margin-bottom: 3px;
    }

    .hint-box {
      color: var(--jr-muted);
      font-size: 0.88rem;
      padding: 16px !important;
    }
  `,
})
export class ReaderComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly articlesService = inject(ArticlesService);
  private readonly dictService = inject(DictService);
  private readonly savedWordsService = inject(SavedWordsService);
  private readonly settingsService = inject(SettingsService);

  protected readonly article = signal<ArticleDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly furiganaMode = signal<FuriganaMode>('all');
  protected readonly fontSize = signal(20);
  protected readonly vertical = signal(false);

  protected readonly selectedToken = signal<ArticleToken | null>(null);
  protected readonly wordLookup = signal<WordLookupResponse | null>(null);
  protected readonly lookupLoading = signal(false);
  protected readonly selectedGrammar = signal<ArticleGrammarMatch | null>(null);
  protected readonly chatOpen = signal(false);
  protected readonly selectedText = signal('');
  protected readonly attachedSentence = signal<string | null>(null);

  protected readonly paragraphs = computed(() => {
    const art = this.article();
    if (!art) return [];

    const groups: ArticleToken[][] = [];
    let current: ArticleToken[] = [];
    for (const tok of art.tokens) {
      if (tok.surface.includes('\n')) {
        if (current.length > 0) {
          groups.push(current);
          current = [];
        }
      } else {
        current.push(tok);
      }
    }
    if (current.length > 0) {
      groups.push(current);
    }
    return groups;
  });

  protected readonly isCurrentWordSaved = computed(() => {
    const tok = this.selectedToken();
    if (!tok) return false;
    const { headword, reading } = this.currentWordKey(tok);
    return this.savedWordsService.findSaved(headword, reading) !== undefined;
  });

  async ngOnInit(): Promise<void> {
    const idParam = this.route.snapshot.paramMap.get('id');
    const id = Number.parseInt(idParam || '', 10);
    if (!Number.isInteger(id) || id <= 0) {
      this.error.set('Invalid article ID.');
      this.loading.set(false);
      return;
    }

    try {
      const [art] = await Promise.all([
        this.articlesService.getById(id),
        this.savedWordsService.load(),
      ]);
      this.article.set(art);
    } catch {
      this.error.set('Article not found.');
    } finally {
      this.loading.set(false);
    }
  }

  protected adjustFontSize(delta: number): void {
    this.fontSize.update((v) => Math.min(28, Math.max(16, v + delta)));
  }

  protected captureSelection(): void {
    const sel = globalThis.getSelection?.()?.toString().trim() ?? '';
    this.selectedText.set(sel.length >= 2 ? sel.slice(0, 300) : '');
  }

  protected explainSelectedSentence(): void {
    const text = this.selectedText();
    if (!text) return;
    this.attachedSentence.set(text);
    this.selectedText.set('');
    this.chatOpen.set(true);
  }

  protected isPunctuation(tok: ArticleToken): boolean {
    return tok.pos === '記号' || !tok.surface.trim();
  }

  protected shouldShowRuby(tok: ArticleToken): boolean {
    const mode = this.furiganaMode();
    if (mode === 'none') return false;
    if (mode === 'all') return true;
    // "above-level": show furigana when token has no known easier level or its level > user level
    const userLevel = this.settingsService.settings()?.level ?? 'N3';
    const userRank = LEVEL_RANK[userLevel] ?? 3;
    if (!tok.jlptLevel) return true;
    return (LEVEL_RANK[tok.jlptLevel] ?? 5) >= userRank;
  }

  protected grammarForToken(tok: ArticleToken): ArticleGrammarMatch | null {
    const art = this.article();
    if (!art) return null;
    for (const gm of art.grammar) {
      if (tok.startOffset >= gm.startOffset && tok.endOffset <= gm.endOffset) {
        return gm;
      }
    }
    return null;
  }

  protected selectGrammar(gm: ArticleGrammarMatch): void {
    this.selectedGrammar.set(gm);
  }

  protected async onTokenClick(tok: ArticleToken): Promise<void> {
    this.selectedToken.set(tok);
    this.wordLookup.set(null);

    const gm = this.grammarForToken(tok);
    if (gm) {
      this.selectedGrammar.set(gm);
    }

    this.lookupLoading.set(true);
    try {
      const res = await this.dictService.lookupWord(tok.dictForm || tok.surface, tok.reading);
      if (this.selectedToken()?.id === tok.id) {
        this.wordLookup.set(res);
      }
    } finally {
      this.lookupLoading.set(false);
    }
  }

  protected async toggleRead(): Promise<void> {
    const art = this.article();
    if (!art) return;
    const next = !art.isRead;
    await this.articlesService.setRead(art.id, next);
    this.article.set({ ...art, isRead: next });
  }

  protected async toggleSaveCurrentWord(): Promise<void> {
    const tok = this.selectedToken();
    const art = this.article();
    if (!tok || !art) return;

    const { headword, reading } = this.currentWordKey(tok);
    const existing = this.savedWordsService.findSaved(headword, reading);

    if (existing) {
      await this.savedWordsService.remove(existing.id);
      return;
    }

    const entry = this.wordLookup()?.entry;
    const meaning =
      entry?.senses
        .slice(0, 2)
        .map((s) => s.glosses.join(', '))
        .join(' / ') || '(saved from article)';

    await this.savedWordsService.save({
      dictEntryId: entry?.id ?? tok.dictEntryId,
      headword,
      reading,
      meaning,
      jlptLevel: entry?.jlpt ?? tok.jlptLevel,
      articleId: art.id,
      contextSentence: this.extractContextSentence(art.body, tok.startOffset, tok.endOffset),
    });
  }

  private currentWordKey(tok: ArticleToken): { headword: string; reading: string } {
    const entry = this.wordLookup()?.entry;
    const headword = entry?.primaryKanji || entry?.primaryKana || tok.dictForm || tok.surface;
    const reading = entry?.primaryKana || tok.reading || tok.surface;
    return { headword, reading };
  }

  private extractContextSentence(body: string, start: number, end: number): string {
    const delims = /[。\n！？!?]/;
    let s = start;
    while (s > 0 && !delims.test(body[s - 1])) s -= 1;
    let e = end;
    while (e < body.length && !delims.test(body[e])) e += 1;
    if (e < body.length && body[e] !== '\n') e += 1;
    return body.slice(s, e).trim();
  }
}
