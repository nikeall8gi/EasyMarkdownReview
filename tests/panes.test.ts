import { describe, expect, it } from 'vitest';
import { CENTER_MIN, dragWidth, placePanes, type PaneInput } from '../src/lib/panes';

const base: PaneInput = { width: 1480, left: { show: true, width: 260 }, right: { show: true, width: 320 }, peek: null, doc: true };

describe('左右のパネルの置き方', () => {
  it('広いときは両方を並べる', () => {
    expect(placePanes(base)).toEqual({ left: { dock: true, on: true }, right: { dock: true, on: true } });
  });
  it('狭くしていくと、コメント一覧 → フォルダツリーの順にたたむ（中央はいつも決めた幅を残す）', () => {
    for (let width = 500; width <= 1600; width += 10) {
      const p = placePanes({ ...base, width });
      const center = width - (p.left.on && p.left.dock ? 260 : 0) - (p.right.on && p.right.dock ? 320 : 0);
      if (width >= CENTER_MIN) expect(center).toBeGreaterThanOrEqual(CENTER_MIN);
    }
    // ウィンドウの一番小さい幅
    expect(placePanes({ ...base, width: 900 })).toEqual({ left: { dock: true, on: true }, right: { dock: false, on: false } });
  });
  it('たたまれたパネルは、開いたときだけ重ねて出す', () => {
    expect(placePanes({ ...base, width: 900, peek: 'right' }).right).toEqual({ dock: false, on: true });
    // フォルダツリーを閉じれば、コメント一覧を並べて置ける
    expect(placePanes({ ...base, width: 900, left: { show: false, width: 260 } }).right).toEqual({ dock: true, on: true });
  });
  it('コメントを使わない画面（GitLab・フォルダ比較）では、コメント一覧を出さない', () => {
    expect(placePanes({ ...base, doc: false }).right.on).toBe(false);
  });
  it('境目のドラッグは、中央が狭くなりすぎないところで止まる', () => {
    expect(dragWidth('left', 900, 1480, 320)).toBe(600);
    expect(dragWidth('left', 500, 1200, 320)).toBe(320);
    expect(dragWidth('right', 50, 1480, 260)).toBe(200);
  });
});
