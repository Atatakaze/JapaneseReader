import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import type { ArticleToken, WordLookupResponse } from '../../core/models';

@Component({
  selector: 'app-word-popup',
  standalone: true,
  imports: [MatButtonModule, MatCardModule, MatProgressBarModule],
  template: `
    <mat-card class="word-popup-card" appearance="outlined">
      @if (loading()) {
        <mat-progress-bar mode="indeterminate" />
      }
      <mat-card-content class="popup-body">
        <div class="popup-top">
          <div>
            <div class="headword-line">
              <span class="headword">{{ headword() }}</span>
              @if (reading()) {
                <span class="reading">{{ reading() }}</span>
              }
            </div>
            @if (token().surface !== token().dictForm) {
              <div class="surface-note">
                In text: <strong>{{ token().surface }}</strong> ({{ token().pos }})
              </div>
            }
          </div>

          <div class="top-actions">
            <button
              mat-stroked-button
              type="button"
              class="save-btn"
              [class.saved]="isSaved()"
              (click)="toggleSave.emit()"
            >
              {{ isSaved() ? '★ Saved' : '☆ Save' }}
            </button>
            <button mat-button type="button" (click)="closePopup.emit()" aria-label="Close">
              ✕
            </button>
          </div>
        </div>

        @if (lookup()?.entry; as entry) {
          <div class="badges">
            @if (entry.common) {
              <span class="badge common">common</span>
            }
            @if (entry.jlpt) {
              <span class="badge level">{{ entry.jlpt }}</span>
            }
          </div>

          <ol class="senses">
            @for (sense of entry.senses.slice(0, 4); track $index) {
              <li>
                @if (sense.pos.length) {
                  <span class="pos">{{ sense.pos.join(', ') }}</span>
                }
                <span>{{ sense.glosses.join('; ') }}</span>
              </li>
            }
          </ol>
        } @else if (!loading()) {
          <p class="no-entry">
            No offline dictionary entry found. Import JMdict in the Dictionary tab or check Jisho /
            Weblio below.
          </p>
        }

        <div class="ext-links">
          <a
            mat-stroked-button
            [href]="lookup()?.jishoUrl || defaultJishoUrl()"
            target="_blank"
            rel="noopener noreferrer"
          >
            Jisho
          </a>
          <a
            mat-stroked-button
            [href]="lookup()?.weblioUrl || defaultWeblioUrl()"
            target="_blank"
            rel="noopener noreferrer"
          >
            Weblio
          </a>
        </div>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    .word-popup-card {
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
      background: var(--jr-surface);
    }

    .popup-body {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 14px 16px !important;
    }

    .popup-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
    }

    .headword-line {
      display: flex;
      align-items: baseline;
      gap: 8px;
      flex-wrap: wrap;
    }

    .headword {
      font-size: 1.35rem;
      font-weight: 700;
    }

    .reading {
      font-size: 0.92rem;
      color: var(--jr-muted);
    }

    .surface-note {
      font-size: 0.8rem;
      color: var(--jr-muted);
      margin-top: 2px;
    }

    .top-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .save-btn.saved {
      background: #fef7e0;
      border-color: #f9ab00;
      color: #b06000;
    }

    .badges {
      display: flex;
      gap: 6px;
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

    .senses {
      margin: 0;
      padding-left: 20px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 0.92rem;
    }

    .pos {
      display: block;
      font-size: 0.74rem;
      color: var(--jr-muted);
    }

    .no-entry {
      margin: 0;
      font-size: 0.86rem;
      color: var(--jr-muted);
    }

    .ext-links {
      display: flex;
      gap: 8px;
      margin-top: 2px;
    }
  `,
})
export class WordPopupComponent {
  readonly token = input.required<ArticleToken>();
  readonly lookup = input<WordLookupResponse | null>(null);
  readonly loading = input(false);
  readonly isSaved = input(false);

  readonly toggleSave = output<void>();
  readonly closePopup = output<void>();

  protected headword(): string {
    const entry = this.lookup()?.entry;
    return entry?.primaryKanji || entry?.primaryKana || this.token().dictForm || this.token().surface;
  }

  protected reading(): string {
    const entry = this.lookup()?.entry;
    return entry?.primaryKana || this.token().reading || '';
  }

  protected defaultJishoUrl(): string {
    return `https://jisho.org/search/${encodeURIComponent(this.token().dictForm)}`;
  }

  protected defaultWeblioUrl(): string {
    return `https://www.weblio.jp/content/${encodeURIComponent(this.token().dictForm)}`;
  }
}
