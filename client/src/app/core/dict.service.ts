import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  DictStatus,
  DictTab,
  GrammarDetail,
  GrammarPoint,
  KanjiDetail,
  KanjiItem,
  WordDetail,
  WordLookupResponse,
  WordSearchItem,
} from './models';

@Injectable({ providedIn: 'root' })
export class DictService {
  private readonly http = inject(HttpClient);

  readonly status = signal<DictStatus | null>(null);

  async loadStatus(): Promise<DictStatus> {
    const data = await firstValueFrom(this.http.get<DictStatus>('/api/dict/status'));
    this.status.set(data);
    return data;
  }

  async startImport(mode: 'common' | 'full'): Promise<void> {
    await firstValueFrom(this.http.post('/api/dict/import', { mode }));
    await this.loadStatus();
  }

  async searchWords(q: string): Promise<WordSearchItem[]> {
    const params = new HttpParams().set('tab', 'words').set('q', q);
    const res = await firstValueFrom(
      this.http.get<{ results: WordSearchItem[] }>('/api/dict/search', { params }),
    );
    return res.results;
  }

  async searchKanji(q: string): Promise<KanjiItem[]> {
    const params = new HttpParams().set('tab', 'kanji').set('q', q);
    const res = await firstValueFrom(
      this.http.get<{ results: KanjiItem[] }>('/api/dict/search', { params }),
    );
    return res.results;
  }

  async searchGrammar(q: string, level?: string): Promise<GrammarPoint[]> {
    let params = new HttpParams().set('tab', 'grammar').set('q', q);
    if (level) {
      params = params.set('level', level);
    }
    const res = await firstValueFrom(
      this.http.get<{ results: GrammarPoint[] }>('/api/dict/search', { params }),
    );
    return res.results;
  }

  async getWord(id: string): Promise<WordDetail> {
    return firstValueFrom(this.http.get<WordDetail>(`/api/dict/word/${encodeURIComponent(id)}`));
  }

  async lookupWord(term: string, reading?: string | null): Promise<WordLookupResponse> {
    let params = new HttpParams().set('term', term);
    if (reading) {
      params = params.set('reading', reading);
    }
    return firstValueFrom(this.http.get<WordLookupResponse>('/api/dict/lookup', { params }));
  }

  async getKanji(char: string): Promise<KanjiDetail> {
    return firstValueFrom(
      this.http.get<KanjiDetail>(`/api/dict/kanji/${encodeURIComponent(char)}`),
    );
  }

  async getGrammar(id: string): Promise<GrammarDetail> {
    return firstValueFrom(
      this.http.get<GrammarDetail>(`/api/dict/grammar/${encodeURIComponent(id)}`),
    );
  }
}

export type { DictTab };
