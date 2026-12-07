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
