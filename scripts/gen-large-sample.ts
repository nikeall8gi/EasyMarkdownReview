/**
 * samples/large/ に大規模サンプル（旧版・新版）を書き出す。
 *   node scripts/gen-large-sample.ts
 * 内容は tests/fixtures/largeDoc.ts と同じ（テストでも同じ文書を使う）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateLargePair } from '../tests/fixtures/largeDoc.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'samples', 'large');
const pair = generateLargePair();
for (const [side, text] of [['old', pair.old], ['new', pair.new]] as const) {
  mkdirSync(join(root, side), { recursive: true });
  writeFileSync(join(root, side, '詳細仕様書.md'), text + '\n', 'utf8');
}
console.log(`old: ${pair.old.split('\n').length} 行 / new: ${pair.new.split('\n').length} 行 / 図: ${pair.diagrams}`, pair.changes);
