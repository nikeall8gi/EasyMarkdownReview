/**
 * 同梱している実際の Mermaid パーサーで、主要な図の種類が解析でき、
 * よくある書き間違い・旧版／新版の表記差が自動修正で表示可能になることを確認する。
 */
import { describe, it, expect, beforeAll } from 'vitest';
import type { Mermaid } from 'mermaid';
import { autoFix, type ParseFn } from '../src/lib/mermaid/fixer';

let mermaid: Mermaid;
let parse: ParseFn;

beforeAll(async () => {
  mermaid = (await import('mermaid')).default;
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
  parse = async (code) => {
    try {
      await mermaid.parse(code);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };
}, 60000);

const VALID: Record<string, string> = {
  flowchart: 'flowchart LR\n  A[開始] --> B{判定}\n  B -->|はい| C(処理)\n  B -->|いいえ| D((終了))',
  graph: 'graph TD\n  A-->B',
  sequence: 'sequenceDiagram\n  participant U as ユーザー\n  U->>S: 要求\n  S-->>U: 応答',
  class: 'classDiagram\n  class Animal {\n    +String name\n    +eat()\n  }\n  Animal <|-- Dog',
  state: 'stateDiagram-v2\n  [*] --> 待機\n  待機 --> 実行\n  実行 --> [*]',
  er: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places',
  gantt: 'gantt\n  title 計画\n  dateFormat YYYY-MM-DD\n  section 設計\n  要件定義 :a1, 2026-01-01, 10d',
  pie: 'pie title 割合\n  "A" : 40\n  "B" : 60',
  journey: 'journey\n  title 一日\n  section 朝\n    起床: 3: 私',
  gitGraph: 'gitGraph\n  commit\n  branch dev\n  commit\n  checkout main\n  merge dev',
  mindmap: 'mindmap\n  root((中心))\n    A\n    B',
  timeline: 'timeline\n  title 歴史\n  2025 : 出来事A\n  2026 : 出来事B',
  quadrant: 'quadrantChart\n  title 評価\n  x-axis 低 --> 高\n  y-axis 低 --> 高\n  A: [0.3, 0.6]',
};

describe('同梱 Mermaid で主要な図を解析できる', () => {
  it.each(Object.entries(VALID))('%s', async (_name, code) => {
    expect(await parse(code)).toBeNull();
    // 正しい図は自動修正で一切変更されない
    const r = await autoFix(code, parse);
    expect(r).toEqual({ ok: true, code, steps: [] });
  });
});

describe('実パーサーでの自動修正', () => {
  const cases: [string, string, RegExp][] = [
    ['全角の矢印・括弧', 'graph TD\n  A［開始］ーー＞B（終了）', /A\[開始\]-->B\(終了\)/],
    ['ラベル内の括弧', 'flowchart TD\n  A[関数 f(x) を呼ぶ] --> B', /A\["関数 f\(x\) を呼ぶ"\]/],
    ['予約語 end', 'graph TD\n  start --> end', /start --> End/],
    ['種別の大文字小文字・向き', 'Graph td\n  A --> B', /^graph TD/],
    ['```mermaid の混入', '```mermaid\ngraph TD\n  A --> B\n```', /^graph TD\n {2}A --> B$/],
    ['全角の引用符（括弧を含むラベル）', 'flowchart TD\n  A[“関数(x)”] --> B', /A\["関数\(x\)"\]/],
    ['architecture の -beta 表記（版の違い）', 'architecture\n  group api(cloud)[API]\n  service db(database)[DB] in api', /^architecture-beta/],
    ['radar の -beta 表記（版の違い）', 'radar\n  axis A, B, C\n  curve c1{1, 2, 3}', /^radar-beta/],
    ['radar の日本語の軸・系列名', 'radar-beta\n  axis 速度, 価格\n  curve 現行{3, 2}', /axis ax1\["速度"\], ax2\["価格"\][\s\S]*curve cv3\["現行"\]\{3, 2\}/],
    [
      'requirementDiagram の日本語の名前',
      'requirementDiagram\n  requirement 応答性能 {\n    id: 1\n    text: 3 秒以内\n    risk: low\n    verifymethod: test\n  }\n  element 画面 {\n    type: 画面\n  }\n  画面 - satisfies -> 応答性能',
      /requirement "応答性能" \{[\s\S]*text: "3 秒以内"[\s\S]*"画面" - satisfies -> "応答性能"/,
    ],
  ];
  it.each(cases)('%s', async (_name, code, expected) => {
    expect(await parse(code)).not.toBeNull(); // 元のままでは解析できない
    const r = await autoFix(code, parse);
    expect(r.ok, r.error).toBe(true);
    expect(r.code).toMatch(expected);
    expect(r.steps.length).toBeGreaterThan(0);
    expect(await parse(r.code)).toBeNull();
  });

  // 版によって「-beta」の有無が異なる種別：どちらの表記で書かれていても表示できること
  const BETA_BODIES: Record<string, string> = {
    xychart: '  x-axis [a, b]\n  bar [1, 2]',
    sankey: '\nA,B,10\nB,C,5',
    block: '  columns 2\n  a b',
    packet: '  0-15: "Source Port"\n  16-31: "Dest Port"',
    architecture: '  group api(cloud)[API]\n  service db(database)[DB] in api',
    radar: '  axis A, B, C\n  curve c1{1, 2, 3}',
    treemap: '  "Root"\n    "A": 10\n    "B": 20',
    kanban: '  todo[Todo]\n    t1[Task]',
  };
  it.each(Object.keys(BETA_BODIES).flatMap((k) => [k, `${k}-beta`]))('%s（-beta 有無のどちらでも表示できる）', async (header) => {
    const r = await autoFix(`${header}\n${BETA_BODIES[header.replace(/-beta$/, '')]}`, parse);
    expect(r.ok, r.error).toBe(true);
  });

  it('直せない部分だけを無効化して残りを表示する', async () => {
    const r = await autoFix('graph TD\n  A --> B\n  B --> %%% ???\n  B --> C', parse);
    expect(r.ok).toBe(true);
    expect(r.code).toContain('A --> B');
    expect(r.code).toContain('B --> C');
    expect(r.steps.some((s) => s.id === 'comment-out')).toBe(true);
  });
});

describe('samples/ のサンプル文書の図がすべて表示できる', () => {
  const SAMPLES = import.meta.glob('../samples/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const blocks = (md: string) => [...md.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);

  it('サンプルが読み込めている', () => {
    expect(Object.keys(SAMPLES).length).toBeGreaterThanOrEqual(5);
  });

  for (const [path, md] of Object.entries(SAMPLES)) {
    const list = blocks(md);
    if (!list.length) continue;
    it(`${path.replace('../', '')}（${list.length} 図）`, async () => {
      // 表示できなかった図をまとめて報告する
      const failed: string[] = [];
      for (const code of list) {
        const r = await autoFix(code, parse);
        if (!r.ok) {
          failed.push(`${code.slice(0, 80)}\n→ ${r.error}`);
          continue;
        }
        // 自動修正のサンプル以外は、修正なしでそのまま表示できること
        if (!path.includes('mermaid-autofix') && !path.includes('mermaid-v10-v11') && !path.includes('compare/new') ) expect(r.steps, code).toEqual([]);
        if (path.includes('mermaid-autofix')) expect(r.steps.length, code).toBeGreaterThan(0);
      }
      expect(failed).toEqual([]);
    }, 120000);
  }
});
