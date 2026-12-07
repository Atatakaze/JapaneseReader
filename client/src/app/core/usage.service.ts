import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { UsageSummary } from './models';

export function formatNtd(amount: number): string {
  if (amount >= 100) {
    return `NT$${Math.round(amount)}`;
  }
  return `NT$${amount.toFixed(1)}`;
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(tokens >= 10_000 ? 0 : 1)}k`;
  }
  return String(tokens);
}

@Injectable({ providedIn: 'root' })
export class UsageService {
  private readonly http = inject(HttpClient);

  readonly summary = signal<UsageSummary | null>(null);

  async load(): Promise<UsageSummary> {
    const data = await firstValueFrom(this.http.get<UsageSummary>('/api/usage/summary'));
    this.summary.set(data);
    return data;
  }
}
