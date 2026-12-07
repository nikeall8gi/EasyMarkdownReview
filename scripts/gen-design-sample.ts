/**
 * samples/design/ に「約 1 万行・Mermaid 図たっぷり」の詳細設計書（旧版・新版）を書き出す。
 *   node scripts/gen-design-sample.ts
 * 内容は tests/fixtures/designDoc.ts と同じ（テストでも同じ文書を使う）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDesignPair } from '../tests/fixtures/designDoc.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'samples', 'design');
const pair = generateDesignPair();
for (const [side, text] of [['old', pair.old], ['new', pair.new]] as const) {
  mkdirSync(join(root, side), { recursive: true });
  writeFileSync(join(root, side, 'NOVA詳細設計書.md'), text + '\n', 'utf8');
}
console.log(`old: ${pair.old.split('\n').length} 行 / new: ${pair.new.split('\n').length} 行 / 図: ${pair.diagrams}（${Object.keys(pair.kinds).length} 種類）`);
console.log('変更の内訳:', pair.changes);
console.log('図の種類:', pair.kinds);
