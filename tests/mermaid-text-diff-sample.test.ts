/**
 * samples/mermaid-text-diff（図の中の文字を一部だけ変えた新旧のサンプル）の確認。
 * - 新旧の図が同梱の Mermaid でそのまま解析できる
 * - 文字だけを変えた図が多く、変えていない図・図形を足した図も含む
 * - 図形の中の複数行の文字（<br>）でも、変わった文字だけに印が付く
 */
import { describe, it, expect, beforeAll } from 'vitest';
import type { Mermaid } from 'mermaid';
import { mermaidBlocks } from './fixtures/designDoc';
import { applyTextDiff, diffMermaidSvg, parseSvg } from '../src/lib/mermaid/svgDiff';

const files = import.meta.glob('../samples/mermaid-text-diff/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const norm = (s: string) => s.replace(/\r\n/g, '\n');
const OLD = norm(Object.entries(files).find(([p]) => p.includes('/old/'))![1]);
const NEW = norm(Object.entries(files).find(([p]) => p.includes('/new/'))![1]);

let mermaid: Mermaid;
beforeAll(async () => {
  mermaid = (await import('mermaid')).default;
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
}, 60000);

describe('図の文字の差分サンプル（samples/mermaid-text-diff）', () => {
  const a = mermaidBlocks(OLD);
  const b = mermaidBlocks(NEW);

  it('新旧とも同じ数の図があり、すべて同梱の Mermaid で解析できる', async () => {
    expect(a.length).toBe(b.length);
    expect(a.length).toBeGreaterThanOrEqual(10);
    for (const code of [...a, ...b]) {
      await expect(mermaid.parse(code), code.split('\n')[0]).resolves.toBeTruthy();
    }
  }, 60000);

  it('文字だけを変えた図・変えていない図・図形を足した図がある', () => {
    const changed = a.filter((x, i) => x !== b[i]);
    expect(changed.length).toBeGreaterThanOrEqual(8);
    expect(a.some((x, i) => x === b[i])).toBe(true);
    // 図の種類：フローチャート・シーケンス・クラス・状態・ER・ガント・マインドマップ
    for (const k of ['flowchart', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', 'gantt', 'mindmap']) {
      expect(b.some((x) => x.startsWith(k)), k).toBe(true);
    }
    // 文字だけを変えた図は、行数が同じ（図形の増減がない）
    const sameLines = changed.filter((x) => x.split('\n').length === b[a.indexOf(x)].split('\n').length);
    expect(sameLines.length).toBeGreaterThanOrEqual(6);
  });

  it('複数行の文字（HTML のラベル）でも、変わった文字だけに印が付く', () => {
    const svg = (l1: string, l2: string) =>
      parseSvg(
        `<svg><g class="node" id="flowchart-A-0"><rect class="basic label-container"></rect><g class="label"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><span class="nodeLabel"><p>${l1}<br>${l2}</p></span></div></foreignObject></g></g></svg>`,
      )!;
    const old = svg('在庫を引き当てる', '不足時は発注');
    const neu = svg('在庫を引き当てる', '不足時は自動発注');
    const d = diffMermaidSvg(old, neu);
    expect(applyTextDiff(d.textPairs, 'new')).toBe(1);
    expect([...neu.querySelectorAll('span.emr-mm-tins')].map((e) => e.textContent)).toEqual(['自動']);
    expect(neu.querySelector('p')!.textContent).toBe('在庫を引き当てる不足時は自動発注');
    expect(applyTextDiff(d.textPairs, 'old')).toBe(0);
  });
});

describe('シーケンス図の注釈（1 つの枠に複数行の文字）', () => {
  const note = (...lines: string[]) =>
    parseSvg(`<svg><g><rect class="note"></rect>${lines.map((l) => `<text class="noteText">${l}</text>`).join('')}</g></svg>`)!;
  const OLD = ['受信件数が 受信停止回数 に到達', 'または 受信タイムアウト 超過で受信処理を終了'];
  const NEW = ['CRCログ出力完了件数（processed_total）が 受信停止回数 に到達', 'または 受信タイムアウト 超過で受信処理を終了', '※最後のCRCログ出力後にSUMMARYへ進む'];

  it('行が増えても枠ごと「追加」にせず、変わった文字だけに印を付ける', () => {
    const neu = note(...NEW);
    const d = diffMermaidSvg(note(...OLD), neu);
    expect(d.changes.map((c) => c.kind)).toEqual(['chg']);
    expect(d.newMarks.map(([, k]) => k)).toEqual(['chg']);
    applyTextDiff(d.textPairs, 'new');
    expect([...neu.querySelectorAll('.emr-mm-tins')].map((e) => e.textContent)).toEqual(['CRCログ出力完了', '（processed_total）', '※最後のCRCログ出力後にSUMMARYへ進む']);
    expect(neu.querySelectorAll('.emr-mm-tdel').length).toBe(0);
  });

  it('見え消しでは、消えた文字を取り消し線で新しい図に差し込む（旧 → 新 の順）', () => {
    const neu = note(...NEW);
    const d = diffMermaidSvg(note(...OLD), neu);
    applyTextDiff(d.textPairs, 'new', true);
    const first = neu.querySelectorAll('text')[0];
    expect([...first.children].map((e) => `${e.getAttribute('class')}:${e.textContent}`)).toEqual(['emr-mm-tdel:受信', 'emr-mm-tins:CRCログ出力完了', 'emr-mm-tins:（processed_total）']);
    expect(first.textContent).toBe('受信CRCログ出力完了件数（processed_total）が 受信停止回数 に到達');
  });

  it('消えた行は、次の行の頭（最後の行なら末尾）に差し込む', () => {
    const neu = note('A 行');
    const d = diffMermaidSvg(note('A 行', '消えた 行'), neu);
    applyTextDiff(d.textPairs, 'new', true);
    expect([...neu.querySelectorAll('.emr-mm-tdel')].map((e) => e.textContent)).toEqual(['消えた 行']);
  });

  it('枠の無い文字（メッセージ）は、これまでどおり 1 つずつ対応付ける', () => {
    const msgs = (...ls: string[]) => parseSvg(`<svg>${ls.map((l) => `<text class="messageText">${l}</text>`).join('')}</svg>`)!;
    const d = diffMermaidSvg(msgs('送信', '受信'), msgs('送信', '受信', '終了'));
    expect(d.changes).toEqual([{ kind: 'add', text: '終了', edge: false }]);
  });
});