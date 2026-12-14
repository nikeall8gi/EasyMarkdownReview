/**
 * 複数行・矩形選択でのインデント操作。
 * - Alt＋ドラッグで矩形選択（各行にカーソル）
 * - Tab：選択があれば行の先頭を 1 段下げる。カーソルだけなら各カーソルにタブを入れる
 * - Shift＋Tab：行の先頭を 1 段戻す
 * 読み取り専用のときは何もせず、Tab はフォーカス移動に使われる。
 */
import { EditorState, EditorSelection, type Extension } from '@codemirror/state';
import { keymap, rectangularSelection, crosshairCursor, type EditorView } from '@codemirror/view';
import { indentMore, indentLess } from '@codemirror/commands';

/** Tab：選択があれば行インデント、カーソルだけなら各カーソル位置にタブ */
export function tabIndent(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  if (state.selection.ranges.some((r) => !r.empty)) return indentMore(view);
  view.dispatch(
    state.update(state.changeByRange((r) => ({ changes: { from: r.from, insert: '\t' }, range: EditorSelection.cursor(r.from + 1) })), {
      scrollIntoView: true,
      userEvent: 'input',
    }),
  );
  return true;
}

/** Shift＋Tab：行の先頭を 1 段戻す */
export function tabOutdent(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  return indentLess(view);
}

/** 編集エディタに足す拡張（矩形選択・複数カーソル・Tab インデント） */
export function indentExtensions(): Extension[] {
  return [
    EditorState.allowMultipleSelections.of(true),
    rectangularSelection(),
    crosshairCursor(),
    keymap.of([{ key: 'Tab', run: tabIndent, shift: tabOutdent }]),
  ];
}
