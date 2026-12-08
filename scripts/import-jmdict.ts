import { loadConfig } from '../server/src/config.js';
import { downloadAndBuildDictionary, type DictImportMode } from '../server/src/dict/importer.js';

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const mode: DictImportMode = args.has('--common') ? 'common' : 'full';
  const config = loadConfig();

  console.log(`Building offline dictionary (${mode}) at ${config.dictDbPath}...`);
  const result = await downloadAndBuildDictionary(config.dictDbPath, {
    mode,
    onProgress: (phase, progress) => {
      console.log(`[${String(progress).padStart(3, ' ')}%] ${phase}`);
    },
  });

  console.log(
    `Done! Imported ${result.wordCount.toLocaleString()} words and ${result.kanjiCount.toLocaleString()} kanji from ${result.tag}.`,
  );
}

main().catch((err) => {
  console.error('Dictionary import failed:', err);
  process.exit(1);
});
