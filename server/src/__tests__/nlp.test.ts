import { describe, expect, it } from 'vitest';
import { buildFuriganaSegments } from '../nlp/furigana.js';
import { tokenizeText } from '../nlp/tokenizer.js';

describe('Japanese NLP — furigana & kuromoji tokenizer', () => {
  it('splits okurigana cleanly from kanji readings', () => {
    expect(buildFuriganaSegments('食べる', 'タベル')).toEqual([
      { text: '食', ruby: 'た' },
      { text: 'べる' },
    ]);

    expect(buildFuriganaSegments('読み方', 'ヨミカタ')).toEqual([
      { text: '読', ruby: 'よ' },
      { text: 'み' },
      { text: '方', ruby: 'かた' },
    ]);

    expect(buildFuriganaSegments('日本', 'ニホン')).toEqual([
      { text: '日本', ruby: 'にほん' },
    ]);

    expect(buildFuriganaSegments('今日', 'キョウ')).toEqual([
      { text: '今日', ruby: 'きょう' },
    ]);

    expect(buildFuriganaSegments('ひらがな', 'ヒラガナ')).toEqual([
      { text: 'ひらがな' },
    ]);

    expect(buildFuriganaSegments('カタカナ', 'カタカナ')).toEqual([
      { text: 'カタカナ' },
    ]);
  });

  it('tokenizes a Japanese sentence with dictionary forms, readings, offsets, and furigana', async () => {
    const sentence = '私は毎日日本語の記事を読みます。';
    const tokens = await tokenizeText(sentence);

    expect(tokens.length).toBeGreaterThan(5);

    // Offsets should reconstruct exact substrings
    for (const tok of tokens) {
      expect(sentence.slice(tok.startOffset, tok.endOffset)).toBe(tok.surface);
    }

    const readToken = tokens.find((t) => t.surface === '読み');
    expect(readToken).toBeDefined();
    expect(readToken?.dictForm).toBe('読む');
    expect(readToken?.reading).toBe('よみ');
    expect(readToken?.segments).toEqual([{ text: '読', ruby: 'よ' }, { text: 'み' }]);

    const articleToken = tokens.find((t) => t.surface === '記事');
    expect(articleToken).toBeDefined();
    expect(articleToken?.reading).toBe('きじ');
    expect(articleToken?.segments).toEqual([{ text: '記事', ruby: 'きじ' }]);
  });
});
