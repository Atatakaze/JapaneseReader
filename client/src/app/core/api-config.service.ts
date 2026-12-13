import { Injectable, signal } from '@angular/core';

const CUSTOM_URL_KEY = 'jr_api_base_url';

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

@Injectable({ providedIn: 'root' })
export class ApiConfigService {
  readonly apiBaseUrl = signal('');

  async load(): Promise<void> {
    let fromConfig = '';
    try {
      const res = await fetch('./config.json', { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as { apiBaseUrl?: string };
        if (typeof json.apiBaseUrl === 'string') {
          fromConfig = normalizeBaseUrl(json.apiBaseUrl);
        }
      }
    } catch {
      // Same-origin fallback (e.g. unit tests or local dev)
    }

    let custom = '';
    try {
      custom = normalizeBaseUrl(globalThis.localStorage?.getItem(CUSTOM_URL_KEY) ?? '');
    } catch {
      // ignore
    }

    this.apiBaseUrl.set(custom || fromConfig);
  }

  setCustomApiBaseUrl(url: string): void {
    const normalized = normalizeBaseUrl(url);
    try {
      if (normalized) {
        globalThis.localStorage?.setItem(CUSTOM_URL_KEY, normalized);
      } else {
        globalThis.localStorage?.removeItem(CUSTOM_URL_KEY);
      }
    } catch {
      // ignore
    }
    this.apiBaseUrl.set(normalized);
  }

  apiUrl(path: string): string {
    const base = this.apiBaseUrl();
    if (!base) {
      return path;
    }
    return path.startsWith('/') ? `${base}${path}` : `${base}/${path}`;
  }
}
