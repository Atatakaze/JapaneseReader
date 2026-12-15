import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiConfigService } from './api-config.service';
import type { ChatMessage, PracticeChatResponse, PracticeChatTurn } from './models';
import { buildAuthHeaders } from './session-store';

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly apiConfig = inject(ApiConfigService);

  async getHistory(articleId: number): Promise<ChatMessage[]> {
    const res = await firstValueFrom(
      this.http.get<{ messages: ChatMessage[] }>(`/api/articles/${articleId}/chat`),
    );
    return res.messages;
  }

  async clearHistory(articleId: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/articles/${articleId}/chat`));
  }

  async sendStreaming(
    articleId: number,
    message: string,
    attachedSentence: string | null,
    onDelta: (chunk: string) => void,
  ): Promise<{ userMessage: ChatMessage; assistantMessage: ChatMessage }> {
    const res = await fetch(this.apiConfig.apiUrl(`/api/articles/${articleId}/chat`), {
      method: 'POST',
      headers: buildAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      }),
      body: JSON.stringify({ message, attachedSentence }),
    });

    if (!res.ok || !res.body) {
      const text = await res.text();
      throw new Error(text || `Chat failed (HTTP ${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result: { userMessage: ChatMessage; assistantMessage: ChatMessage } | null = null;
    let streamError: string | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        let eventName = 'message';
        let dataLine = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        const payload = JSON.parse(dataLine) as Record<string, unknown>;
        if (eventName === 'delta') {
          onDelta(String(payload['chunk'] || ''));
        } else if (eventName === 'done') {
          result = payload as unknown as {
            userMessage: ChatMessage;
            assistantMessage: ChatMessage;
          };
        } else if (eventName === 'error') {
          streamError = String(payload['error'] || 'Chat failed');
        }
      }
    }

    if (streamError) throw new Error(streamError);
    if (!result) throw new Error('Chat stream ended unexpectedly');
    return result;
  }

  async explainDictItem(payload: {
    kind: 'word' | 'kanji' | 'grammar';
    term: string;
    id?: string;
    context?: string;
  }): Promise<{ explanation: string; cached: boolean }> {
    return firstValueFrom(
      this.http.post<{ explanation: string; cached: boolean }>('/api/dict/explain', payload),
    );
  }

  async sendPracticeChat(
    message: string,
    history: PracticeChatTurn[],
  ): Promise<PracticeChatResponse> {
    return firstValueFrom(
      this.http.post<PracticeChatResponse>('/api/practice-chat', { message, history }),
    );
  }
}
