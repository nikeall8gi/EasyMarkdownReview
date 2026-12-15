/** 大きな図の見せ方：開いたときの倍率、本来の幅、シーケンス図の参加者名を上に残す条件 */
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { actorHeads, firstFit, fitAll, fitWidth, headVisible, naturalWidth } from '../src/lib/mermaid/view';

const view = { w: 1200, h: 800 };
const svgOf = (html: string) => new JSDOM(html).window.document.querySelector('svg') as unknown as SVGSVGElement;

describe('［拡大］を開いたときの見せ方', () => {
  it('500 行規模のシーケンス図は、全体ではなく幅に合わせる', () => {
    const nat = { w: 2725, h: 29352 };
    expect(fitAll(nat, view)).toBeLessThan(0.05);
    expect(firstFit(nat, view)).toBe('width');
    expect(fitWidth(nat, view)).toBeCloseTo(1200 / 2725);
  });
  it('読める大きさで収まる図は全体を見せる。幅に合わせるときは小さな図を引き伸ばさない', () => {
    expect(firstFit({ w: 900, h: 1000 }, view)).toBe('all');
    expect(fitWidth({ w: 300, h: 5000 }, view)).toBe(1);
  });
});

describe('図の本来の幅', () => {
  it('max-width・width・viewBox の順に調べる', () => {
    expect(naturalWidth(svgOf('<svg width="100%" style="max-width: 1145px;" viewBox="-50 -50 1145 615"></svg>'))).toBe(1145);
    expect(naturalWidth(svgOf('<svg width="640" viewBox="0 0 100 50"></svg>'))).toBe(640);
    expect(naturalWidth(svgOf('<svg width="100%" viewBox="0 0 100 50"></svg>'))).toBe(100);
    expect(naturalWidth(svgOf('<svg width="100%"></svg>'))).toBeNull();
  });
});

describe('シーケンス図の参加者名', () => {
  it('名前の箱が画面の上に隠れてから、線が終わるまで残す', () => {
    const h = { top: 100, end: 500 };
    expect([50, 100, 101, 499, 500].map((y) => headVisible(h, y))).toEqual([false, false, true, true, false]);
  });
  it('参加者と線の終わりを集める。シーケンス図以外は対象にしない', () => {
    const body = '<line data-et="life-line" data-id="A" y2="474"></line><g data-et="participant" data-id="A"></g>';
    const svg = svgOf(`<svg aria-roledescription="sequence">${body}</svg>`);
    const g = svg.querySelector('g') as unknown as { getBBox: () => object };
    g.getBBox = () => ({ x: 0, y: 34, width: 150, height: 65 });
    expect(actorHeads(svg).map(({ top, height, end }) => ({ top, height, end }))).toEqual([{ top: 34, height: 65, end: 474 }]);
    expect(actorHeads(svgOf(`<svg aria-roledescription="flowchart-v2">${body}</svg>`))).toEqual([]);
  });
});
