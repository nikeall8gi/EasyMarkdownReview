// 左右に並べた差分で、カーソル行をそろえる（テキスト比較と MR プレビューのコードで共通）
import { getChunks, type MergeView } from '@codemirror/merge';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** 差分の行数（chunk の片側が何行目から何行あるか） */
function span(doc: EditorState['doc'], from: number, to: number): { start: number; count: number } {
  const len = doc.length;
  const start = doc.lineAt(Math.min(from, len)).number;
  if (to <= from) return { start, count: 0 };
  const end = doc.lineAt(Math.min(to - 1, len)).number;
  return { start, count: Math.max(0, end - start + 1) };
}

/** view の line 行目に対応する、反対側の行番号 */
export function mapLine(mv: MergeView, view: EditorView, line: number): number {
  const fromA = view === mv.a;
  const src = view.state.doc;
  const dst = (fromA ? mv.b : mv.a).state.doc;
  let delta = 0;
  for (const c of getChunks(mv.b.state)?.chunks ?? []) {
    const a = span(src, fromA ? c.fromA : c.fromB, fromA ? c.toA : c.toB);
    const b = span(dst, fromA ? c.fromB : c.fromA, fromA ? c.toB : c.toA);
    if (line < a.start) break;
    if (line < a.start + a.count) return Math.min(dst.lines, b.count ? b.start + Math.min(line - a.start, b.count - 1) : b.start);
    delta = b.start + b.count - (a.start + a.count);
  }
  return Math.max(1, Math.min(dst.lines, line + delta));
}

/** カーソルを動かした側に合わせて、反対側のカーソルも対応する行へ（左右で違う行が強調されないように） */
export function syncOtherCursor(mv: MergeView, view: EditorView): void {
  const other = view === mv.a ? mv.b : mv.a;
  const target = mapLine(mv, view, view.state.doc.lineAt(view.state.selection.main.head).number);
  const sel = other.state.selection.main;
  if (sel.empty && other.state.doc.lineAt(sel.head).number === target) return;
  other.dispatch({ selection: { anchor: other.state.doc.line(target).from } });
}
