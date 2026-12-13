import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiConfigService } from './api-config.service';
import type { DailyPackDetail, PackEstimate, PackProgressEvent } from './models';
import { buildAuthHeaders } from './session-store';

@Injectable({ providedIn: 'root' })
export class PacksService {
  private readonly http = inject(HttpClient);
  private readonly apiConfig = inject(ApiConfigService);

  async getToday(): Promise<{ date: string; pack: DailyPackDetail | null }> {
    return firstValueFrom(
      this.http.get<{ date: string; pack: DailyPackDetail | null }>('/api/packs/today'),
    );
  }

  async estimate(mode: 'replace' | 'add-one' = 'replace'): Promise<PackEstimate> {
    return firstValueFrom(this.http.post<PackEstimate>('/api/packs/estimate', { mode }));
  }

  async generateWithProgress(
    mode: 'replace' | 'add-one',
    onProgress: (ev: PackProgressEvent) => void,
  ): Promise<DailyPackDetail> {
    const res = await fetch(this.apiConfig.apiUrl('/api/packs/generate'), {
      method: 'POST',
      headers: buildAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      }),
      body: JSON.stringify({ mode }),
    });

    if (!res.ok || !res.body) {
      const text = await res.text();
      throw new Error(text || `Generation failed (HTTP ${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalPack: DailyPackDetail | null = null;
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
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLine += line.slice(5).trim();
          }
        }
        if (!dataLine) continue;
        const payload = JSON.parse(dataLine) as Record<string, unknown>;
        if (eventName === 'progress') {
          onProgress(payload as unknown as PackProgressEvent);
        } else if (eventName === 'complete') {
          finalPack = payload['pack'] as DailyPackDetail;
        } else if (eventName === 'error') {
          streamError = String(payload['error'] || 'Generation failed');
        }
      }
    }

    if (streamError) {
      throw new Error(streamError);
    }
    if (!finalPack) {
      throw new Error('Generation ended without returning a pack');
    }
    return finalPack;
  }
}
