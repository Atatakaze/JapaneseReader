import fs from 'node:fs';
import zlib from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import { openDictionaryDb } from './dictionary-db.js';

export type DictImportMode = 'common' | 'full';

export interface JmdictSimplifiedWord {
  id: string;
  kanji?: Array<{ common?: boolean; text: string; tags?: string[] }>;
  kana?: Array<{ common?: boolean; text: string; tags?: string[] }>;
  sense?: Array<{
    partOfSpeech?: string[];
    gloss?: Array<{ lang?: string; text: string }>;
  }>;
}

export interface KanjidicSimplifiedChar {
  literal: string;
  misc?: {
    grade?: number | null;
    strokeCounts?: number[];
    frequency?: number | null;
    jlptLevel?: number | null;
  };
  readingMeaning?: {
    groups?: Array<{
      readings?: Array<{ type: string; value: string }>;
      meanings?: Array<{ lang?: string; value: string }>;
    }>;
  } | null;
}

export interface ImportJobStatus {
  state: 'idle' | 'running' | 'done' | 'error';
  mode: DictImportMode | null;
  phase: string;
  progress: number;
  error: string | null;
}

export interface DictContext {
  db: DatabaseSync;
  dictDbPath: string;
  importJob: ImportJobStatus;
  reload: () => void;
  close: () => void;
}

export function createDictContext(dictDbPath: string): DictContext {
  const ctx: DictContext = {
    db: openDictionaryDb(dictDbPath),
    dictDbPath,
    importJob: {
      state: 'idle',
      mode: null,
      phase: '',
      progress: 0,
      error: null,
    },
    reload() {
      try {
        this.db.close();
      } catch {
        // already closed
      }
      this.db = openDictionaryDb(this.dictDbPath);
    },
    close() {
      try {
        this.db.close();
      } catch {
        // already closed
      }
    },
  };
  return ctx;
}

export function extractFirstJsonFromTgz<T>(tgzBuffer: Buffer): T {
  const tar = zlib.gunzipSync(tgzBuffer);
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    // Two zero blocks signal end of archive
    if (header.every((b) => b === 0)) {
      break;
    }

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const sizeRaw = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = Number.parseInt(sizeRaw || '0', 8);
    const typeFlag = header[156];

    const dataStart = offset + 512;
    const dataEnd = dataStart + size;

    if ((typeFlag === 0 || typeFlag === 48) && name.endsWith('.json') && size > 0) {
      const jsonText = tar.subarray(dataStart, dataEnd).toString('utf8');
      return JSON.parse(jsonText) as T;
    }

    const blocks = Math.ceil(size / 512);
    offset = dataStart + blocks * 512;
  }

  throw new Error('No .json file found inside .tgz archive');
}

export function importJmdictEntries(
  dictDb: DatabaseSync,
  words: JmdictSimplifiedWord[],
  onProgress?: (fraction: number) => void,
): number {
  dictDb.exec('DELETE FROM dict_entries; DELETE FROM dict_entry_readings; DELETE FROM dict_entries_fts;');

  const insertEntry = dictDb.prepare(`
    INSERT INTO dict_entries (
      id, primary_kanji, primary_kana, common, jlpt, kanji_json, kana_json, senses_json, gloss_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertReading = dictDb.prepare(
    'INSERT INTO dict_entry_readings (entry_id, text, kind) VALUES (?, ?, ?)',
  );
  const insertFts = dictDb.prepare(
    'INSERT INTO dict_entries_fts (entry_id, kanji, kana, gloss) VALUES (?, ?, ?, ?)',
  );

  const batchSize = 4000;
  let count = 0;

  for (let i = 0; i < words.length; i += batchSize) {
    const slice = words.slice(i, i + batchSize);
    dictDb.exec('BEGIN');
    try {
      for (const word of slice) {
        const kanjiList = (word.kanji || []).map((k) => ({
          text: k.text,
          common: Boolean(k.common),
        }));
        const kanaList = (word.kana || []).map((k) => ({
          text: k.text,
          common: Boolean(k.common),
        }));
        const senses = (word.sense || [])
          .map((s) => ({
            pos: s.partOfSpeech || [],
            glosses: (s.gloss || [])
              .filter((g) => !g.lang || g.lang === 'eng')
              .map((g) => g.text),
          }))
          .filter((s) => s.glosses.length > 0);

        if (kanaList.length === 0 || senses.length === 0) {
          continue;
        }

        const primaryKanji = kanjiList[0]?.text ?? null;
        const primaryKana = kanaList[0].text;
        const isCommon =
          kanjiList.some((k) => k.common) || kanaList.some((k) => k.common) ? 1 : 0;

        const kanjiText = kanjiList.map((k) => k.text).join(' ');
        const kanaText = kanaList.map((k) => k.text).join(' ');
        const glossText = senses.flatMap((s) => s.glosses).join('; ');

        insertEntry.run(
          String(word.id),
          primaryKanji,
          primaryKana,
          isCommon,
          null,
          JSON.stringify(kanjiList),
          JSON.stringify(kanaList),
          JSON.stringify(senses),
          glossText,
        );

        const seenReadings = new Set<string>();
        for (const k of kanjiList) {
          const key = `k:${k.text}`;
          if (!seenReadings.has(key)) {
            seenReadings.add(key);
            insertReading.run(String(word.id), k.text, 'kanji');
          }
        }
        for (const r of kanaList) {
          const key = `r:${r.text}`;
          if (!seenReadings.has(key)) {
            seenReadings.add(key);
            insertReading.run(String(word.id), r.text, 'kana');
          }
        }

        insertFts.run(String(word.id), kanjiText, kanaText, glossText);
        count += 1;
      }
      dictDb.exec('COMMIT');
    } catch (err) {
      dictDb.exec('ROLLBACK');
      throw err;
    }

    onProgress?.(Math.min(1, (i + slice.length) / Math.max(1, words.length)));
  }

  return count;
}

export function importKanjidicCharacters(
  dictDb: DatabaseSync,
  characters: KanjidicSimplifiedChar[],
): number {
  dictDb.exec('DELETE FROM dict_kanji;');

  const insertKanji = dictDb.prepare(`
    INSERT INTO dict_kanji (
      literal, meanings_json, on_readings_json, kun_readings_json,
      grade, stroke_count, jlpt, frequency, meanings_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let count = 0;
  dictDb.exec('BEGIN');
  try {
    for (const ch of characters) {
      const groups = ch.readingMeaning?.groups || [];
      const meanings: string[] = [];
      const onReadings: string[] = [];
      const kunReadings: string[] = [];

      for (const g of groups) {
        for (const m of g.meanings || []) {
          if (!m.lang || m.lang === 'en') {
            meanings.push(m.value);
          }
        }
        for (const r of g.readings || []) {
          if (r.type === 'ja_on') {
            onReadings.push(r.value);
          } else if (r.type === 'ja_kun') {
            kunReadings.push(r.value);
          }
        }
      }

      const strokeCount = ch.misc?.strokeCounts?.[0] ?? null;
      insertKanji.run(
        ch.literal,
        JSON.stringify(meanings),
        JSON.stringify(onReadings),
        JSON.stringify(kunReadings),
        ch.misc?.grade ?? null,
        strokeCount,
        ch.misc?.jlptLevel ?? null,
        ch.misc?.frequency ?? null,
        meanings.join('; '),
      );
      count += 1;
    }
    dictDb.exec('COMMIT');
  } catch (err) {
    dictDb.exec('ROLLBACK');
    throw err;
  }

  return count;
}

export function writeDictionaryMeta(dictDb: DatabaseSync, source: string): void {
  const nowIso = new Date().toISOString();
  const stmt = dictDb.prepare(
    `INSERT INTO dict_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
  stmt.run('imported_at', nowIso);
  stmt.run('source', source);
}

interface GithubReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface GithubRelease {
  tag_name: string;
  assets: GithubReleaseAsset[];
}

export async function downloadAndBuildDictionary(
  dictDbPath: string,
  options: {
    mode?: DictImportMode;
    onProgress?: (phase: string, progress: number) => void;
    beforeSwap?: () => void;
  } = {},
): Promise<{ wordCount: number; kanjiCount: number; tag: string }> {
  const mode: DictImportMode = options.mode ?? 'full';
  const report = (phase: string, progress: number) => options.onProgress?.(phase, progress);

  report('Fetching latest jmdict-simplified release metadata...', 5);
  const releaseRes = await fetch(
    'https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest',
    { headers: { 'User-Agent': 'JapaneseReader/0.1' } },
  );
  if (!releaseRes.ok) {
    throw new Error(`Failed to fetch release metadata (HTTP ${releaseRes.status})`);
  }
  const release = (await releaseRes.json()) as GithubRelease;

  const jmdictAsset = release.assets.find((a) =>
    mode === 'common'
      ? /^jmdict-eng-common-.*\.json\.tgz$/.test(a.name)
      : /^jmdict-eng-\d.*\.json\.tgz$/.test(a.name),
  );
  const kanjiAsset = release.assets.find((a) => /^kanjidic2-en-.*\.json\.tgz$/.test(a.name));

  if (!jmdictAsset || !kanjiAsset) {
    throw new Error(`Could not find .json.tgz assets in release ${release.tag_name}`);
  }

  report(`Downloading ${jmdictAsset.name}...`, 15);
  const jmRes = await fetch(jmdictAsset.browser_download_url);
  if (!jmRes.ok) {
    throw new Error(`Failed to download ${jmdictAsset.name} (HTTP ${jmRes.status})`);
  }
  const jmBuf = Buffer.from(await jmRes.arrayBuffer());

  report(`Downloading ${kanjiAsset.name}...`, 35);
  const kdRes = await fetch(kanjiAsset.browser_download_url);
  if (!kdRes.ok) {
    throw new Error(`Failed to download ${kanjiAsset.name} (HTTP ${kdRes.status})`);
  }
  const kdBuf = Buffer.from(await kdRes.arrayBuffer());

  report('Extracting JMdict JSON...', 45);
  const jmJson = extractFirstJsonFromTgz<{ words: JmdictSimplifiedWord[] }>(jmBuf);

  report('Extracting KANJIDIC2 JSON...', 52);
  const kdJson = extractFirstJsonFromTgz<{ characters: KanjidicSimplifiedChar[] }>(kdBuf);

  const tmpPath = `${dictDbPath}.tmp`;
  fs.rmSync(tmpPath, { force: true });
  fs.rmSync(`${tmpPath}-wal`, { force: true });
  fs.rmSync(`${tmpPath}-shm`, { force: true });

  const tmpDb = openDictionaryDb(tmpPath);
  let wordCount = 0;
  let kanjiCount = 0;

  try {
    report(`Indexing ${jmJson.words.length.toLocaleString()} JMdict entries...`, 55);
    wordCount = importJmdictEntries(tmpDb, jmJson.words, (frac) => {
      report('Indexing JMdict entries...', Math.round(55 + frac * 35));
    });

    report(`Indexing ${kdJson.characters.length.toLocaleString()} KANJIDIC2 characters...`, 92);
    kanjiCount = importKanjidicCharacters(tmpDb, kdJson.characters);
    writeDictionaryMeta(tmpDb, `jmdict-simplified ${release.tag_name} (${mode})`);
  } finally {
    tmpDb.close();
  }

  report('Swapping dictionary database...', 98);
  options.beforeSwap?.();
  fs.rmSync(`${dictDbPath}-wal`, { force: true });
  fs.rmSync(`${dictDbPath}-shm`, { force: true });
  fs.renameSync(tmpPath, dictDbPath);

  report('Dictionary ready', 100);
  return { wordCount, kanjiCount, tag: release.tag_name };
}

export function startBackgroundDictionaryImport(
  ctx: DictContext,
  mode: DictImportMode,
): boolean {
  if (ctx.importJob.state === 'running') {
    return false;
  }

  ctx.importJob = {
    state: 'running',
    mode,
    phase: 'Starting download...',
    progress: 1,
    error: null,
  };

  void downloadAndBuildDictionary(ctx.dictDbPath, {
    mode,
    onProgress: (phase, progress) => {
      ctx.importJob.phase = phase;
      ctx.importJob.progress = progress;
    },
    beforeSwap: () => {
      ctx.close();
    },
  })
    .then(() => {
      ctx.reload();
      ctx.importJob = {
        state: 'done',
        mode,
        phase: 'Dictionary ready',
        progress: 100,
        error: null,
      };
    })
    .catch((err: unknown) => {
      // Ensure db handle is reopened even on error
      ctx.reload();
      ctx.importJob = {
        state: 'error',
        mode,
        phase: 'Import failed',
        progress: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    });

  return true;
}
