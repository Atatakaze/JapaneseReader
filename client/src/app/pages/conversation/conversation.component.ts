import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ChatService } from '../../core/chat.service';
import type { PracticeChatTurn } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { UsageService } from '../../core/usage.service';

export interface PracticeUiMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  coaching?: string | null;
}

@Component({
  selector: 'app-conversation',
  standalone: true,
  imports: [FormsModule, MatButtonModule],
  template: `
    <div class="conv-shell">
      <header class="conv-header">
        <div class="conv-title-group">
          <h1>会話 · Conversation</h1>
          <span class="level-pill">{{ activeLevel() }}</span>
        </div>
        <button
          mat-stroked-button
          type="button"
          class="clear-btn"
          [disabled]="sending() || (messages().length === 0 && !error())"
          (click)="clearChat()"
        >
          Clear
        </button>
      </header>

      <div #scrollPane class="conv-messages">
        @if (messages().length === 0 && !pendingUserMessage()) {
          <div class="empty-state">
            <p class="empty-jp">こんにちは！何でも日本語で話してみてください。</p>
            <p class="empty-en">
              Type in Japanese (or English if stuck). Gemini replies naturally at your
              {{ activeLevel() }} level and adds a short English note whenever your phrasing can be
              improved. Nothing is saved.
            </p>
          </div>
        }

        @for (msg of messages(); track msg.id) {
          <div class="msg-row" [class.user-row]="msg.role === 'user'">
            <div class="msg-stack" [class.user-stack]="msg.role === 'user'">
              <div
                class="bubble"
                [class.user-bubble]="msg.role === 'user'"
                [class.assistant-bubble]="msg.role === 'assistant'"
              >
                {{ msg.content }}
              </div>
              @if (msg.role === 'assistant' && msg.coaching) {
                <div class="coaching-note">
                  <span class="coaching-label">Note</span>
                  <span class="coaching-text">{{ msg.coaching }}</span>
                </div>
              }
            </div>
          </div>
        }

        @if (pendingUserMessage(); as pending) {
          <div class="msg-row user-row">
            <div class="msg-stack user-stack">
              <div class="bubble user-bubble">{{ pending }}</div>
            </div>
          </div>
        }

        @if (sending()) {
          <div class="msg-row">
            <div class="bubble assistant-bubble typing-bubble">
              <span>{{ slowHint() ? 'Waking up API server…' : '考え中…' }}</span>
            </div>
          </div>
        }
      </div>

      @if (error(); as err) {
        <div class="conv-error" role="alert">{{ err }}</div>
      }

      <form class="conv-composer" (ngSubmit)="send()">
        <textarea
          class="composer-input"
          name="message"
          rows="1"
          maxlength="2000"
          placeholder="日本語でメッセージを入力…"
          [ngModel]="draft()"
          (ngModelChange)="draft.set($event)"
          (keydown)="onKeydown($event)"
          [disabled]="sending()"
          aria-label="Japanese message"
        ></textarea>
        <button
          mat-flat-button
          color="primary"
          type="submit"
          class="send-btn"
          [disabled]="sending() || !draft().trim()"
        >
          Send
        </button>
      </form>
    </div>
  `,
  styles: `
    .conv-shell {
      max-width: 780px;
      margin: 0 auto;
      height: calc(100vh - 64px);
      height: calc(100dvh - 64px);
      display: flex;
      flex-direction: column;
      padding: 16px 20px 0;
    }

    .conv-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--jr-border);
      flex-shrink: 0;
    }

    .conv-title-group {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;

      h1 {
        margin: 0;
        font-family: var(--jr-font-serif);
        font-size: 1.35rem;
        font-weight: 600;
        color: var(--jr-ink);
      }
    }

    .level-pill {
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 600;
      letter-spacing: 0.04em;
      background: var(--jr-accent-soft);
      color: var(--jr-accent);
      border: 1px solid #d2dced;
    }

    .conv-messages {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 18px 2px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .empty-state {
      margin: auto;
      max-width: 460px;
      text-align: center;
      padding: 24px 16px;
    }

    .empty-jp {
      margin: 0 0 10px;
      font-family: var(--jr-font-serif);
      font-size: 1.15rem;
      color: var(--jr-ink);
    }

    .empty-en {
      margin: 0;
      font-size: 0.88rem;
      line-height: 1.6;
      color: var(--jr-muted);
    }

    .msg-row {
      display: flex;
      justify-content: flex-start;

      &.user-row {
        justify-content: flex-end;
      }
    }

    .msg-stack {
      max-width: 84%;
      display: flex;
      flex-direction: column;
      gap: 6px;

      &.user-stack {
        align-items: flex-end;
      }
    }

    .bubble {
      padding: 12px 15px;
      border-radius: 14px;
      line-height: 1.7;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .user-bubble {
      background: var(--jr-accent);
      color: #fffdf9;
      border-bottom-right-radius: 4px;
      font-size: 0.96rem;
    }

    .assistant-bubble {
      background: var(--jr-surface);
      color: var(--jr-ink);
      border: 1px solid var(--jr-border);
      border-bottom-left-radius: 4px;
      font-family: var(--jr-font-serif);
      font-size: 1.04rem;
    }

    .typing-bubble {
      color: var(--jr-muted);
      font-family: var(--jr-font-sans);
      font-size: 0.86rem;
    }

    .coaching-note {
      display: flex;
      align-items: baseline;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 10px;
      background: var(--jr-surface-alt);
      border-left: 3px solid var(--jr-sage);
      font-size: 0.84rem;
      line-height: 1.5;
      color: var(--jr-ink);
    }

    .coaching-label {
      flex-shrink: 0;
      font-size: 0.7rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--jr-sage);
    }

    .conv-error {
      margin: 0 0 8px;
      padding: 9px 12px;
      border-radius: 10px;
      background: #fbeae7;
      color: var(--jr-terracotta);
      font-size: 0.85rem;
      flex-shrink: 0;
    }

    .conv-composer {
      display: flex;
      align-items: flex-end;
      gap: 10px;
      padding: 12px 0 max(14px, env(safe-area-inset-bottom));
      border-top: 1px solid var(--jr-border);
      background: var(--jr-bg);
      flex-shrink: 0;
    }

    .composer-input {
      flex: 1 1 auto;
      min-height: 44px;
      max-height: 140px;
      padding: 10px 13px;
      border: 1px solid var(--jr-border);
      border-radius: 12px;
      background: var(--jr-surface);
      color: var(--jr-ink);
      font-family: var(--jr-font-sans);
      font-size: 1rem;
      line-height: 1.45;
      resize: none;

      &:focus {
        outline: 2px solid var(--jr-accent);
        outline-offset: -1px;
      }
    }

    .send-btn {
      height: 44px;
      border-radius: 12px;
      flex-shrink: 0;
    }

    @media (max-width: 600px) {
      .conv-shell {
        padding: 12px 12px 0;
      }

      .msg-stack {
        max-width: 92%;
      }
    }
  `,
})
export class ConversationComponent implements OnDestroy {
  private readonly chatService = inject(ChatService);
  private readonly settingsService = inject(SettingsService);
  private readonly usageService = inject(UsageService);

  private readonly scrollPane = viewChild<ElementRef<HTMLElement>>('scrollPane');
  private nextId = 1;
  private slowTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly messages = signal<PracticeUiMessage[]>([]);
  protected readonly draft = signal('');
  protected readonly sending = signal(false);
  protected readonly pendingUserMessage = signal<string | null>(null);
  protected readonly slowHint = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly activeLevel = computed(
    () => this.settingsService.settings()?.level ?? 'N3',
  );

  ngOnDestroy(): void {
    this.clearSlowTimer();
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Ignore Enter while confirming Japanese IME kanji conversion
    if (event.isComposing || event.keyCode === 229) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void this.send();
    }
  }

  protected clearChat(): void {
    if (this.sending()) {
      return;
    }
    this.messages.set([]);
    this.error.set(null);
    this.draft.set('');
  }

  protected async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.sending()) {
      return;
    }

    const history: PracticeChatTurn[] = this.messages().map((m) => ({
      role: m.role,
      content: m.content,
    }));

    this.error.set(null);
    this.draft.set('');
    this.pendingUserMessage.set(text);
    this.sending.set(true);
    this.slowHint.set(false);
    this.clearSlowTimer();
    this.slowTimer = setTimeout(() => this.slowHint.set(true), 6000);
    this.scrollToBottom();

    try {
      const res = await this.chatService.sendPracticeChat(text, history);
      this.messages.update((list) => [
        ...list,
        { id: this.nextId++, role: 'user', content: text },
        {
          id: this.nextId++,
          role: 'assistant',
          content: res.reply,
          coaching: res.coaching,
        },
      ]);
      this.pendingUserMessage.set(null);
      void this.usageService.load();
    } catch (err) {
      this.pendingUserMessage.set(null);
      this.draft.set(text);
      this.error.set(this.extractError(err));
    } finally {
      this.clearSlowTimer();
      this.slowHint.set(false);
      this.sending.set(false);
      this.scrollToBottom();
    }
  }

  private extractError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const bodyError = (err.error as { error?: string } | null)?.error;
      if (typeof bodyError === 'string' && bodyError.trim()) {
        return bodyError;
      }
      if (err.status === 0) {
        return 'Unable to reach the API server. If Render Free was asleep, wait a moment and tap Send again.';
      }
      return err.message || `Request failed (HTTP ${err.status})`;
    }
    return err instanceof Error ? err.message : 'Failed to send message';
  }

  private clearSlowTimer(): void {
    if (this.slowTimer !== null) {
      clearTimeout(this.slowTimer);
      this.slowTimer = null;
    }
  }

  private scrollToBottom(): void {
    queueMicrotask(() => {
      const el = this.scrollPane()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }
}
