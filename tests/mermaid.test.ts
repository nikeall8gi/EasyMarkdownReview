import { describe, it, expect } from 'vitest';
import { autoFix, errorLine, headerKeyword, quoteNodeLabels, type ParseFn } from '../src/lib/mermaid/fixer';
import { diffMermaidTerms, extractTerms, highlightSvg, type MermaidTerms } from '../src/lib/mermaid/highlight';
import { applyMarks, applyTextDiff, diffMermaidSvg, parseSvg, textDiffRanges, type MmDiff } from '../src/lib/mermaid/svgDiff';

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

// 同梱 Mermaid で実際に描画した SVG（tests/fixtures/mermaid。見た目の CSS だけ取り除いたもの）
const FIX = import.meta.glob('./fixtures/mermaid/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const svgOf = (name: string) => parseSvg(FIX[`./fixtures/mermaid/${name}.svg`])!;
const diffOf = (k: string) => diffMermaidSvg(svgOf(`${k}-old`), svgOf(`${k}-new`));
const list = (d: MmDiff) => d.changes.map((c) => `${c.kind}:${c.edge ? '矢印 ' : ''}${c.text}`);

describe('Mermaid 図の差分（描画した新旧の図を比べる）', () => {
  it('フローチャート：ラベルの変更・ノードの追加・矢印のつなぎ替えだけを示す', () => {
    const l = list(diffOf('flow'));
    expect(l).toEqual(
      expect.arrayContaining(['chg:経理確認 → 経理確認 (一次)', 'add:部長承認', 'add:矢印 経理確認 (一次) → 部長承認', 'add:矢印 部長承認 → 支払', 'del:矢印 経理確認 → 支払']),
    );
    expect(l).toHaveLength(5);
    expect(l[0].startsWith('chg:')).toBe(true); // 変更・追加・削除の順
  });

  it('変わっていない図形には印を付けない', () => {
    const neu = svgOf('flow-new');
    const d = diffMermaidSvg(svgOf('flow-old'), neu);
    applyMarks(d.newMarks);
    const marked = (sel: string) => [...neu.querySelectorAll(sel)].map((e) => e.id.replace(/^emr-mm-\d+-/, ''));
    expect(marked('g.node.emr-mm-chg')).toEqual([expect.stringMatching(/^flowchart-C-\d+$/)]);
    expect(marked('g.node.emr-mm-add')).toEqual([expect.stringMatching(/^flowchart-E-\d+$/)]);
    expect(marked('path.emr-mm-add').sort()).toEqual(['L_C_E_0', 'L_E_D_0']);
    expect(neu.querySelectorAll('[id*="flowchart-A-"][class*="emr-mm"], [id*="L_A_B_0"][class*="emr-mm"]').length).toBe(0);
  });

  it('シーケンス図：メッセージの文字の変更と注釈の追加', () => {
    expect(list(diffOf('seq'))).toEqual(['chg:受付完了 → 受付完了（自動）', 'add:確認中']);
  });

  it('クラス図：メンバーの追加はクラスの変更、新しいクラスと関係線は追加', () => {
    const l = list(diffOf('cls'));
    expect(l).toEqual(expect.arrayContaining(['add:Dog', 'add:矢印 Animal → Dog']));
    expect(l.filter((x) => x.startsWith('chg:'))).toEqual([expect.stringMatching(/^chg:Animal .*\+String name → Animal .*\+eat\(\)/)]);
    expect(l).toHaveLength(3);
  });

  it('状態遷移図：順番の ID の矢印はラベルの文字で比べる', () => {
    expect(list(diffOf('state'))).toEqual(['chg:開始 → 開始する', 'add:完了']);
  });

  it('同じ図なら変更なし', () => {
    const d = diffMermaidSvg(svgOf('flow-old'), svgOf('flow-old'));
    expect(d.changes).toEqual([]);
    expect(d.newMarks).toEqual([]);
    expect(d.sameShapes).toBe(true);
  });

  it('文字のない線の追加は「特定できない変更」として区別し、見えない文字は比べない', () => {
    const seq = (lines: number, texts: string[]) =>
      parseSvg(`<svg>${Array.from({ length: lines }, (_, i) => `<line class="messageLine0" data-id="i${i}"></line>`).join('')}${texts.map((t) => `<text class="messageText">${t}</text>`).join('')}</svg>`)!;
    const d = diffMermaidSvg(seq(1, ['申請']), seq(2, ['申請', '\u200B']));
    expect(d.changes).toEqual([]);
    expect(d.sameShapes).toBe(false);
  });

  it('目盛りの文字は比べず、ガントのタスクは文字と棒の両方に印を付ける', () => {
    const svg = (date: string, task: string) =>
      parseSvg(`<svg><g class="tick"><text>${date}</text></g><rect id="emr-mm-1-a1" class="task"></rect><text id="emr-mm-1-a1-text" class="taskText">${task}</text></svg>`)!;
    expect(diffMermaidSvg(svg('2026-01-01', '要件定義'), svg('2026-02-01', '要件定義')).changes).toEqual([]);
    const neu = svg('2026-01-01', '要件定義（改）');
    const d = diffMermaidSvg(svg('2026-01-01', '要件定義'), neu);
    expect(list(d)).toEqual(['chg:要件定義 → 要件定義（改）']);
    applyMarks(d.newMarks);
    // 棒（枠）には印、文字は変わったところだけ
    expect([...neu.querySelectorAll('.emr-mm-chg')].map((e) => e.tagName.toLowerCase()).sort()).toEqual(['rect']);
    applyTextDiff(d.textPairs, 'new');
    expect([...neu.querySelectorAll('.emr-mm-tins')].map((e) => `${e.tagName.toLowerCase()}:${e.textContent}`)).toEqual(['tspan:（改）']);
  });
});

describe('図形の中の文字の差分（変わった文字だけに印）', () => {
  const pick = (s: string, rs: [number, number][]) => rs.map(([a, b]) => s.slice(a, b));
  it.each([
    ['受付完了', '受付完了（自動）', [], ['（自動）']],
    ['開始', '開始する', [], ['する']],
    ['経理確認', '経理確認 (一次)', [], ['(一次)']],
    ['在庫を引当てる', '在庫を仮引当てる', [], ['仮']],
    ['注文API v1', '注文API v2', ['1'], ['2']],
    ['承認待ち', '差戻し', ['承認待ち'], ['差戻し']],
    ['+String name\n+eat()', '+String name\n+int age\n+eat()', [], ['+int age']],
  ])('%s → %s', (a, b, del, ins) => {
    const r = textDiffRanges(a, b);
    expect(pick(a, r.del)).toEqual(del);
    expect(pick(b, r.ins)).toEqual(ins);
  });

  it('フローチャート：枠に印、文字は「(一次)」だけ（HTML のラベル）', () => {
    const old = svgOf('flow-old');
    const neu = svgOf('flow-new');
    const d = diffMermaidSvg(old, neu);
    applyMarks(d.newMarks);
    expect(applyTextDiff(d.textPairs, 'new')).toBe(1);
    const t = [...neu.querySelectorAll('.emr-mm-tins')];
    expect(t.map((e) => `${e.tagName.toLowerCase()}:${e.textContent}`)).toEqual(['span:(一次)']);
    expect(t[0].closest('g.node')!.classList.contains('emr-mm-chg')).toBe(true);
    // 文字全体は塗らない（ラベルの要素自体には印がない）
    expect(neu.querySelectorAll('foreignObject[class*="emr-mm"], text[class*="emr-mm-chg"]').length).toBe(0);
    // 旧側は消えた文字がないので印なし
    expect(applyTextDiff(d.textPairs, 'old')).toBe(0);
  });

  it('シーケンス図：メッセージの追加された文字だけ（SVG の文字は tspan で包む）', () => {
    const neu = svgOf('seq-new');
    const d = diffMermaidSvg(svgOf('seq-old'), neu);
    applyTextDiff(d.textPairs, 'new');
    const t = [...neu.querySelectorAll('.emr-mm-tins')];
    expect(t.map((e) => e.textContent)).toEqual(['（自動）']);
    expect(t[0].namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(t[0].parentElement!.textContent).toBe('受付完了（自動）');
  });

  it('状態遷移図・クラス図：変わった語だけ', () => {
    const st = svgOf('state-new');
    applyTextDiff(diffMermaidSvg(svgOf('state-old'), st).textPairs, 'new');
    expect([...st.querySelectorAll('.emr-mm-tins')].map((e) => e.textContent)).toEqual(['する']);
    const cls = svgOf('cls-new');
    applyTextDiff(diffMermaidSvg(svgOf('cls-old'), cls).textPairs, 'new');
    const got = [...cls.querySelectorAll('.emr-mm-tins')].map((e) => e.textContent);
    expect(got.length).toBeGreaterThan(0);
    expect(got.join('')).not.toContain('Animal');
  });

  it('旧側には消えた文字だけに取り消しの印', () => {
    const svg = (t: string) => parseSvg(`<svg><g class="node" id="flowchart-A-0"><rect></rect><text><tspan>${t}</tspan></text></g></svg>`)!;
    const old = svg('注文を確定する');
    const d = diffMermaidSvg(old, svg('注文を保留する'));
    applyTextDiff(d.textPairs, 'old');
    expect([...old.querySelectorAll('tspan.emr-mm-tdel')].map((e) => e.textContent)).toEqual(['確定']);
    expect(old.querySelector('text')!.textContent).toBe('注文を確定する');
  });
});
