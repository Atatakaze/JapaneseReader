import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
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
type PaperTheme = 'paper' | 'sepia' | 'night';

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
    MatProgressBarModule,
    ChatPanelComponent,
    WordPopupComponent,
  ],
  template: `
    <div class="jr-page reader-page">
      <!-- Compact Book Controls Bar -->
      <div class="reader-toolbar">
        <a mat-button routerLink="/today">← Today</a>

        <mat-button-toggle-group
          [value]="furiganaMode()"
          (change)="furiganaMode.set($event.value)"
          aria-label="Furigana mode"
        >
          <mat-button-toggle value="all">Furigana: All</mat-button-toggle>
          <mat-button-toggle value="above-level">Above Level</mat-button-toggle>
          <mat-button-toggle value="none">Off</mat-button-toggle>
        </mat-button-toggle-group>

        <mat-button-toggle-group
          [value]="paperTheme()"
          (change)="paperTheme.set($event.value)"
          aria-label="Paper theme"
        >
          <mat-button-toggle value="paper">Paper</mat-button-toggle>
          <mat-button-toggle value="sepia">Sepia</mat-button-toggle>
          <mat-button-toggle value="night">Night</mat-button-toggle>
        </mat-button-toggle-group>

        <div class="size-controls">
          <button mat-stroked-button type="button" (click)="adjustFontSize(-2)">A-</button>
          <button mat-stroked-button type="button" (click)="adjustFontSize(2)">A+</button>
          <button mat-stroked-button type="button" (click)="vertical.set(!vertical())">
            {{ vertical() ? 'Horizontal' : '縦書き Vertical' }}
          </button>
        </div>

        @if (article(); as art) {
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
        <div class="reader-layout" [class.has-drawer]="hasSideDrawer()">
          <!-- Physical Book Page -->
          <article class="book-page" [class]="'book-page theme-' + paperTheme()">
            <header class="book-header">
              <div class="book-kicker">
                <span>≈{{ art.level }}</span>
                <span>&middot;</span>
                <span>{{ art.category }}</span>
                <span>&middot;</span>
                <span>{{ art.readingTimeMin }} min read</span>
                @if (art.isAiGenerated) {
                  <span>&middot; 🤖 AI</span>
                }
                @if (art.category === 'music' || art.source === 'yorushika' || art.source === 'lrclib') {
                  <span>&middot; 🎵 Lyrics</span>
                }
              </div>

              <h1>{{ art.title }}</h1>

              <div class="book-ornament" aria-hidden="true">❦</div>
            </header>

            @if (art.grammar.length > 0) {
              <div class="grammar-strip">
                <span class="strip-label">Grammar notes:</span>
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
              class="book-body"
              [class.vertical-mode]="vertical()"
              [class.lyrics-mode]="isSong(art)"
              [style.font-size.px]="fontSize()"
              (mouseup)="captureSelection()"
              (touchend)="captureSelection()"
            >
              @for (paragraph of paragraphs(); track $index) {
                <p
                  class="jp-paragraph"
                  [class.no-indent]="isSong(art) || startsWithQuote(paragraph)"
                >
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

            <!-- Book Colophon / Footer -->
            <footer class="book-colophon">
              <div class="colophon-meta">
                <span>Source: {{ art.source }}</span>
                @if (art.url) {
                  <a [href]="art.url" target="_blank" rel="noopener noreferrer">
                    Original page ↗
                  </a>
                }
              </div>

              <button
                mat-stroked-button
                type="button"
                [color]="art.isRead ? 'primary' : undefined"
                (click)="toggleRead()"
              >
                {{ art.isRead ? '✓ Finished Reading' : 'Mark as Finished' }}
              </button>
            </footer>
          </article>

          <!-- Side / Sticky Lookup & Chat Drawer (only shown when active) -->
          @if (hasSideDrawer()) {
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
                      <button mat-button type="button" (click)="selectedGrammar.set(null)">
                        ✕
                      </button>
                    </div>

                    <div><strong>Meaning:</strong> {{ gm.meaning }}</div>
                    <div class="formation-line"><strong>Formation:</strong> {{ gm.formation }}</div>
                    <div>{{ gm.note }}</div>

                    <div class="grammar-example">
                      <div class="ex-label">In this passage</div>
                      <div>{{ gm.sentence }}</div>
                    </div>
                  </mat-card-content>
                </mat-card>
              }
            </aside>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .reader-page {
      max-width: 1180px;
    }

    .reader-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 10px;
      margin-bottom: 18px;
    }

    .size-controls {
      display: flex;
      gap: 6px;
    }

    .selection-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      max-width: 720px;
      margin: 0 auto 14px;
      padding: 8px 14px;
      border-radius: 10px;
      background: var(--jr-accent-soft);
      color: var(--jr-accent);
      font-size: 0.88rem;
    }

    .selection-preview {
      max-width: 480px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .reader-layout {
      display: flex;
      justify-content: center;
      gap: 24px;
      align-items: flex-start;

      &.has-drawer {
        display: grid;
        grid-template-columns: minmax(0, 720px) 350px;
        justify-content: center;
      }
    }

    @media (max-width: 980px) {
      .reader-layout.has-drawer {
        grid-template-columns: 1fr;
      }
    }

    /* Book Page Surface */
    .book-page {
      width: 100%;
      max-width: 720px;
      padding: 44px 52px 36px;
      border-radius: 10px;
      border: 1px solid #dfd7c8;
      box-shadow:
        0 1px 3px rgba(28, 27, 24, 0.05),
        0 14px 36px rgba(28, 27, 24, 0.07),
        inset 10px 0 18px -14px rgba(28, 27, 24, 0.14);
      transition: background-color 200ms ease, color 200ms ease, border-color 200ms ease;

      &.theme-paper {
        background: #fbf8f1;
        color: #1e1d1a;
        --book-muted: #70695f;
        --book-border: #e4ddd0;
        --book-hover: #eaeff6;
      }

      &.theme-sepia {
        background: #f2e6cf;
        color: #2c2317;
        border-color: #dccbb0;
        --book-muted: #77654d;
        --book-border: #decfae;
        --book-hover: #e5d6ba;
      }

      &.theme-night {
        background: #1b1a18;
        color: #e6dfd2;
        border-color: #34312c;
        --book-muted: #9e9689;
        --book-border: #33302b;
        --book-hover: #2c2f36;
      }
    }

    @media (max-width: 640px) {
      .book-page {
        padding: 26px 20px 24px;
      }
    }

    .book-header {
      text-align: center;
      margin-bottom: 26px;

      h1 {
        margin: 10px 0 12px;
        font-family: var(--jr-font-serif);
        font-size: 1.75rem;
        font-weight: 600;
        line-height: 1.5;
        letter-spacing: 0.02em;
      }
    }

    .book-kicker {
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 0.76rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--book-muted);
    }

    .book-ornament {
      color: var(--book-muted);
      font-size: 1rem;
      opacity: 0.65;
    }

    .grammar-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 6px;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--book-border);
    }

    .strip-label {
      font-size: 0.78rem;
      color: var(--book-muted);
      letter-spacing: 0.04em;
    }

    .grammar-chip {
      border: 1px solid var(--book-border);
      background: transparent;
      color: inherit;
      border-radius: 999px;
      padding: 2px 10px;
      font: inherit;
      font-size: 0.8rem;
      cursor: pointer;

      &.active,
      &:hover {
        background: var(--book-hover);
      }
    }

    .book-body {
      font-family: var(--jr-font-serif);
      line-height: 2.35;
      letter-spacing: 0.03em;
      text-align: justify;
    }

    .book-body.lyrics-mode {
      text-align: left;
      line-height: 2.2;
    }

    .book-body.vertical-mode {
      writing-mode: vertical-rl;
      text-align: start;
      max-height: 70vh;
      overflow-x: auto;
      padding: 8px 6px;
      width: 100%;
    }

    .jp-paragraph {
      margin: 0 0 1.05em;
      text-indent: 1em;

      &.no-indent {
        text-indent: 0;
      }
    }

    .tok-word {
      cursor: pointer;
      border-radius: 4px;
      padding: 1px 0;
      transition: background-color 120ms ease;

      &:hover {
        background: var(--book-hover);
      }

      &.tok-selected {
        background: var(--book-hover);
        box-shadow: inset 0 -2px 0 var(--jr-accent);
      }

      &.tok-grammar {
        border-bottom: 1.5px dashed var(--jr-terracotta);
      }
    }

    ruby rt {
      font-family: var(--jr-font-sans);
      font-size: 0.52em;
      color: var(--book-muted);
      user-select: none;
    }

    .book-colophon {
      margin-top: 32px;
      padding-top: 18px;
      border-top: 1px solid var(--book-border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 0.84rem;
      color: var(--book-muted);
    }

    .colophon-meta {
      display: flex;
      gap: 12px;
      align-items: center;

      a {
        color: inherit;
      }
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
  protected readonly paperTheme = signal<PaperTheme>('paper');
  protected readonly fontSize = signal(20);
  protected readonly vertical = signal(false);

  protected readonly selectedToken = signal<ArticleToken | null>(null);
  protected readonly wordLookup = signal<WordLookupResponse | null>(null);
  protected readonly lookupLoading = signal(false);
  protected readonly selectedGrammar = signal<ArticleGrammarMatch | null>(null);
  protected readonly chatOpen = signal(false);
  protected readonly selectedText = signal('');
  protected readonly attachedSentence = signal<string | null>(null);

  protected readonly hasSideDrawer = computed(
    () =>
      this.chatOpen() ||
      this.selectedToken() !== null ||
      this.selectedGrammar() !== null,
  );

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

  protected isSong(art: ArticleDetail): boolean {
    return (
      art.category === 'music' ||
      art.source === 'yorushika' ||
      art.source === 'lrclib'
    );
  }

  protected startsWithQuote(paragraph: ArticleToken[]): boolean {
    const first = paragraph[0]?.surface ?? '';
    return first.startsWith('「') || first.startsWith('『');
  }

  protected isPunctuation(tok: ArticleToken): boolean {
    return tok.pos === '記号' || !tok.surface.trim();
  }

  protected shouldShowRuby(tok: ArticleToken): boolean {
    const mode = this.furiganaMode();
    if (mode === 'none') return false;
    if (mode === 'all') return true;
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
