/**
 * 5,000〜10,000 行の Markdown での比較・プレビュー差分・スクロール連動の確認。
 * 文書は tests/fixtures/largeDoc.ts で生成する（samples/large/ と同じ内容）。
 * 時間の上限は 8GB メモリの PC でも余裕をもって通る値にしている（jsdom は実際の画面より遅い）。
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { presentableDiff } from '@codemirror/merge';
import { generateLargePair, type LargePair } from './fixtures/largeDoc';
import { chooseDiffConfig, makeLineDiff } from '../src/lib/diff/lineDiff';
import { renderDoc, type MdBlock } from '../src/lib/markdown/render';
import { alignBlocks, type Row } from '../src/lib/markdown/align';
import { markModified } from '../src/lib/markdown/inlineDiff';
import { blockIndexAtLine, lineFraction } from '../src/lib/markdown/lineMap';

const lines = (s: string) => s.split('\n').length;
const time = <T>(fn: () => T): [T, number] => {
  const t = performance.now();
  const r = fn();
  return [r, performance.now() - t];
};

describe.each([
  ['約 5,000 行', 23],
  ['約 10,000 行', 46],
])('大規模文書（%s）', (_label, chapters) => {
  let pair: LargePair;
  let L: MdBlock[];
  let R: MdBlock[];
  let rows: Row[];

  beforeAll(() => {
    pair = generateLargePair(20261205, chapters);
  });

  it('想定どおりの大きさ・変更・図を含む', () => {
    const n = lines(pair.old);
    expect(n).toBeGreaterThanOrEqual(chapters === 23 ? 4500 : 9000);
    expect(n).toBeLessThanOrEqual(11000);
    expect(pair.diagrams).toBeGreaterThanOrEqual(40);
    expect(pair.changes.modified).toBeGreaterThan(20);
    expect(pair.changes.added + pair.changes.removed).toBeGreaterThan(10);
    expect(pair.changes.diagrams).toBeGreaterThan(5);
    expect(pair.old).not.toBe(pair.new);
  });

  it('テキスト比較（差分ビュー）の差分計算が正確で速い', () => {
    // アプリ（TextDiffView）と同じ方法で差分設定を選ぶ
    const conf = chooseDiffConfig({ ignoreWhitespace: 'none', ignoreCase: false, ignoreBlankLines: false }, pair.old.length, pair.new.length);
    expect('override' in conf).toBe(true); // 大きな文書は行単位で対応付ける
    const [changes, ms] = time(() => ('override' in conf ? conf.override(pair.old, pair.new) : presentableDiff(pair.old, pair.new, conf)));
    expect(changes.length).toBeGreaterThan(pair.changes.modified);
    expect(ms).toBeLessThan(3000);
    // 差分を当てると新版に一致する（差分が正しい）
    let out = '';
    let pos = 0;
    for (const c of changes) {
      out += pair.old.slice(pos, c.fromA) + pair.new.slice(c.fromB, c.toB);
      pos = c.toA;
    }
    out += pair.old.slice(pos);
    expect(out).toBe(pair.new);
    // 差分は変更箇所だけ（文書全体を 1 つの差分にしてしまわない）
    const changedChars = changes.reduce((n, c) => n + (c.toA - c.fromA) + (c.toB - c.fromB), 0);
    expect(changedChars).toBeLessThan((pair.old.length + pair.new.length) * 0.1);
  });

  it('（参考）CodeMirror 標準の文字単位の差分は大きな文書で精度を諦めることがある', () => {
    // この挙動があるため、大きな文書では chooseDiffConfig が行単位の差分を選ぶ
    const c = presentableDiff(pair.old, pair.new, { scanLimit: 5000, timeout: 1500 });
    const changedChars = c.reduce((n, x) => n + (x.toA - x.fromA) + (x.toB - x.fromB), 0);
    if (chapters === 46) expect(changedChars).toBeGreaterThan((pair.old.length + pair.new.length) * 0.5);
  });

  it('無視設定（空白・大文字小文字・空行）付きの差分も速い', () => {
    const diff = makeLineDiff({ ignoreWhitespace: 'all', ignoreCase: true, ignoreBlankLines: true });
    const [changes, ms] = time(() => diff(pair.old, pair.new));
    expect(changes.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(3000);
  });

  it('プレビュー差分（ブロックの描画と対応付け）が現実的な時間で終わる', () => {
    const [res, ms] = time(() => {
      const a = renderDoc(pair.old, { idPrefix: 'l' }).blocks;
      const b = renderDoc(pair.new, { idPrefix: 'r' }).blocks;
      return { a, b, rows: alignBlocks(a, b) };
    });
    ({ a: L, b: R, rows } = res);
    expect(L.length).toBeGreaterThan(1000);
    expect(ms).toBeLessThan(20000);
  });

  it('全ブロックが順番どおり漏れなく対応し、変更が検出される', () => {
    expect(rows.filter((r) => r.left).map((r) => r.left!.index)).toEqual(L.map((b) => b.index));
    expect(rows.filter((r) => r.right).map((r) => r.right!.index)).toEqual(R.map((b) => b.index));
    const changed = rows.filter((r) => r.status !== 'same');
    // 変更はおおむね生成時の数と一致し、文書の大部分は same のまま（ずれて全部が差分にならない）
    expect(changed.length).toBeGreaterThanOrEqual(pair.changes.modified);
    expect(changed.length).toBeLessThan(rows.length * 0.25);
    expect(rows.filter((r) => r.status === 'modified').length).toBeGreaterThan(20);
  });

  it('変更のあるブロックすべてに語単位の強調を付けられる', () => {
    const mod = rows.filter((r) => r.status === 'modified' && r.left!.mermaid === null && r.right!.mermaid === null);
    const [, ms] = time(() => mod.forEach((r) => markModified(r.left!.el, r.right!.el, 'side')));
    expect(mod.some((r) => r.right!.el.querySelector('.emr-ins, .emr-del') || r.left!.el.querySelector('.emr-del'))).toBe(true);
    expect(ms).toBeLessThan(10000);
  });

  it('どの行からでも対応するプレビューのブロックを引ける（スクロール連動）', () => {
    const list = R.map((b) => ({ ls: b.lineStart, le: b.lineEnd }));
    const total = lines(pair.new);
    const [, ms] = time(() => {
      for (let line = 1; line <= total; line++) {
        const i = blockIndexAtLine(list, line);
        const b = list[i];
        // 行を含むブロック、または行より前で最も近いブロック
        expect(b.ls <= line || i === 0).toBe(true);
        if (i + 1 < list.length) expect(list[i + 1].ls).toBeGreaterThan(line);
        const f = lineFraction(b, line);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(1);
      }
    });
    expect(ms).toBeLessThan(3000);
  });
});

describe('samples/large の大規模サンプル', () => {
  const files = import.meta.glob('../samples/large/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it('生成器と同じ内容で、旧版・新版がある（node scripts/gen-large-sample.ts で再生成）', () => {
    const pair = generateLargePair();
    const norm = (s: string) => s.replace(/\r\n/g, '\n').replace(/\n$/, '');
    const old = Object.entries(files).find(([p]) => p.includes('/old/'))?.[1];
    const neu = Object.entries(files).find(([p]) => p.includes('/new/'))?.[1];
    expect(old && norm(old)).toBe(pair.old);
    expect(neu && norm(neu)).toBe(pair.new);
  });
});
