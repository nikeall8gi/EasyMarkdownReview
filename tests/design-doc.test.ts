/**
 * samples/design の「約 1 万行・Mermaid 図たっぷり」の設計書サンプル（旧版・新版）の確認。
 * UML の図を一通り含むこと、テキスト比較とプレビュー差分で部分的な変更だけが差分になることを確かめる。
 * （各図が同梱の Mermaid で修正なしに表示できることは mermaid-real.test.ts で確認している）
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { generateDesignPair, mermaidBlocks, type DesignPair } from './fixtures/designDoc';
import { chooseDiffConfig } from '../src/lib/diff/lineDiff';
import { presentableDiff } from '@codemirror/merge';
import { renderDoc } from '../src/lib/markdown/render';
import { alignBlocks, type Row } from '../src/lib/markdown/align';

const lines = (s: string) => s.split('\n').length;
const norm = (s: string) => s.replace(/\r\n/g, '\n').replace(/\n$/, '');

describe('設計書サンプル（samples/design）', () => {
  let pair: DesignPair;
  let rows: Row[];

  beforeAll(() => {
    pair = generateDesignPair();
  });

  it('生成器と同じ内容で、旧版・新版がある（node scripts/gen-design-sample.ts で再生成）', () => {
    const files = import.meta.glob('../samples/design/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const old = Object.entries(files).find(([p]) => p.includes('/old/'))?.[1];
    const neu = Object.entries(files).find(([p]) => p.includes('/new/'))?.[1];
    expect(old && norm(old)).toBe(pair.old);
    expect(neu && norm(neu)).toBe(pair.new);
  });

  it('約 1 万行で、図が多く、UML を含むあらゆる種類の図がある', () => {
    expect(lines(pair.old)).toBeGreaterThanOrEqual(10000);
    expect(lines(pair.old)).toBeLessThanOrEqual(12000);
    expect(pair.diagrams).toBeGreaterThanOrEqual(150);
    const kinds = Object.keys(pair.kinds);
    for (const k of ['flowchart', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', 'C4Context', 'C4Container', 'C4Component', 'C4Dynamic', 'C4Deployment', 'architecture-beta', 'block-beta', 'packet-beta', 'requirementDiagram', 'gantt', 'gitGraph', 'mindmap', 'timeline', 'journey', 'quadrantChart', 'pie', 'xychart-beta', 'sankey-beta', 'radar-beta', 'treemap-beta', 'kanban']) {
      expect(kinds, k).toContain(k);
    }
    // UML の図（専用の記法がないものは代替表現）の見出しがある
    for (const h of ['ユースケース図', 'クラス図', 'オブジェクト図', 'パッケージ図', 'コンポーネント構成', '配置図', 'コンポジット構造図', 'プロファイル図', 'アクティビティ図', '状態マシン図', 'シーケンス図', 'コミュニケーション図', '相互作用概要図', 'タイミング図']) {
      expect(pair.old, h).toContain(h);
    }
  });

  it('新版には文言・表・図・コード・節の部分的な変更が入っている', () => {
    const c = pair.changes;
    expect(c.text).toBeGreaterThan(5);
    expect(c.added + c.removed).toBeGreaterThan(3);
    expect(c.tables).toBeGreaterThan(10);
    expect(c.code).toBeGreaterThan(0);
    expect(c.sections).toBe(2); // 削除 1・追加 1
    expect(c.diagramsChanged).toBeGreaterThan(30);
    // 変わらない図の方がずっと多い（部分的な変更）
    expect(c.diagramsChanged).toBeLessThan(mermaidBlocks(pair.new).length * 0.5);
  });

  it('テキスト比較の差分が正確で、変更箇所だけが差分になる', () => {
    const conf = chooseDiffConfig({ ignoreWhitespace: 'none', ignoreCase: false, ignoreBlankLines: false }, pair.old.length, pair.new.length);
    const t = performance.now();
    const changes = 'override' in conf ? conf.override(pair.old, pair.new) : presentableDiff(pair.old, pair.new, conf);
    expect(performance.now() - t).toBeLessThan(3000);
    let out = '';
    let pos = 0;
    for (const ch of changes) {
      out += pair.old.slice(pos, ch.fromA) + pair.new.slice(ch.fromB, ch.toB);
      pos = ch.toA;
    }
    out += pair.old.slice(pos);
    expect(out).toBe(pair.new);
    const changedChars = changes.reduce((n, x) => n + (x.toA - x.fromA) + (x.toB - x.fromB), 0);
    expect(changedChars).toBeLessThan((pair.old.length + pair.new.length) * 0.05);
  });

  it('プレビュー差分：ブロックが順番どおり対応し、変更した図が検出される', () => {
    const a = renderDoc(pair.old, { idPrefix: 'l' }).blocks;
    const b = renderDoc(pair.new, { idPrefix: 'r' }).blocks;
    rows = alignBlocks(a, b);
    expect(rows.filter((r) => r.left).map((r) => r.left!.index)).toEqual(a.map((x) => x.index));
    expect(rows.filter((r) => r.right).map((r) => r.right!.index)).toEqual(b.map((x) => x.index));
    const changed = rows.filter((r) => r.status !== 'same');
    expect(changed.length).toBeLessThan(rows.length * 0.15);
    const diagramChanged = rows.filter((r) => r.status !== 'same' && (r.left?.mermaid != null || r.right?.mermaid != null));
    expect(diagramChanged.length).toBeGreaterThanOrEqual(pair.changes.diagramsChanged * 0.8);
  }, 60000);
});
