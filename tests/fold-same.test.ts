import { describe, expect, it } from 'vitest';
import { sameRanges } from '../src/lib/editor/foldSame';

describe('同じ行を畳む範囲（Diff コンテキストの行数）', () => {
  // 60 行のうち 31 行目と 46 行目が変わった
  const chunks = [
    { from: 31, to: 31 },
    { from: 46, to: 46 },
  ];

  it('0 行：変わった行だけを残し、差分のすぐ後ろからも畳む', () => {
    expect(sameRanges(chunks, 60, 0, 4)).toEqual([
      [1, 30],
      [32, 45],
      [47, 60],
    ]);
  });

  it('3 行：前後 3 行を残す', () => {
    expect(sameRanges(chunks, 60, 3, 7)).toEqual([
      [1, 27],
      [35, 42],
      [50, 60],
    ]);
  });

  it('続く同じ行が少ないところは畳まない', () => {
    expect(sameRanges([{ from: 10, to: 10 }, { from: 14, to: 14 }], 20, 0, 4)).toEqual([
      [1, 9],
      [15, 20],
    ]);
  });

  it('行の無い差分（反対側だけの行）の後ろも、その位置から数える', () => {
    // 21 行目の前に、反対側だけの行がある
    expect(sameRanges([{ from: 21, to: 20 }], 40, 0, 4)).toEqual([
      [1, 20],
      [21, 40],
    ]);
  });
});
