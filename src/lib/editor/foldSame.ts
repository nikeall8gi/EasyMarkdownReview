/**
 * 左右の差分（MergeView）で、変わっていない行を畳む。
 *
 * @codemirror/merge の collapseUnchanged と同じ決まり（差分の前後に margin 行を残し、minSize 行以上続くところだけ畳む）。
 * ライブラリのものは margin が 0 のとき、差分のすぐ後ろから始まる範囲を畳めず、差分より後ろが全部出てしまう。
 * 差分の終わりと同じ位置に、左右の行をそろえる空白が入っていて重なるため。そこで差分のすぐ後ろから畳むときだけ、
 * 「その行の頭」ではなく「前の行の終わり」から畳む（見た目は同じ）。
 */
import { getChunks, type Chunk } from '@codemirror/merge';
import { type EditorState, type Extension, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { tl } from '../i18n.svelte';

/** 畳む範囲（行番号。両端を含む）。chunks：差分の行の範囲（行番号。to < from は行の無い差分） */
export function sameRanges(chunks: readonly { from: number; to: number }[], lines: number, margin: number, minSize: number): [number, number][] {
  const out: [number, number][] = [];
  let prev = 0;
  for (let i = 0; ; i++) {
    const c = i < chunks.length ? chunks[i] : null;
    const from = i ? prev + 1 + margin : 1;
    const to = c ? c.from - 1 - margin : lines;
    if (to - from + 1 >= Math.max(1, minSize)) out.push([from, to]);
    if (!c) break;
    prev = Math.max(c.to, c.from - 1);
  }
  return out;
}

/** 差分の行の範囲（行番号）。差分の終わりは次の行の頭（改行の後）を指すので、その前の行までにする */
function chunkLines(state: EditorState, chunks: readonly Chunk[], isA: boolean) {
  return chunks.map((c) => {
    const [f, t] = isA ? [c.fromA, c.toA] : [c.fromB, c.toB];
    const from = state.doc.lineAt(f).number;
    // 行の無い差分（反対側だけにある行）
    if (t <= f) return { from, to: from - 1 };
    const end = Math.min(state.doc.length, t);
    let to = state.doc.lineAt(end).number;
    if (end === state.doc.line(to).from && t <= state.doc.length && to > from) to -= 1;
    return { from, to };
  });
}

/** 畳んだ所を開く（値は畳んだ範囲の始まり）・前後に残す行数を決めて畳み直す（null で畳まない） */
const unfold = StateEffect.define<number>({ map: (v, m) => m.mapPos(v) });
const setMargin = StateEffect.define<number | null>();

/** margin：前後に残す行数（null なら畳まない）。差分が変わったら（編集など）畳み直す */
const field = StateField.define<{ deco: DecorationSet; margin: number | null }>({
  create: () => ({ deco: Decoration.none, margin: null }),
  update(v, tr) {
    let { deco, margin } = v;
    deco = deco.map(tr.changes);
    let rebuild = false;
    for (const e of tr.effects) {
      if (e.is(setMargin)) {
        margin = e.value;
        rebuild = true;
      } else if (e.is(unfold)) deco = deco.update({ filter: (f) => f !== e.value });
    }
    if (!rebuild && margin !== null && getChunks(tr.state)?.chunks !== getChunks(tr.startState)?.chunks) rebuild = true;
    if (rebuild) deco = margin === null ? Decoration.none : build(tr.state, margin, Math.max(4, margin * 2 + 1));
    return deco === v.deco && margin === v.margin ? v : { deco, margin };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

/** 押したときに一緒に開く反対側 */
const pair = new WeakMap<EditorView, () => EditorView | undefined>();

/** 畳んだ範囲の始まりの並び */
function starts(view: EditorView): number[] {
  const out: number[] = [];
  view.state.field(field, false)?.deco.between(0, view.state.doc.length, (f) => void out.push(f));
  return out;
}

class SameWidget extends WidgetType {
  constructor(readonly lines: number) {
    super();
  }
  eq(o: SameWidget) {
    return o.lines === this.lines;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div');
    el.role = 'button';
    el.className = 'cm-collapsedLines';
    el.textContent = tl('⋯ 変更のない {fold} 行（押すと表示）⋯', { fold: this.lines.toLocaleString('ja-JP') });
    el.addEventListener('click', (e) => {
      const pos = view.posAtDOM(e.target as Node);
      const list = starts(view);
      // 押した所を含む畳みの始まり（posAtDOM は畳みの始まりか終わりを返す）
      let idx = -1;
      view.state.field(field).deco.between(pos, pos, (f) => void (idx = list.indexOf(f)));
      if (idx < 0) return;
      view.dispatch({ effects: unfold.of(list[idx]) });
      // 反対側も、同じ番目の畳みを開く（左右の畳みは同じ数・同じ順に並ぶ）
      const other = pair.get(view)?.();
      const os = other ? starts(other) : [];
      if (other && os.length === list.length) other.dispatch({ effects: unfold.of(os[idx]) });
    });
    return el;
  }
  ignoreEvent(e: Event) {
    return e instanceof MouseEvent;
  }
  get estimatedHeight() {
    return 27;
  }
}

function build(state: EditorState, margin: number, minSize: number): DecorationSet {
  const got = getChunks(state);
  if (!got) return Decoration.none;
  const b = new RangeSetBuilder<Decoration>();
  const doc = state.doc;
  for (const [from, to] of sameRanges(chunkLines(state, got.chunks, got.side === 'a'), doc.lines, margin, minSize)) {
    // 差分のすぐ後ろから畳むときは、前の行の終わりから（行の頭からだと、行をそろえる空白と重なって描けない）
    const afterChunk = from > 1 && got.chunks.some((c) => doc.lineAt(Math.min(doc.length, got.side === 'a' ? c.toA : c.toB)).number === from);
    const start = afterChunk ? doc.line(from - 1).to : doc.line(from).from;
    b.add(start, doc.line(to).to, Decoration.replace({ widget: new SameWidget(to - from + 1), block: true }));
  }
  return b.finish();
}

/** 畳む機能（MergeView の両側の extensions に入れる） */
export const foldSame: Extension = field;

/**
 * 前後に margin 行を残して畳む（null なら畳まない）。差分が変わると自動で畳み直す。
 * other：反対側（押したときに一緒に開く）
 */
export function refold(view: EditorView, margin: number | null, other?: () => EditorView | undefined) {
  if (other) pair.set(view, other);
  view.dispatch({ effects: setMargin.of(margin) });
}
