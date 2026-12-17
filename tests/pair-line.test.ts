// @vitest-environment jsdom
// 左右に並べた差分で、カーソル行をそろえる（テキスト比較と MR プレビューのコード）
import { describe, expect, it } from 'vitest';
import { MergeView } from '@codemirror/merge';
import { mapLine, syncOtherCursor } from '../src/lib/editor/pairLine';

const make = () => new MergeView({ a: { doc: 'a\nb\nc\nd\n' }, b: { doc: 'a\nX\nY\nb\nc\nd\n' }, parent: document.body });
const lineOf = (v: MergeView['a']) => v.state.doc.lineAt(v.state.selection.main.head).number;

describe('左右のカーソル行', () => {
  it('足した行より後ろは、行の数だけずらして対応させる', () => {
    const mv = make();
    expect(mapLine(mv, mv.a, 3)).toBe(5);
    expect(mapLine(mv, mv.b, 5)).toBe(3);
    expect(mapLine(mv, mv.a, 1)).toBe(1);
    mv.destroy();
  });
  it('片側のカーソルを動かすと、反対側も対応する行へ動く', () => {
    const mv = make();
    mv.b.dispatch({ selection: { anchor: mv.b.state.doc.line(5).from } });
    syncOtherCursor(mv, mv.b);
    expect(lineOf(mv.a)).toBe(3);
    mv.a.dispatch({ selection: { anchor: mv.a.state.doc.line(4).from } });
    syncOtherCursor(mv, mv.a);
    expect(lineOf(mv.b)).toBe(6);
    mv.destroy();
  });
});
