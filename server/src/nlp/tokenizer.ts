import { createRequire } from 'node:module';
import path from 'node:path';
import kuromoji, { type IpadicFeatures, type Tokenizer } from 'kuromoji';
import { toHiragana } from 'wanakana';
import { buildFuriganaSegments, type FuriganaSegment } from './furigana.js';

export interface AnalyzedToken {
  surface: string;
  reading: string | null;
  dictForm: string;
  pos: string;
  startOffset: number;
  endOffset: number;
  segments: FuriganaSegment[];
}

let tokenizerPromise: Promise<Tokenizer<IpadicFeatures>> | null = null;

function resolveKuromojiDictPath(): string {
  const require = createRequire(import.meta.url);
  const pkgPath = require.resolve('kuromoji/package.json');
  return path.join(path.dirname(pkgPath), 'dict');
}

export function getTokenizer(): Promise<Tokenizer<IpadicFeatures>> {
  if (!tokenizerPromise) {
    const dicPath = resolveKuromojiDictPath();
    tokenizerPromise = new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath }).build((err, tokenizer) => {
        if (err) {
          tokenizerPromise = null;
          reject(err);
          return;
        }
        resolve(tokenizer);
      });
    });
  }
  return tokenizerPromise;
}

export async function tokenizeText(text: string): Promise<AnalyzedToken[]> {
  if (!text) {
    return [];
  }

  const tokenizer = await getTokenizer();
  const rawTokens = tokenizer.tokenize(text);

  let cursor = 0;
  return rawTokens.map((tok) => {
    const surface = tok.surface_form;
    const foundAt = text.indexOf(surface, cursor);
    const startOffset = foundAt >= 0 ? foundAt : cursor;
    const endOffset = startOffset + surface.length;
    cursor = endOffset;

    const rawReading = tok.reading && tok.reading !== '*' ? tok.reading : undefined;
    const dictForm =
      tok.basic_form && tok.basic_form !== '*' ? tok.basic_form : surface;

    return {
      surface,
      reading: rawReading ? toHiragana(rawReading) : null,
      dictForm,
      pos: tok.pos,
      startOffset,
      endOffset,
      segments: buildFuriganaSegments(surface, rawReading),
    };
  });
}
