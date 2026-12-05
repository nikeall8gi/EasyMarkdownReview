import { describe, it, expect } from 'vitest';
import { autoFix, errorLine, headerKeyword, quoteNodeLabels, type ParseFn } from '../src/lib/mermaid/fixer';
import { diffMermaidTerms, extractTerms, highlightSvg, type MermaidTerms } from '../src/lib/mermaid/highlight';

/** 同梱 Mermaid の代わりの簡易パーサー（ルールの効果だけを検証する） */
function fakeParser(check: (code: string) => string | null): ParseFn & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (code: string) => {
    calls.push(code);
    return check(code);
  }) as ParseFn & { calls: string[] };
  fn.calls = calls;
  return fn;
}

describe('Mermaid 自動修正', () => {
  it('解析できるコードは一切変更しない', async () => {
    const code = 'graph TD\n  A-->B';
    const p = fakeParser(() => null);
    const r = await autoFix(code, p);
    expect(r).toEqual({ ok: true, code, steps: [] });
    expect(p.calls).toHaveLength(1);
  });

  it('全角の矢印・括弧を半角に直し、修正内容を返す', async () => {
    const code = 'graph TD\n  A［開始］ーー＞B（終了）';
    const p = fakeParser((c) => (/[［］（）＞]/.test(c) ? 'Parse error on line 2' : null));
    const r = await autoFix(code, p);
    expect(r.ok).toBe(true);
    expect(r.code).toContain('A[開始]-->B(終了)');
    expect(r.steps.map((s) => s.id)).toContain('fullwidth');
    expect(r.steps.every((s) => s.message.length > 0)).toBe(true);
  });

  it('ダイアグラム種別の綴り・大文字小文字を補正する', async () => {
    const p = fakeParser((c) => (/^(flowchart|sequenceDiagram)\b/m.test(c) ? null : 'No diagram type detected'));
    expect((await autoFix('Flowchart lr\n A-->B', p)).code).toMatch(/^flowchart LR/);
    expect((await autoFix('sequencediagram\n A->>B: hi', p)).code).toMatch(/^sequenceDiagram/);
    expect((await autoFix('sequenceDiagarm\n A->>B: hi', p)).code).toMatch(/^sequenceDiagram/);
  });

  it('```mermaid の混入を取り除く', async () => {
    const p = fakeParser((c) => (c.includes('```') ? 'Lexical error on line 1' : null));
    const r = await autoFix('```mermaid\ngraph TD\nA-->B\n```', p);
    expect(r.ok).toBe(true);
    expect(r.code.trim()).toBe('graph TD\nA-->B');
  });

  it('-beta 表記の違い（版の違い）を試して合わせる', async () => {
    const p = fakeParser((c) => (/^xychart-beta\b/m.test(c) ? null : 'No diagram type detected matching given configuration for text: xychart'));
    const r = await autoFix('xychart\n  title "x"', p);
    expect(r.ok).toBe(true);
    expect(r.code).toMatch(/^xychart-beta/);
    expect(r.steps.map((s) => s.id)).toEqual(['beta']);
  });

  it('ノード名 end（予約語）を End に置き換える', async () => {
    // 小文字の end をノードとして使うと Mermaid は解析に失敗する
    const p = fakeParser((c) => (/-->\s*end\b|\bend\s*-->/.test(c) ? 'Parse error on line 2' : null));
    const r = await autoFix('graph TD\n  start-->end\n  subgraph S\n  x\n  end', p);
    expect(r.ok).toBe(true);
    expect(r.code).toContain('start-->End');
    expect(r.code).toMatch(/\n {2}end$/); // subgraph の終端 end はそのまま
  });

  it('ラベル内の括弧を引用符で囲む', () => {
    expect(quoteNodeLabels('A[関数 f(x) を呼ぶ]-->B')).toBe('A["関数 f(x) を呼ぶ"]-->B');
    expect(quoteNodeLabels('A["そのまま(OK)"]-->B')).toBe('A["そのまま(OK)"]-->B');
    expect(quoteNodeLabels('A[普通]-->B(丸)')).toBe('A[普通]-->B(丸)');
  });

  it('どうしても直らない行は最終手段として無効化し、その旨を表示する', async () => {
    const bad = (l: string) => l.includes('???') && !l.trim().startsWith('%%');
    const p = fakeParser((c) => (c.split('\n').some(bad) ? `Parse error on line ${c.split('\n').findIndex(bad) + 1}` : null));
    const r = await autoFix('graph TD\n  A-->B\n  ??? broken\n  B-->C', p);
    expect(r.ok).toBe(true);
    expect(r.code).toContain('%% [EasyMarkdownReview] ??? broken');
    expect(r.steps.at(-1)?.id).toBe('comment-out');
    expect(r.steps.at(-1)?.message).toContain('3行目');
  });

  it('直せない場合は元のコードとエラーを返す（勝手に書き換えない）', async () => {
    const code = 'graph TD\n  A-->B';
    const p = fakeParser(() => 'Something unknown');
    const r = await autoFix(code, p);
    expect(r).toMatchObject({ ok: false, code, steps: [], error: 'Something unknown' });
  });

  it('errorLine / headerKeyword', () => {
    expect(errorLine('Parse error on line 12:\n...')).toBe(12);
    expect(errorLine('no line here')).toBeNull();
    expect(headerKeyword('---\ntitle: x\n---\n%% c\nflowchart LR\nA-->B')).toBe('flowchart');
  });
});

describe('Mermaid 図の差分強調', () => {
  const empty = (): MermaidTerms => ({ labels: new Set(), ids: new Set(), edges: new Set() });

  it('extractTerms', () => {
    const t = empty();
    extractTerms('A[開始] -->|はい| B(処理)', t);
    expect([...t.labels]).toEqual(expect.arrayContaining(['開始', 'はい', '処理']));
    expect([...t.ids]).toEqual(expect.arrayContaining(['A', 'B']));
    expect(t.edges.has('A\u0000B')).toBe(true);
  });

  it.each([
    ['A-->B', 'A', 'B'],
    ['A --> B', 'A', 'B'],
    ['node-1 --> node-2', 'node-1', 'node-2'],
    ['A["x (y)"] ==> B{判定}', 'A', 'B'],
    ['A:::cls -.-> B', 'A', 'B'],
    ['開始 --> 終了', '開始', '終了'],
  ])('矢印の検出: %s', (line, from, to) => {
    const t = empty();
    extractTerms(line, t);
    expect([...t.edges]).toEqual([`${from}\u0000${to}`]);
  });

  it('変更された語だけを抽出する（両側にある語は除く）', () => {
    const r = diffMermaidTerms('graph TD\nA[開始]-->B[旧処理]', 'graph TD\nA[開始]-->B[新処理]');
    expect(r.added.labels.has('新処理')).toBe(true);
    expect(r.removed.labels.has('旧処理')).toBe(true);
    expect(r.added.labels.has('開始')).toBe(false);
  });

  it('SVG の該当ノードにクラスを付ける', () => {
    const root = document.createElement('div');
    root.innerHTML = `<svg><g class="node" id="flowchart-A-0"><text>開始</text></g><g class="node" id="flowchart-B-1"><text>新処理</text></g></svg>`;
    const terms = empty();
    terms.labels.add('新処理');
    const n = highlightSvg(root, terms, 'mmd-changed');
    expect(n).toBe(1);
    expect(root.querySelector('#flowchart-B-1')!.classList.contains('mmd-changed')).toBe(true);
    expect(root.querySelector('#flowchart-A-0')!.classList.contains('mmd-changed')).toBe(false);
  });
});
