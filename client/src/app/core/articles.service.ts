import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { ArticleDetail, ArticleSummary, JlptLevel } from './models';

export interface CreateArticlePayload {
  title: string;
  body: string;
  source?: string;
  url?: string | null;
  category?: string;
  level?: JlptLevel;
}

@Injectable({ providedIn: 'root' })
export class ArticlesService {
  private readonly http = inject(HttpClient);

  async list(filters?: {
    source?: string;
    category?: string;
    level?: string;
    isRead?: boolean;
  }): Promise<ArticleSummary[]> {
    let params = new HttpParams();
    if (filters?.source) params = params.set('source', filters.source);
    if (filters?.category) params = params.set('category', filters.category);
    if (filters?.level) params = params.set('level', filters.level);
    if (typeof filters?.isRead === 'boolean') params = params.set('isRead', String(filters.isRead));

    const res = await firstValueFrom(
      this.http.get<{ articles: ArticleSummary[] }>('/api/articles', { params }),
    );
    return res.articles;
  }

  async getById(id: number): Promise<ArticleDetail> {
    return firstValueFrom(this.http.get<ArticleDetail>(`/api/articles/${id}`));
  }

  async create(payload: CreateArticlePayload): Promise<ArticleDetail> {
    return firstValueFrom(this.http.post<ArticleDetail>('/api/articles', payload));
  }

  async setRead(id: number, isRead: boolean): Promise<void> {
    await firstValueFrom(this.http.patch(`/api/articles/${id}/read`, { isRead }));
  }

  async remove(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/articles/${id}`));
  }
}
