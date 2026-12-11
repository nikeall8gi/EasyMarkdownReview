import { describe, expect, it } from 'vitest';
import { EtaEstimator, formatCount, formatRemaining, LIST_STAGE, ratioOf } from '../src/lib/progress';

describe('大量取得の進み具合', () => {
  it('件数と割合を出す（全体が分からなければ件数だけ）', () => {
    expect(formatCount({ stage: 'x', done: 1234, total: 5600 })).toBe('1,234 / 5,600 件（22%）');
    expect(formatCount({ stage: 'x', done: 1234, total: null })).toBe('1,234 件');
    // Git で一覧を受け取る段階は割合だけ（件数ではない）
    expect(formatCount({ stage: LIST_STAGE, done: 45, total: 100 })).toBe('45%');
    expect(formatCount({ stage: LIST_STAGE, done: 0, total: null })).toBe('');
    expect(ratioOf({ stage: 'x', done: 50, total: 0 })).toBeNull();
    expect(ratioOf({ stage: 'x', done: 120, total: 100 })).toBe(1);
  });

  it('残り時間は速さが落ち着いてから見積もり、段階が変わったら測り直す', () => {
    const e = new EtaEstimator();
    expect(e.update({ stage: 'A', done: 0, total: 1000 }, 0)).toBeNull();
    expect(e.update({ stage: 'A', done: 100, total: 1000 }, 1000)).toBeNull(); // まだ速さが安定しない
    // 2 秒で 200 件 → 残り 800 件は 8 秒
    expect(e.update({ stage: 'A', done: 200, total: 1000 }, 2000)).toBeCloseTo(8);
    expect(e.update({ stage: 'B', done: 10, total: 50 }, 3000)).toBeNull();
    expect(e.update({ stage: 'B', done: 50, total: 50 }, 9000)).toBeNull(); // 終わった
    expect(e.update({ stage: 'B', done: 60, total: null }, 9500)).toBeNull(); // 全体が分からない
  });

  it('残り時間の表示', () => {
    expect(formatRemaining(null)).toBe('');
    expect(formatRemaining(4)).toBe('残りわずか');
    expect(formatRemaining(41)).toBe('残り約 45 秒');
    expect(formatRemaining(130)).toBe('残り約 3 分');
    expect(formatRemaining(3900)).toBe('残り約 1 時間 5 分');
  });
});
