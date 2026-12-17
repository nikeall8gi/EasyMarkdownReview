/**
 * コード差分（CodeMirror の MergeView の新しい側）に、コミットメッセージを出す。
 * - 変わった塊の上：その塊の行を変えたコミット（VSCode の CodeLens のように）
 * - カーソルのある行の行末：その行を変えたコミット（GitLens のように）
 * 行ごとのコミットは setNotes で渡す（commitNotes.ts の blameNotes）。範囲より前からある行には何も出さない
 */
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { getChunks } from '@codemirror/merge';
import { blockText, commitsOfLines, noteText, noteTitle, type BlameNotes } from '../commitNotes';

/** 行ごとのコミットを渡す（null で消す） */
export const setNotes = StateEffect.define<BlameNotes | null>();

const notesField = StateField.define<BlameNotes | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setNotes)) v = e.value;
    return v;
  },
});

class NoteWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly tip: string,
    readonly block: boolean,
  ) {
    super();
  }
  eq(o: NoteWidget) {
    return o.text === this.text && o.tip === this.tip && o.block === this.block;
  }
  toDOM() {
    const e = document.createElement(this.block ? 'div' : 'span');
    e.className = this.block ? 'cm-commitLens' : 'cm-commitNote';
    e.textContent = this.text;
    e.title = this.tip;
    e.setAttribute('aria-hidden', 'true');
    return e;
  }
  ignoreEvent() {
    return false;
  }
}

/** 変わった塊の上に置く見出し */
function lensDeco(state: EditorState): DecorationSet {
  const n = state.field(notesField, false);
  const ch = getChunks(state);
  if (!n || !ch || ch.side !== 'b') return Decoration.none;
  const doc = state.doc;
  const out = [];
  for (const c of ch.chunks) {
    if (c.toB <= c.fromB) continue;
    const first = doc.lineAt(Math.min(c.fromB, doc.length));
    const last = doc.lineAt(Math.min(Math.max(c.fromB, c.toB - 1), doc.length));
    const list = commitsOfLines(n, first.number, last.number);
    if (!list.length) continue;
    const tip = list.map(noteTitle).join('\n\n');
    out.push(Decoration.widget({ widget: new NoteWidget(blockText(list), tip, true), block: true, side: -1 }).range(first.from));
  }
  return Decoration.set(out, true);
}

const lensField = StateField.define<DecorationSet>({
  create: (s) => lensDeco(s),
  update(deco, tr) {
    const same = tr.state.field(notesField, false) === tr.startState.field(notesField, false) && getChunks(tr.state)?.chunks === getChunks(tr.startState)?.chunks;
    if (same && !tr.docChanged) return deco;
    return lensDeco(tr.state);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** カーソルのある行の行末 */
function cursorDeco(state: EditorState): DecorationSet {
  const n = state.field(notesField, false);
  if (!n) return Decoration.none;
  const line = state.doc.lineAt(state.selection.main.head);
  const i = n.lines[line.number - 1];
  const c = i !== undefined && i >= 0 ? n.commits[i] : null;
  if (!c) return Decoration.none;
  return Decoration.set([Decoration.widget({ widget: new NoteWidget(noteText(c), noteTitle(c), false), side: 1 }).range(line.to)]);
}

const cursorNote = ViewPlugin.fromClass(
  class {
    deco: DecorationSet;
    constructor(v: EditorView) {
      this.deco = cursorDeco(v.state);
    }
    update(u: ViewUpdate) {
      if (u.selectionSet || u.docChanged || u.state.field(notesField, false) !== u.startState.field(notesField, false)) this.deco = cursorDeco(u.state);
    }
  },
  { decorations: (v) => v.deco },
);

/** 新しい側の編集画面に付ける */
export function commitLens(): Extension {
  return [notesField, lensField, cursorNote];
}
