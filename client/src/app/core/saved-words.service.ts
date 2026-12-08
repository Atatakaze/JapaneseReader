import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { SavedWord } from './models';

export interface SaveWordPayload {
  dictEntryId?: string | null;
  headword: string;
  reading: string;
  meaning: string;
  jlptLevel?: string | null;
  articleId?: number | null;
  contextSentence?: string | null;
}

@Injectable({ providedIn: 'root' })
export class SavedWordsService {
  private readonly http = inject(HttpClient);

  readonly words = signal<SavedWord[]>([]);

  async load(): Promise<SavedWord[]> {
    const res = await firstValueFrom(this.http.get<{ words: SavedWord[] }>('/api/saved-words'));
    this.words.set(res.words);
    return res.words;
  }

  findSaved(headword: string, reading: string): SavedWord | undefined {
    return this.words().find((w) => w.headword === headword && w.reading === reading);
  }

  async save(payload: SaveWordPayload): Promise<SavedWord> {
    const saved = await firstValueFrom(this.http.post<SavedWord>('/api/saved-words', payload));
    this.words.update((list) => {
      const idx = list.findIndex((w) => w.id === saved.id);
      if (idx >= 0) {
        const copy = [...list];
        copy[idx] = saved;
        return copy;
      }
      return [saved, ...list];
    });
    return saved;
  }

  async remove(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/saved-words/${id}`));
    this.words.update((list) => list.filter((w) => w.id !== id));
  }
}
