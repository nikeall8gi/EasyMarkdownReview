/**
 * コード差分（CodeMirror の MergeView の新しい側）に、コミットメッセージを出す。
 * - 変わった塊の上：その塊の行を変えたコミット（VSCode の CodeLens のように）
 * - カーソルのある行の行末：その行を変えたコミット（GitLens のように）
 * - カーソルのある行を灰色の枠で囲む（行末の件名がどの行のものか分かるように）
 * 行ごとのコミットは setNotes で渡す（commitNotes.ts の blameNotes）。範囲より前からある行には何も出さない
 * 3 つの表示は setLensOpts で切り替える（設定［GitLens］）
 * 古い側（左）には、同じ塊の古い行を変えたコミットを出す（昔のコミット → 新しいコミットと見比べられる。行もずれない）
 */
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { getChunks } from '@codemirror/merge';
import { blockText, commitsOfLines, noteText, noteTitle, type BlameNotes, type SideNotes } from '../commitNotes';

/** 行ごとのコミットを渡す（null で消す） */
export const setNotes = StateEffect.define<BlameNotes | null>();

const notesField = StateField.define<BlameNotes | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setNotes)) v = e.value;
    return v;
  },
});

/** 出すもの：lens（変わった塊の上）・blame（カーソルのある行の行末）・frame（カーソルのある行の枠） */
export interface LensOpts {
  lens: boolean;
  blame: boolean;
  frame: boolean;
}
const ALL_ON: LensOpts = { lens: true, blame: true, frame: true };
/** 出すものを切り替える */
export const setLensOpts = StateEffect.define<LensOpts>();
const optsField = StateField.define<LensOpts>({
  create: () => ALL_ON,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setLensOpts)) v = e.value;
    return v;
  },
});
const optsOf = (s: EditorState) => s.field(optsField, false) ?? ALL_ON;

/** 塊の上の見出しの高さ（px） */
const LENS_HEIGHT = 20;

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
    // 空きは、件名と同じ高さにする（左右で行がずれない）
    if (!this.text) e.classList.add('cm-commitLensEmpty');
    e.textContent = this.text || ' ';
    e.title = this.tip;
    e.setAttribute('aria-hidden', 'true');
    return e;
  }
  /** 塊の上の見出しの高さ（CSS の .cm-commitLens と同じ）。最初から正しい高さを伝え、左右の空き（MergeView）がずれないようにする */
  get estimatedHeight() {
    return this.block ? LENS_HEIGHT : -1;
  }
  ignoreEvent() {
    return false;
  }
}

/**
 * 変わった塊の上に置く見出し。新しい側の行のコミットがある塊にだけ置く
 * 古い側（newState を渡す）では、同じ塊の古い行を変えたコミットを置く。コミットが分からないときは、
 * 同じ高さの空きを置く（左右で行がずれない）。古い行が無い塊（足しただけ）には置かない（MergeView が右の高さの空きを入れる）
 */
function lensDeco(state: EditorState, newState?: () => EditorState | undefined): DecorationSet {
  const ch = getChunks(state);
  const old = !!newState;
  const ns = old ? newState() : state;
  const n = ns?.field(notesField, false);
  if (!n || !ns || !ch || ch.side !== (old ? 'a' : 'b') || !optsOf(state).lens) return Decoration.none;
  const on = old ? state.field(notesField, false) : null;
  const doc = ns.doc;
  const ad = state.doc;
  const out = [];
  for (const c of ch.chunks) {
    if (c.toB <= c.fromB) continue;
    const first = doc.lineAt(Math.min(c.fromB, doc.length));
    const last = doc.lineAt(Math.min(Math.max(c.fromB, c.toB - 1), doc.length));
    let list = commitsOfLines(n, first.number, last.number);
    if (!list.length) continue;
    let at = first.from;
    if (old) {
      if (c.toA <= c.fromA) continue;
      const fa = ad.lineAt(Math.min(c.fromA, ad.length));
      const la = ad.lineAt(Math.min(Math.max(c.fromA, c.toA - 1), ad.length));
      list = on ? commitsOfLines(on, fa.number, la.number) : [];
      at = fa.from;
    }
    const tip = list.map(noteTitle).join('\n\n');
    out.push(Decoration.widget({ widget: new NoteWidget(blockText(list), tip, true), block: true, side: -1 }).range(at));
  }
  return Decoration.set(out, true);
}

function lensField(newState?: () => EditorState | undefined) {
  return StateField.define<DecorationSet>({
    create: (s) => lensDeco(s, newState),
    update(deco, tr) {
      // 古い側は、新しい側のコミットが届いたときにも作り直す（sendNotes が左右へ送る）
      const same = !tr.effects.some((e) => e.is(setNotes)) && optsOf(tr.state) === optsOf(tr.startState) && getChunks(tr.state)?.chunks === getChunks(tr.startState)?.chunks;
      if (same && !tr.docChanged) return deco;
      return lensDeco(tr.state, newState);
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

const frameLine = Decoration.line({ class: 'cm-cursorFrame' });

/** カーソルのある行：枠と、行末の件名（折り返した行でも、その行の終わりに出す） */
function cursorDeco(state: EditorState): DecorationSet {
  const n = state.field(notesField, false);
  const o = optsOf(state);
  if (!n || (!o.blame && !o.frame)) return Decoration.none;
  const line = state.doc.lineAt(state.selection.main.head);
  const out = [];
  if (o.frame) out.push(frameLine.range(line.from));
  const i = n.lines[line.number - 1];
  const c = i !== undefined && i >= 0 ? n.commits[i] : null;
  if (c && o.blame) out.push(Decoration.widget({ widget: new NoteWidget(noteText(c), noteTitle(c), false), side: 1 }).range(line.to));
  return Decoration.set(out, true);
}

const cursorNote = ViewPlugin.fromClass(
  class {
    deco: DecorationSet;
    constructor(v: EditorView) {
      this.deco = cursorDeco(v.state);
    }
    update(u: ViewUpdate) {
      if (u.selectionSet || u.docChanged || u.state.field(notesField, false) !== u.startState.field(notesField, false) || optsOf(u.state) !== optsOf(u.startState)) this.deco = cursorDeco(u.state);
    }
  },
  { decorations: (v) => v.deco },
);

/** 新しい側の編集画面に付ける */
export function commitLens(opts: LensOpts = ALL_ON): Extension {
  return [notesField, optsField.init(() => opts), lensField(), cursorNote];
}

/**
 * 古い側の編集画面に付ける：変わった塊の上の見出しだけ（行末の件名と枠は出さない）
 * setNotes で古い側の行ごとのコミットを渡す。newState は新しい側の状態を返す（見出しを置く塊を決める）
 */
export function commitLensOld(newState: () => EditorState | undefined, opts: LensOpts = ALL_ON): Extension {
  return [notesField, optsField.init(() => opts), lensField(newState)];
}

/**
 * 見出しの出し入れで高さが変わったので、左右の空き（MergeView）を測り直させる。
 * MergeView は文書を変えない dispatch のたびに「次の描画で測る」予約を入れ、その予約がある間は
 * 高さが変わっても測り直さない（予約のほうも、測る印が無いと何もしない）。そのままだと、右だけにある
 * 見出し（足しただけの塊の上）の高さが左の空きに入らず、その後ろの行が左右でずれる。
 * そこで、予約に「必ず測る」印を付ける（@codemirror/merge の非公開の scheduleMeasure。無ければ何もしない）
 */
function remeasure(mv: object) {
  const m = (mv as { scheduleMeasure?: unknown }).scheduleMeasure;
  if (typeof m === 'function') m.call(mv, true);
}

/** 左右の行ごとのコミットを送る（新しい側を先に。古い側はそれを見て見出しを置く） */
export function sendNotes(mv: { a: EditorView; b: EditorView } | null | undefined, n: SideNotes | null) {
  if (!mv) return;
  mv.b.dispatch({ effects: setNotes.of(n?.b ?? null) });
  mv.a.dispatch({ effects: setNotes.of(n?.a ?? null) });
  remeasure(mv);
}

/** 左右の両方に送る（setLensOpts） */
export function sendLens(mv: { a: EditorView; b: EditorView } | null | undefined, effect: StateEffect<unknown>) {
  if (!mv) return;
  mv.a.dispatch({ effects: effect });
  mv.b.dispatch({ effects: effect });
  remeasure(mv);
}
