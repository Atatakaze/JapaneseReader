import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { PublicSettings, UpdateSettingsPatch } from './models';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly http = inject(HttpClient);

  readonly settings = signal<PublicSettings | null>(null);
  readonly loading = signal(false);

  async load(): Promise<PublicSettings> {
    this.loading.set(true);
    try {
      const data = await firstValueFrom(this.http.get<PublicSettings>('/api/settings'));
      this.settings.set(data);
      return data;
    } finally {
      this.loading.set(false);
    }
  }

  async update(patch: UpdateSettingsPatch): Promise<PublicSettings> {
    const updated = await firstValueFrom(this.http.patch<PublicSettings>('/api/settings', patch));
    this.settings.set(updated);
    return updated;
  }
}
