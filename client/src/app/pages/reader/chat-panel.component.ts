import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ChatService } from '../../core/chat.service';
import type { ChatMessage } from '../../core/models';
import { UsageService } from '../../core/usage.service';

@Component({
  selector: 'app-chat-panel',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule],
  template: `
    <mat-card appearance="outlined" class="chat-card">
      <div class="chat-header">
        <strong>💬 Gemini Tutor</strong>
        <div class="chat-header-actions">
          @if (messages().length > 0) {
            <button mat-button type="button" (click)="clear()">Clear</button>
          }
          <button mat-button type="button" (click)="closePanel.emit()" aria-label="Close chat">
            ✕
          </button>
        </div>
      </div>

      <div class="quick-actions">
        <button mat-stroked-button type="button" [disabled]="sending()" (click)="sendQuick('Explain this sentence in simple English.')">
          Explain sentence
        </button>
        <button mat-stroked-button type="button" [disabled]="sending()" (click)="sendQuick('Break down the key grammar points used in this article.')">
          Grammar breakdown
        </button>
        <button mat-stroked-button type="button" [disabled]="sending()" (click)="sendQuick('Give me 3 more natural Japanese example sentences using the main grammar from this article.')">
          More examples
        </button>
        <button mat-stroked-button type="button" [disabled]="sending()" (click)="prefillCheckJapanese()">
          Check my Japanese
        </button>
      </div>

      <div class="messages-box">
        @if (messages().length === 0 && !streamingText()) {
          <p class="chat-empty">
            Ask anything about this article's vocabulary, particles, or grammar.
          </p>
        }

        @for (msg of messages(); track msg.id) {
          <div class="msg-bubble" [class.user]="msg.role === 'user'" [class.assistant]="msg.role === 'assistant'">
            @if (msg.attachedSentence) {
              <div class="attached-quote">「{{ msg.attachedSentence }}」</div>
            }
            <div class="msg-text">{{ msg.content }}</div>
          </div>
        }

        @if (streamingText()) {
          <div class="msg-bubble assistant">
            <div class="msg-text">{{ streamingText() }}</div>
          </div>
        }
      </div>

      @if (attachedSentence()) {
        <div class="attached-bar">
          <span class="attached-label">Attached: 「{{ attachedSentence() }}」</span>
          <button mat-button type="button" (click)="clearAttached.emit()">✕</button>
        </div>
      }

      @if (error()) {
        <div class="chat-error">{{ error() }}</div>
      }

      <form (ngSubmit)="send()" class="chat-input-row">
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="chat-field">
          <input
            matInput
            name="prompt"
            [(ngModel)]="draft"
            placeholder="Ask Gemini about this article..."
            [disabled]="sending()"
          />
        </mat-form-field>
        <button mat-flat-button color="primary" type="submit" [disabled]="sending() || !draft.trim()">
          {{ sending() ? '...' : 'Send' }}
        </button>
      </form>
    </mat-card>
  `,
  styles: `
    .chat-card {
      display: flex;
      flex-direction: column;
      max-height: 75vh;
      background: var(--jr-surface);
    }

    .chat-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 14px;
      border-bottom: 1px solid var(--jr-border);
    }

    .chat-header-actions {
      display: flex;
      gap: 4px;
    }

    .quick-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 8px 12px;
      border-bottom: 1px solid var(--jr-border);

      button {
        font-size: 0.76rem;
        line-height: 1.2;
        min-height: 28px;
        padding: 0 10px;
      }
    }

    .messages-box {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-height: 180px;
    }

    .chat-empty {
      color: var(--jr-muted);
      font-size: 0.86rem;
      margin: 0;
    }

    .msg-bubble {
      padding: 9px 12px;
      border-radius: 10px;
      font-size: 0.88rem;
      line-height: 1.5;
      white-space: pre-wrap;

      &.user {
        background: #e8f0fe;
        align-self: flex-end;
        max-width: 90%;
      }

      &.assistant {
        background: #f6f8fc;
        border: 1px solid var(--jr-border);
        align-self: flex-start;
        max-width: 96%;
      }
    }

    .attached-quote {
      font-size: 0.8rem;
      color: #174ea6;
      border-left: 2px solid #1967d2;
      padding-left: 6px;
      margin-bottom: 4px;
    }

    .attached-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 4px 12px;
      background: #eef4fe;
      border-top: 1px solid var(--jr-border);
      font-size: 0.8rem;
      color: #174ea6;
    }

    .attached-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .chat-error {
      padding: 6px 12px;
      background: #fdecea;
      color: #b3261e;
      font-size: 0.82rem;
    }

    .chat-input-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-top: 1px solid var(--jr-border);
    }

    .chat-field {
      flex: 1 1 auto;
    }
  `,
})
export class ChatPanelComponent {
  private readonly chatService = inject(ChatService);
  private readonly usageService = inject(UsageService);

  readonly articleId = input.required<number>();
  readonly attachedSentence = input<string | null>(null);

  readonly closePanel = output<void>();
  readonly clearAttached = output<void>();

  protected readonly messages = signal<ChatMessage[]>([]);
  protected readonly streamingText = signal('');
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected draft = '';

  constructor() {
    effect(() => {
      const id = this.articleId();
      if (id > 0) {
        void this.loadHistory(id);
      }
    });
  }

  private async loadHistory(articleId: number): Promise<void> {
    try {
      const history = await this.chatService.getHistory(articleId);
      this.messages.set(history);
    } catch {
      // ignore
    }
  }

  protected prefillCheckJapanese(): void {
    this.draft = 'Please check my Japanese sentence and suggest a more natural version: ';
  }

  protected async sendQuick(prompt: string): Promise<void> {
    this.draft = prompt;
    await this.send();
  }

  protected async send(): Promise<void> {
    const text = this.draft.trim();
    if (!text || this.sending()) return;

    this.error.set(null);
    this.sending.set(true);
    this.streamingText.set('');
    const sentence = this.attachedSentence();
    this.draft = '';

    try {
      const result = await this.chatService.sendStreaming(
        this.articleId(),
        text,
        sentence,
        (chunk) => this.streamingText.update((s) => s + chunk),
      );
      this.streamingText.set('');
      this.messages.update((list) => [...list, result.userMessage, result.assistantMessage]);
      this.clearAttached.emit();
      await this.usageService.load();
    } catch (err) {
      this.streamingText.set('');
      this.error.set(err instanceof Error ? err.message : 'Failed to get reply.');
    } finally {
      this.sending.set(false);
    }
  }

  protected async clear(): Promise<void> {
    await this.chatService.clearHistory(this.articleId());
    this.messages.set([]);
  }
}
