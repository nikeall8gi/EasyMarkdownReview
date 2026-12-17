// 複数行・矩形選択での Tab インデント（src/lib/editor/indent.ts）と、左右入れ替えで変更有りにならないこと
import { afterEach, describe, it, expect } from 'vitest';
import { EditorState, EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { indentExtensions, tabIndent, tabOutdent } from '../src/lib/editor/indent';

const views: EditorView[] = [];
function view(doc: string, sel: EditorSelection, readOnly = false) {
  const v = new EditorView({ state: EditorState.create({ doc, selection: sel, extensions: [indentExtensions(), EditorState.readOnly.of(readOnly)] }) });
  views.push(v);
  return v;
}
// テストの後で CodeMirror が jsdom にない機能（getClientRects）を呼ばないよう、作ったエディタを閉じる
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
});

describe('Tab でのインデント', () => {
  it('複数行を選んで Tab：各行の先頭を下げ、Shift+Tab で戻す', () => {
    const v = view('a\nb\nc', EditorSelection.single(0, 3));
    expect(tabIndent(v)).toBe(true);
    expect(v.state.doc.toString()).toBe('  a\n  b\nc');
    expect(tabOutdent(v)).toBe(true);
    expect(v.state.doc.toString()).toBe('a\nb\nc');
  });

  it('矩形選択（各行に範囲）で Tab：選んだ行をすべて下げる', () => {
    const v = view('ab\ncd\nef', EditorSelection.create([EditorSelection.range(1, 2), EditorSelection.range(4, 5), EditorSelection.range(7, 8)]));
    tabIndent(v);
    expect(v.state.doc.toString()).toBe('  ab\n  cd\n  ef');
    expect(v.state.selection.ranges).toHaveLength(3);
  });

  it('カーソルだけ（矩形選択の幅 0 も）なら、各カーソルにタブを入れる', () => {
    const v = view('ab\ncd', EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(4)]));
    tabIndent(v);
    expect(v.state.doc.toString()).toBe('a\tb\nc\td');
  });

  it('読み取り専用では何もしない（Tab はフォーカス移動に使う）', () => {
    const v = view('a\nb', EditorSelection.single(0, 3), true);
    expect(tabIndent(v)).toBe(false);
    expect(tabOutdent(v)).toBe(false);
    expect(v.state.doc.toString()).toBe('a\nb');
  });
});

describe('左右入れ替え', () => {
  const src = import.meta.glob('../src/components/TextDiffView.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('エディタの内容は、そのエディタを作った文書へ戻す（側の名前で書き戻さない）', () => {
    const s = src['../src/components/TextDiffView.svelte'];
    expect(s).toContain('builtDocs = { left: tab.left, right: tab.right }');
    expect(s).not.toContain("app.setDocText(tab.id, 'left'");
    expect(s).not.toContain('app.setDocText(tab.id, side');
  });
});
