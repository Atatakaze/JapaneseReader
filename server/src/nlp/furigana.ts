import { isKanji, toHiragana } from 'wanakana';

export interface FuriganaSegment {
  text: string;
  ruby?: string;
}

function hasKanji(text: string): boolean {
  for (const ch of text) {
    if (isKanji(ch) || ch === '々') {
      return true;
    }
  }
  return false;
}

function isKanjiOrIteration(ch: string): boolean {
  return isKanji(ch) || ch === '々';
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits a Japanese surface form and its katakana/hiragana reading into
 * ruby segments so okurigana does not receive redundant furigana.
 *
 * Examples:
 * - 食べる + タベル -> [{ text: '食', ruby: 'た' }, { text: 'べる' }]
 * - 読み方 + ヨミカタ -> [{ text: '読', ruby: 'よ' }, { text: 'み' }, { text: '方', ruby: 'かた' }]
 * - 今日 + キョウ -> [{ text: '今日', ruby: 'きょう' }]
 * - ひらがな + ヒラガナ -> [{ text: 'ひらがな' }]
 */
export function buildFuriganaSegments(
  surface: string,
  readingRaw?: string,
): FuriganaSegment[] {
  if (!surface) {
    return [];
  }

  if (!readingRaw || readingRaw === '*' || !hasKanji(surface)) {
    return [{ text: surface }];
  }

  const reading = toHiragana(readingRaw);
  if (!reading || reading === toHiragana(surface)) {
    return [{ text: surface }];
  }

  // Group surface into alternating runs of kanji vs non-kanji
  const chunks: Array<{ text: string; isKanjiRun: boolean }> = [];
  for (const ch of surface) {
    const k = isKanjiOrIteration(ch);
    const prev = chunks[chunks.length - 1];
    if (prev && prev.isKanjiRun === k) {
      prev.text += ch;
    } else {
      chunks.push({ text: ch, isKanjiRun: k });
    }
  }

  // Build regex matching non-kanji chunks as hiragana literals and kanji runs as (.+)
  const regexParts = chunks.map((chunk) =>
    chunk.isKanjiRun ? '(.+)' : escapeRegex(toHiragana(chunk.text)),
  );
  const matcher = new RegExp(`^${regexParts.join('')}$`);
  const match = reading.match(matcher);

  if (!match) {
    // Irregular/ateji fallback: attach whole reading to whole surface
    return [{ text: surface, ruby: reading }];
  }

  const segments: FuriganaSegment[] = [];
  let groupIdx = 1;
  for (const chunk of chunks) {
    if (chunk.isKanjiRun) {
      const ruby = match[groupIdx++];
      segments.push({ text: chunk.text, ruby });
    } else {
      segments.push({ text: chunk.text });
    }
  }

  return segments;
}
