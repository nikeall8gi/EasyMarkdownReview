<script lang="ts">
  /**
   * テキスト比較ビュー（WinMerge のファイル比較に相当）。
   * CodeMirror 6 の MergeView を使用：表示範囲だけを描画するので大きなファイルでも軽い。
   */
  import { foldSame, refold } from '../lib/editor/foldSame';
  import { onMount, onDestroy, untrack } from 'svelte';
  import { MergeView, getChunks, type Chunk } from '@codemirror/merge';
  import {
    EditorView,
    lineNumbers,
    highlightActiveLine,
    highlightActiveLineGutter,
    drawSelection,
    keymap,
    Decoration,
    gutter,
    GutterMarker,
    highlightWhitespace,
    ViewPlugin,
    WidgetType,
    type DecorationSet,
    type ViewUpdate,
  } from '@codemirror/view';
  import { tl } from '../lib/i18n.svelte';
  import { EditorState, Compartment, StateField, StateEffect, RangeSet, RangeSetBuilder, type Extension } from '@codemirror/state';
  import { history, historyKeymap, defaultKeymap, undo, redo } from '@codemirror/commands';
  import {
    search,
    SearchQuery,
    setSearchQuery,
    findNext,
    findPrevious,
    replaceNext,
    replaceAll,
    openSearchPanel,
    closeSearchPanel,
    searchPanelOpen,
  } from '@codemirror/search';
  import { app, dictItem, type CompareTab, type DocState, type FindQuery, type ViewController } from '../lib/state/app.svelte';
  import { chooseDiffConfig } from '../lib/diff/lineDiff';
  import { highlightFor, initialLanguage, languageFor } from '../lib/editor/langFor';
  import { indentExtensions } from '../lib/editor/indent';
  import { mapCommentLines } from '../lib/editor/commentLines';
  import type { CommentAnchor, ReviewComment } from '../lib/types';
  import Icon from './Icon.svelte';
  import { dragSplitX } from '../lib/splitDrag';
  import { commitLens, setLensOpts, setNotes } from '../lib/editor/commitLens';
  import { blameNotes, lensOpts, notesOn, rangeOfPaths, type BlameNotes } from '../lib/commitNotes';

  let { tab }: { tab: CompareTab } = $props();

  let host: HTMLDivElement;

  // ---------------------------------------------------------------- 左右の幅（境界をドラッグで変更）
  /** ドラッグ中の割合（離すまで設定には書かない） */
  let liveSplit = $state<number | null>(null);
  const split = $derived(liveSplit ?? app.settings.textSplitRatio);
  /** 境界つまみの位置（host の左端からの px） */
  let splitX = $state(-1);

  function placeSplit() {
    if (!mv || !host) return (splitX = -1);
    const wrapA = mv.a.dom.parentElement;
    if (!wrapA) return;
    splitX = wrapA.getBoundingClientRect().right - host.getBoundingClientRect().left;
  }

  function startSplit(e: PointerEvent) {
    if (!mv) return;
    const editors = mv.a.dom.parentElement?.parentElement;
    if (!editors) return;
    dragSplitX(
      e,
      () => {
        const r = editors.getBoundingClientRect();
        return { left: r.left, width: r.width };
      },
      (r) => {
        liveSplit = r;
        host.style.setProperty('--ts-l', String(r));
        host.style.setProperty('--ts-r', String(1 - r));
        (host.closest('.ctv') as HTMLElement | null)?.style.setProperty('--ts', String(r));
        placeSplit();
      },
      (r) => {
        app.update('textSplitRatio', r);
        liveSplit = null;
        // 折り返し表示では、幅が変わると左右の行揃えがずれることがあるので作り直す
        if (app.settings.wordWrap) build();
        else scheduleMeasure();
        requestAnimationFrame(placeSplit);
      },
    );
  }

  /** ダブルクリックで半分ずつに戻す */
  function resetSplit() {
    app.update('textSplitRatio', 0.5);
    if (app.settings.wordWrap) build();
    requestAnimationFrame(placeSplit);
  }
  let mv: MergeView | null = null;
  let current = -1;
  let lastFocused: EditorView | null = null;
  let markers = $state<{ top: number; h: number; cur: boolean }[]>([]);
  let viewport = $state({ top: 0, h: 100 });
  let rafId = 0;
  let syncTimer: Record<string, ReturnType<typeof setTimeout>> = {};
  /** 各エディタを作ったときの文書。左右入れ替え・再読み込みの後も、編集内容は元の文書へ戻す */
  let builtDocs: { left: DocState | null; right: DocState | null } = { left: null, right: null };

  /** エディタの内容を、そのエディタを作った文書へ反映する（変わっていなければ何もしない） */
  function flushSide(side: 'left' | 'right', view: EditorView) {
    const d = builtDocs[side];
    if (!d || !app.settings.editMode) return;
    const s = view.state.doc.toString();
    if (s === d.text) return;
    d.text = s;
    d.dirty = s !== d.saved;
  }

  const roComp = new Compartment();
  const wrapComp = new Compartment();
  const wsComp = new Compartment();
  const eolComp = new Compartment();
  const lnComp = new Compartment();
  const hlComp = new Compartment();
  const langComp = new Compartment();
  /** 左右の今の言語（色分けの見た目を選ぶのに使う） */
  let curLang: { left: Extension; right: Extension } = { left: [], right: [] };

  function docName(side: 'left' | 'right'): string {
    const d = tab[side];
    return d?.name || d?.path || '';
  }

  /** 拡張子に合う言語を読み込み、左右に入れる（作り直したあとに届いた古い結果は捨てる） */
  function applyLanguages() {
    const built = mv;
    if (!built) return;
    const map = app.settings.syntaxMap;
    for (const [v, side] of [[built.a, 'left'], [built.b, 'right']] as const) {
      void languageFor(docName(side), map).then((lang) => {
        if (mv !== built || lang === curLang[side]) return;
        curLang[side] = lang;
        v.dispatch({ effects: [langComp.reconfigure(lang), hlComp.reconfigure(highlightFor(app.settings.syntaxHighlight, lang))] });
      });
    }
  }

  // ---------------------------------------------------------------- 改行の表示（表示 → 改行を表示）
  class EolWidget extends WidgetType {
    readonly label: string;
    constructor(label: string) {
      super();
      this.label = label;
    }
    eq(o: EolWidget) {
      return o.label === this.label;
    }
    toDOM() {
      const s = document.createElement('span');
      s.className = 'cm-emr-eol';
      s.textContent = this.label;
      s.setAttribute('aria-hidden', 'true');
      return s;
    }
    ignoreEvent() {
      return true;
    }
  }
  function eolMarks(eol: string): Extension {
    const widget = new EolWidget(eol === 'CRLF' ? '␍␊' : eol === 'CR' ? '␍' : '␊');
    const build = (v: EditorView) => {
      const b = new RangeSetBuilder<Decoration>();
      const doc = v.state.doc;
      for (const { from, to } of v.visibleRanges) {
        let pos = from;
        while (pos <= to) {
          const line = doc.lineAt(pos);
          if (line.number < doc.lines) b.add(line.to, line.to, Decoration.widget({ widget, side: 1 }));
          pos = line.to + 1;
        }
      }
      return b.finish();
    };
    return ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(v: EditorView) {
          this.decorations = build(v);
        }
        update(u: ViewUpdate) {
          if (u.docChanged || u.viewportChanged) this.decorations = build(u.view);
        }
      },
      { decorations: (p) => p.decorations },
    );
  }
  const eolExt = (side: 'left' | 'right'): Extension => (app.settings.showEol ? eolMarks((side === 'left' ? tab.left?.eol : tab.right?.eol) ?? 'LF') : []);

  // ---------------------------------------------------------------- ブックマーク（Ctrl+F2 / F2 / Shift+F2）
  const toggleBm = StateEffect.define<number>();
  const clearBm = StateEffect.define<null>();
  class BmMarker extends GutterMarker {
    toDOM() {
      const s = document.createElement('span');
      s.className = 'cm-emr-bm';
      s.title = tl('ブックマーク（クリックで解除）');
      return s;
    }
  }
  const bmMarker = new BmMarker();
  const bmField = StateField.define<RangeSet<GutterMarker>>({
    create: () => RangeSet.empty,
    update(set, tr) {
      set = set.map(tr.changes);
      for (const e of tr.effects) {
        if (e.is(toggleBm)) {
          const pos = e.value;
          let has = false;
          set.between(pos, pos, (from) => {
            if (from === pos) has = true;
          });
          set = has ? set.update({ filter: (from) => from !== pos }) : set.update({ add: [bmMarker.range(pos)], sort: true });
        } else if (e.is(clearBm)) set = RangeSet.empty;
      }
      return set;
    },
  });
  const bmGutter = gutter({
    class: 'cm-emr-bmgutter',
    markers: (v) => v.state.field(bmField),
    initialSpacer: () => bmMarker,
    domEventHandlers: {
      mousedown(view, line) {
        view.dispatch({ effects: toggleBm.of(line.from) });
        bmToast(view, view.state.doc.lineAt(line.from).number);
        return true;
      },
    },
  });
  const bmLineDeco = EditorView.decorations.compute([bmField], (state) => {
    const b = new RangeSetBuilder<Decoration>();
    for (const it = state.field(bmField).iter(); it.value; it.next()) b.add(it.from, it.from, Decoration.line({ class: 'cm-emr-bmline' }));
    return b.finish();
  });
  function bookmarkLines(v: EditorView): number[] {
    const out: number[] = [];
    for (const it = v.state.field(bmField).iter(); it.value; it.next()) out.push(v.state.doc.lineAt(it.from).number);
    return out;
  }
  /** 付けた・外したことを知らせる（付いたかどうか分かるように） */
  function bmToast(v: EditorView, line: number) {
    const on = bookmarkLines(v).includes(line);
    const side = v === mv?.a ? tl('左') : tl('右');
    app.toast(on ? tl('{side} {line} 行目にブックマークを付けました（F2 で次・Shift+F2 で前へ移動）', { side, line }) : tl('{side} {line} 行目のブックマークを外しました', { side, line }), 'info', 2200);
  }
  function toggleBookmark() {
    const v = lastFocused ?? mv?.b;
    if (!v) return;
    const line = v.state.doc.lineAt(v.state.selection.main.head);
    v.dispatch({ effects: toggleBm.of(line.from) });
    bmToast(v, line.number);
  }
  /** 左右のブックマークを、右（新）の行の順に並べたもの */
  function allBookmarks(): { view: EditorView; side: 'left' | 'right'; line: number; key: number; text: string }[] {
    if (!mv) return [];
    const out: { view: EditorView; side: 'left' | 'right'; line: number; key: number; text: string }[] = [];
    for (const [view, side] of [[mv.a, 'left'], [mv.b, 'right']] as const) {
      for (const line of bookmarkLines(view)) {
        const key = side === 'right' ? line : mapLine(view, line);
        out.push({ view, side, line, key: key + (side === 'left' ? -0.5 : 0), text: view.state.doc.line(line).text.trim().slice(0, 60) });
      }
    }
    return out.sort((x, y) => x.key - y.key);
  }
  function gotoBookmark(view: EditorView, line: number) {
    const pos = view.state.doc.line(Math.min(line, view.state.doc.lines)).from;
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    view.focus();
    lastFocused = view;
    syncOtherCursor(view);
  }
  /** 次・前のブックマークへ（左右どちらに付けたものも、行の順にたどる） */
  function nextBookmark(dir: 1 | -1) {
    const v = lastFocused ?? mv?.b;
    if (!v || !mv) return;
    const list = allBookmarks();
    if (!list.length) return app.toast(tl('ブックマークはありません（行番号の左をクリック、または Ctrl+F2 で付けます）'), 'info', 2600);
    const curLine = v.state.doc.lineAt(v.state.selection.main.head).number;
    const cur = (v === mv.b ? curLine : mapLine(v, curLine)) + (v === mv.a ? -0.5 : 0);
    const n = dir > 0 ? (list.find((b) => b.key > cur) ?? list[0]) : ([...list].reverse().find((b) => b.key < cur) ?? list[list.length - 1]);
    gotoBookmark(n.view, n.line);
  }

  // ---------------------------------------------------------------- 左右の対応する行（カーソル行をそろえる）
  /** 差分の行数（chunk の片側が何行目から何行あるか） */
  function span(doc: EditorState['doc'], from: number, to: number): { start: number; count: number } {
    const len = doc.length;
    const start = doc.lineAt(Math.min(from, len)).number;
    if (to <= from) return { start, count: 0 };
    const end = doc.lineAt(Math.min(to - 1, len)).number;
    return { start, count: Math.max(0, end - start + 1) };
  }
  /** view の line 行目に対応する、反対側の行番号 */
  function mapLine(view: EditorView, line: number): number {
    if (!mv) return line;
    const fromA = view === mv.a;
    const src = view.state.doc;
    const dst = (fromA ? mv.b : mv.a).state.doc;
    let delta = 0;
    for (const c of chunks()) {
      const a = span(src, fromA ? c.fromA : c.fromB, fromA ? c.toA : c.toB);
      const b = span(dst, fromA ? c.fromB : c.fromA, fromA ? c.toB : c.toA);
      if (line < a.start) break;
      if (line < a.start + a.count) return Math.min(dst.lines, b.count ? b.start + Math.min(line - a.start, b.count - 1) : b.start);
      delta = b.start + b.count - (a.start + a.count);
    }
    return Math.max(1, Math.min(dst.lines, line + delta));
  }
  /** カーソルを動かした側に合わせて、反対側のカーソルも対応する行へ（左右で違う行が強調されないように） */
  function syncOtherCursor(view: EditorView) {
    if (!mv) return;
    const other = view === mv.a ? mv.b : mv.a;
    const target = mapLine(view, view.state.doc.lineAt(view.state.selection.main.head).number);
    const sel = other.state.selection.main;
    if (sel.empty && other.state.doc.lineAt(sel.head).number === target) return;
    other.dispatch({ selection: { anchor: other.state.doc.line(target).from } });
  }

  // ---------------------------------------------------------------- 選択中の差分（赤）
  const setCurrent = StateEffect.define<{ from: number; to: number } | null>();
  const currentField = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(deco, tr) {
      deco = deco.map(tr.changes);
      for (const e of tr.effects) if (e.is(setCurrent)) deco = e.value ? lineDeco(tr.state, e.value.from, e.value.to, 'cm-emr-current') : Decoration.none;
      return deco;
    },
    provide: (f) => EditorView.decorations.from(f),
  });

  function lineDeco(state: EditorState, from: number, to: number, cls: string): DecorationSet {
    if (to <= from) return Decoration.none;
    const b = new RangeSetBuilder<Decoration>();
    const end = Math.min(to - 1, state.doc.length);
    let pos = Math.min(from, state.doc.length);
    while (pos <= end) {
      const line = state.doc.lineAt(pos);
      b.add(line.from, line.from, Decoration.line({ class: cls }));
      if (line.to + 1 > state.doc.length) break;
      pos = line.to + 1;
    }
    return b.finish();
  }

  // ---------------------------------------------------------------- コメントのある行
  const setCommentLines = StateEffect.define<{ line: number; id: string }[]>();
  const commentField = StateField.define<{ line: number; id: string }[]>({
    create: () => [],
    update(v, tr) {
      for (const e of tr.effects) if (e.is(setCommentLines)) return e.value;
      return v;
    },
  });
  class CommentMarker extends GutterMarker {
    toDOM() {
      const s = document.createElement('span');
      s.className = 'cm-emr-cmark';
      s.title = tl('コメントあり');
      return s;
    }
  }
  const cmark = new CommentMarker();
  const commentGutter = gutter({
    class: 'cm-emr-cgutter',
    markers: (view) => {
      const b = new RangeSetBuilder<GutterMarker>();
      const lines = [...new Set(view.state.field(commentField).map((c) => c.line))].sort((x, y) => x - y);
      for (const n of lines) if (n >= 1 && n <= view.state.doc.lines) b.add(view.state.doc.line(n).from, view.state.doc.line(n).from, cmark);
      return b.finish();
    },
    initialSpacer: () => cmark,
    domEventHandlers: {
      mousedown(view, line) {
        const n = view.state.doc.lineAt(line.from).number;
        const hit = view.state.field(commentField).find((c) => c.line === n);
        if (hit) app.selectedCommentId = hit.id;
        return !!hit;
      },
    },
  });
  const commentLineDeco = EditorView.decorations.compute([commentField], (state) => {
    const b = new RangeSetBuilder<Decoration>();
    const lines = [...new Set(state.field(commentField).map((c) => c.line))].sort((x, y) => x - y);
    for (const n of lines) if (n >= 1 && n <= state.doc.lines) b.add(state.doc.line(n).from, state.doc.line(n).from, Decoration.line({ class: 'cm-emr-commented' }));
    return b.finish();
  });

  // ---------------------------------------------------------------- 拡張
  const hiddenPanel = () => {
    const dom = document.createElement('div');
    dom.style.display = 'none';
    return { dom, top: true };
  };

  /** 編集モードでない、またはその側が読み取り専用に指定されている */
  function isReadOnly(side: 'left' | 'right'): boolean {
    return !app.settings.editMode || !!tab.readonly?.[side];
  }

  function sideOf(view: EditorView): 'left' | 'right' {
    return view === mv?.a ? 'left' : 'right';
  }

  function extensions(side: 'left' | 'right'): Extension[] {
    return [
      side === 'right' ? commitLens(lensOpts()) : [],
      lnComp.of(app.settings.showLineNumbers ? lineNumbers() : []),
      bmGutter,
      bmField,
      foldSame,
      bmLineDeco,
      commentGutter,
      highlightActiveLineGutter(),
      highlightActiveLine(),
      drawSelection(),
      history(),
      roComp.of(EditorState.readOnly.of(isReadOnly(side))),
      wrapComp.of(app.settings.wordWrap ? EditorView.lineWrapping : []),
      wsComp.of(app.settings.showWhitespace ? highlightWhitespace() : []),
      eolComp.of(eolExt(side)),
      langComp.of(curLang[side]),
      hlComp.of(highlightFor(app.settings.syntaxHighlight, curLang[side])),
      search({ top: true, createPanel: hiddenPanel }),
      currentField,
      commentField,
      commentLineDeco,
      indentExtensions(),
      keymap.of([...historyKeymap, ...defaultKeymap.filter((k) => !/^(Alt|Shift-Alt|Mod-Alt)-/.test(k.key ?? ''))]),
      EditorView.updateListener.of((u) => {
        if (u.focusChanged && u.view.hasFocus) lastFocused = u.view;
        if (u.docChanged) {
          const view = u.view;
          // 行が増減したら、コメントの行番号も本文に合わせて動かす
          const moved = mapCommentLines(tab.comments, side, u.startState.doc, u.state.doc, u.changes);
          if (moved.length) app.moveCommentLines(tab.id, moved);
          clearTimeout(syncTimer[side]);
          syncTimer[side] = setTimeout(() => flushSide(side, view), 250);
        }
        if (u.selectionSet && u.view.hasFocus && !u.docChanged) {
          syncCurrentFromCursor(u.view);
          syncOtherCursor(u.view);
        }
        if (u.docChanged || u.geometryChanged || u.viewportChanged) scheduleMeasure();
      }),
      EditorView.domEventHandlers({
        contextmenu: (e, view) => {
          e.preventDefault();
          openMenu(e, view);
          return true;
        },
      }),
      EditorView.contentAttributes.of({ spellcheck: 'false', 'aria-label': side === 'left' ? tl('左（旧）') : tl('右（新）') }),
    ];
  }

  function diffConfig() {
    const o = { ignoreWhitespace: app.settings.ignoreWhitespace, ignoreCase: app.settings.ignoreCase, ignoreBlankLines: app.settings.ignoreBlankLines };
    return chooseDiffConfig(o, tab.left?.text.length ?? 0, tab.right?.text.length ?? 0);
  }

  let builtWidth = 0;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let ro: ResizeObserver | null = null;

  function build() {
    const scroll = mv?.dom.scrollTop ?? 0;
    // 作り直してもブックマークを保つ
    const keepBm = mv ? { left: bookmarkLines(mv.a), right: bookmarkLines(mv.b) } : null;
    // 編集中の内容を失わないよう、作り直す前に状態へ反映
    if (mv && app.settings.editMode) {
      for (const k of Object.keys(syncTimer)) clearTimeout(syncTimer[k]);
      flushSide('left', mv.a);
      flushSide('right', mv.b);
    }
    mv?.destroy();
    mv = null;
    builtDocs = { left: null, right: null };
    current = -1;
    builtWidth = host?.clientWidth ?? 0;
    if (!tab.left || !tab.right) return;
    // 幅がほぼ 0（非表示中）のときは作らない：折り返し行の高さ推定が狂い、左右の行揃えが崩れるため
    if (builtWidth < 80) {
      builtWidth = 0;
      return;
    }
    builtDocs = { left: tab.left, right: tab.right };
    curLang = { left: initialLanguage(docName('left'), app.settings.syntaxMap), right: initialLanguage(docName('right'), app.settings.syntaxMap) };
    mv = new MergeView({
      a: { doc: tab.left.text, extensions: extensions('left') },
      b: { doc: tab.right.text, extensions: extensions('right') },
      parent: host,
      highlightChanges: app.settings.inlineDiff,
      gutter: true,
      diffConfig: diffConfig(),
    });
    // 同じ行を畳む（前後に残す行数は「Diff コンテキストの行数」。ライブラリの畳みは 0 行のとき差分の後ろを畳めないので自前）
    const built = mv;
    const margin = app.settings.collapseUnchanged ? app.settings.diffContext : null;
    refold(built.a, margin, () => built.b);
    refold(built.b, margin, () => built.a);
    applyLanguages();
    mv.a.dom.dataset.dropSide = 'left';
    mv.b.dom.dataset.dropSide = 'right';
    mv.dom.addEventListener('scroll', scheduleMeasure, { passive: true });
    mv.dom.scrollTop = scroll;
    lastFocused = mv.b;
    if (keepBm) {
      for (const [v, lines] of [[mv.a, keepBm.left], [mv.b, keepBm.right]] as const) {
        const effects = lines.filter((n) => n <= v.state.doc.lines).map((n) => toggleBm.of(v.state.doc.line(n).from));
        if (effects.length) v.dispatch({ effects });
      }
    }
    applyComments();
    if (notes) mv.b.dispatch({ effects: setNotes.of(notes) });
    updateCounts();
    scheduleMeasure();
  }

  // ---------------------------------------------------------------- コミットメッセージ（GitLab の 2 つの版を比べているときだけ）
  let notes: BlameNotes | null = null;
  $effect(() => {
    const got = rangeOfPaths(tab.left?.path, tab.right?.path);
    void app.settings.commitNotes;
    void app.settings.gitCompare;
    untrack(() => {
      notes = null;
      mv?.b.dispatch({ effects: setNotes.of(null) });
      if (!got || !notesOn()) return;
      void blameNotes(got.range, got.path, got.oldPath !== got.path ? got.oldPath : null).then((n) => {
        if (!n || rangeOfPaths(tab.left?.path, tab.right?.path)?.range.to !== got.range.to) return;
        notes = n;
        mv?.b.dispatch({ effects: setNotes.of(n) });
      });
    });
  });

  // 設定［GitLens］の切り替え
  $effect(() => {
    const o = lensOpts();
    untrack(() => mv?.b.dispatch({ effects: setLensOpts.of(o) }));
  });

  // ---------------------------------------------------------------- 差分ナビゲーション
  function chunks(): readonly Chunk[] {
    return mv ? (getChunks(mv.b.state)?.chunks ?? []) : [];
  }

  function updateCounts() {
    const n = chunks().length;
    if (current >= n) current = n - 1;
    // 受け取った tab は直接書き換えず、アプリの状態を通して変える（Svelte の ownership の警告を出さない）
    if (tab.diffCount !== n || tab.diffIndex !== current) app.patchTab(tab, { diffCount: n, diffIndex: current });
  }

  function goTo(i: number, focus = true) {
    if (!mv) return;
    const list = chunks();
    if (list.length === 0) {
      app.toast(tl('差分はありません'), 'info', 1500);
      return;
    }
    current = Math.max(0, Math.min(list.length - 1, i));
    const c = list[current];
    const aPos = Math.min(c.fromA, mv.a.state.doc.length);
    const bPos = Math.min(c.fromB, mv.b.state.doc.length);
    mv.a.dispatch({ selection: { anchor: aPos }, effects: [setCurrent.of({ from: c.fromA, to: c.toA }), EditorView.scrollIntoView(aPos, { y: 'center' })] });
    mv.b.dispatch({ selection: { anchor: bPos }, effects: [setCurrent.of({ from: c.fromB, to: c.toB }), EditorView.scrollIntoView(bPos, { y: 'center' })] });
    if (focus) (lastFocused ?? mv.b).focus();
    updateCounts();
    scheduleMeasure();
  }

  function cursorChunkIndex(view: EditorView, after: boolean): number {
    const list = chunks();
    const side = sideOf(view);
    const pos = view.state.selection.main.head;
    if (after) return list.findIndex((c) => (side === 'left' ? c.fromA : c.fromB) > pos);
    for (let i = list.length - 1; i >= 0; i--) if ((side === 'left' ? list[i].toA : list[i].toB) <= pos && (side === 'left' ? list[i].fromA : list[i].fromB) < pos) return i;
    return -1;
  }

  function syncCurrentFromCursor(view: EditorView) {
    if (!mv) return;
    const list = chunks();
    const side = sideOf(view);
    const pos = view.state.selection.main.head;
    const idx = list.findIndex((c) => (side === 'left' ? c.fromA <= pos && pos <= Math.max(c.fromA, c.toA - 1) : c.fromB <= pos && pos <= Math.max(c.fromB, c.toB - 1)));
    if (idx >= 0 && idx !== current) {
      current = idx;
      const c = list[idx];
      mv.a.dispatch({ effects: setCurrent.of({ from: c.fromA, to: c.toA }) });
      mv.b.dispatch({ effects: setCurrent.of({ from: c.fromB, to: c.toB }) });
      updateCounts();
      scheduleMeasure();
    }
  }

  function next() {
    const v = lastFocused ?? mv?.b;
    if (!v) return;
    if (current >= 0) return goTo(current + 1 < chunks().length ? current + 1 : current);
    const i = cursorChunkIndex(v, true);
    goTo(i < 0 ? chunks().length - 1 : i);
  }

  function prev() {
    const v = lastFocused ?? mv?.b;
    if (!v) return;
    if (current >= 0) return goTo(Math.max(0, current - 1));
    const i = cursorChunkIndex(v, false);
    goTo(i < 0 ? 0 : i);
  }

  function copyChunk(toRight: boolean, advance: boolean) {
    if (!mv) return;
    if (!app.settings.editMode) {
      app.toast(tl('閲覧専用です。編集するには 設定 → 編集モード を有効にしてください'), 'warning');
      return;
    }
    const list = chunks();
    const c = list[current] ?? list[cursorChunkIndex(lastFocused ?? mv.b, true)];
    if (!c) return;
    if (isReadOnly(toRight ? 'right' : 'left')) {
      app.toast(tl('{p}側は読み取り専用です', { p: toRight ? tl('右') : tl('左') }), 'warning');
      return;
    }
    const [src, dst, sFrom, sTo, dFrom, dTo] = toRight ? [mv.a, mv.b, c.fromA, c.toA, c.fromB, c.toB] : [mv.b, mv.a, c.fromB, c.toB, c.fromA, c.toA];
    let insert = src.state.sliceDoc(sFrom, Math.max(sFrom, sTo - 1));
    if (sFrom !== sTo && dTo <= dst.state.doc.length) insert += src.state.lineBreak;
    dst.dispatch({ changes: { from: dFrom, to: Math.min(dst.state.doc.length, dTo), insert }, userEvent: 'revert' });
    const idx = current;
    requestAnimationFrame(() => {
      updateCounts();
      if (advance && chunks().length) goTo(Math.min(idx, chunks().length - 1));
      else {
        current = -1;
        mv?.a.dispatch({ effects: setCurrent.of(null) });
        mv?.b.dispatch({ effects: setCurrent.of(null) });
        updateCounts();
      }
    });
  }

  // ---------------------------------------------------------------- 検索・置換
  function makeQuery(q: FindQuery, replace = '') {
    return new SearchQuery({ search: q.text, caseSensitive: q.caseSensitive, regexp: q.regexp, wholeWord: q.wholeWord, replace });
  }

  function applyQuery(query: SearchQuery) {
    if (!mv) return;
    for (const v of [mv.a, mv.b]) {
      if (!searchPanelOpen(v.state)) openSearchPanel(v);
      v.dispatch({ effects: setSearchQuery.of(query) });
    }
  }

  function countMatches(view: EditorView, query: SearchQuery) {
    let total = 0;
    let index = 0;
    if (!query.valid) return { index, total };
    const from = view.state.selection.main.from;
    const cur = query.getCursor(view.state) as Iterator<{ from: number; to: number }>;
    for (let r = cur.next(); !r.done; r = cur.next()) {
      total++;
      if (r.value.from === from) index = total;
      if (total >= 9999) break;
    }
    return { index, total };
  }

  // ---------------------------------------------------------------- コメント
  function anchorOf(view: EditorView): CommentAnchor {
    const sel = view.state.selection.main;
    const doc = view.state.doc;
    const l1 = doc.lineAt(sel.from).number;
    let l2 = doc.lineAt(sel.to).number;
    if (!sel.empty && sel.to === doc.line(l2).from && l2 > l1) l2--;
    const quote = sel.empty ? doc.line(l1).text.trim() : view.state.sliceDoc(sel.from, sel.to).trim();
    return { side: sideOf(view), lineStart: l1, lineEnd: Math.max(l1, l2), quote: quote.slice(0, 400), origin: 'text' };
  }

  function openMenu(e: MouseEvent, view: EditorView) {
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    const sel = view.state.selection.main;
    if (pos !== null && (sel.empty || pos < sel.from || pos > sel.to)) view.dispatch({ selection: { anchor: pos } });
    lastFocused = view;
    syncCurrentFromCursor(view);
    const anchor = anchorOf(view);
    const s = view.state.selection.main;
    const edit = app.settings.editMode;
    app.openMenu(e.clientX, e.clientY, [
      { label: tl('コメントを追加（{p} L{lineStart}{p2}）', { p: anchor.side === 'left' ? tl('左') : tl('右'), lineStart: anchor.lineStart, p2: anchor.lineEnd !== anchor.lineStart ? `-${anchor.lineEnd}` : '' }), icon: 'commentAdd', shortcut: 'Ctrl+M', action: () => app.openCommentDialog(tab.id, anchor) },
      { separator: true },
      { label: tl('右へコピー'), icon: 'copyRight', shortcut: 'Alt+→', disabled: !edit, action: () => copyChunk(true, false) },
      { label: tl('左へコピー'), icon: 'copyLeft', shortcut: 'Alt+←', disabled: !edit, action: () => copyChunk(false, false) },
      { separator: true },
      { label: tl('コピー'), icon: 'copy', shortcut: 'Ctrl+C', disabled: s.empty, action: () => navigator.clipboard.writeText(view.state.sliceDoc(s.from, s.to)) },
      dictItem(view.state.sliceDoc(s.from, s.to)),
      { label: tl('すべて選択'), shortcut: 'Ctrl+A', action: () => view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }) },
      { separator: true },
      { label: tl('次の差分'), icon: 'down', shortcut: 'Alt+↓', action: next },
      { label: tl('前の差分'), icon: 'up', shortcut: 'Alt+↑', action: prev },
    ]);
  }

  function applyComments() {
    if (!mv) return;
    const by = (side: 'left' | 'right') =>
      tab.comments
        .filter((c) => c.side === side)
        .flatMap((c) => Array.from({ length: Math.min(50, c.lineEnd - c.lineStart + 1) }, (_, k) => ({ line: c.lineStart + k, id: c.id })));
    mv.a.dispatch({ effects: setCommentLines.of(by('left')) });
    mv.b.dispatch({ effects: setCommentLines.of(by('right')) });
  }

  function reveal(c: ReviewComment) {
    if (!mv) return;
    const view = c.side === 'left' ? mv.a : mv.b;
    const n = Math.min(Math.max(1, c.lineStart), view.state.doc.lines);
    const pos = view.state.doc.line(n).from;
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    view.focus();
  }

  // ---------------------------------------------------------------- 位置ペイン（差分マップ）
  function scheduleMeasure() {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      measure();
    });
  }

  function measure() {
    if (!mv) {
      markers = [];
      return;
    }
    const sc = mv.dom;
    const H = Math.max(1, sc.scrollHeight);
    const base = sc.scrollTop - sc.getBoundingClientRect().top;
    const list = chunks();
    markers = list.map((c, i) => {
      const useA = c.toB <= c.fromB;
      const v = useA ? mv!.a : mv!.b;
      const from = Math.min(useA ? c.fromA : c.fromB, v.state.doc.length);
      const end = Math.min(Math.max(from, (useA ? c.toA : c.toB) - 1), v.state.doc.length);
      const top = v.lineBlockAt(from).top + v.documentTop + base;
      const bottom = v.lineBlockAt(end).bottom + v.documentTop + base;
      return { top: (top / H) * 100, h: Math.max(0.35, ((bottom - top) / H) * 100), cur: i === current };
    });
    viewport = { top: (sc.scrollTop / H) * 100, h: (sc.clientHeight / H) * 100 };
    placeSplit();
    reportCenter();
  }

  // ---------------------------------------------------------------- 下のプレビュー差分ペイン・ポップアップとの連動
  /** 画面中央に表示している左右の行番号を状態へ書き出す（プレビュー差分ペインが追従する） */
  function reportCenter() {
    if (!mv) return;
    const sc = mv.dom;
    const r = sc.getBoundingClientRect();
    const y = r.top + sc.clientHeight / 2;
    const lineAt = (v: EditorView) => {
      const h = Math.max(0, Math.min(v.contentHeight - 1, y - v.documentTop));
      return v.state.doc.lineAt(v.lineBlockAtHeight(h).from).number;
    };
    const next = { left: lineAt(mv.a), right: lineAt(mv.b) };
    if (tab.sync?.left !== next.left || tab.sync?.right !== next.right) app.patchTab(tab, { sync: next });
  }

  /** 指定した側の行が画面中央に来るようにスクロールする */
  function scrollToLine(side: 'left' | 'right' | 'single', line: number) {
    if (!mv) return;
    const v = side === 'left' ? mv.a : mv.b;
    const n = Math.min(Math.max(1, line), v.state.doc.lines);
    const blk = v.lineBlockAt(v.state.doc.line(n).from);
    const sc = mv.dom;
    const top = blk.top + v.documentTop - sc.getBoundingClientRect().top + sc.scrollTop;
    sc.scrollTop = Math.max(0, top + blk.height / 2 - sc.clientHeight / 2);
    scheduleMeasure();
  }

  function onMapClick(e: MouseEvent) {
    if (!mv) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const ratio = (e.clientY - r.top) / r.height;
    mv.dom.scrollTop = ratio * mv.dom.scrollHeight - mv.dom.clientHeight / 2;
  }

  // ---------------------------------------------------------------- ライフサイクル
  let ctl: ViewController | null = null;
  onMount(() => {
    ctl = {
      next,
      prev,
      first: () => goTo(0),
      last: () => goTo(chunks().length - 1),
      current: () => (current >= 0 ? goTo(current) : next()),
      copyToRight: (adv) => copyChunk(true, adv),
      copyToLeft: (adv) => copyChunk(false, adv),
      find(q, dir) {
        if (!mv) return { index: 0, total: 0 };
        const query = makeQuery(q);
        applyQuery(query);
        const v = lastFocused ?? mv.b;
        if (query.valid && q.text) (dir > 0 ? findNext : findPrevious)(v);
        return countMatches(v, query);
      },
      clearFind() {
        if (!mv) return;
        for (const v of [mv.a, mv.b]) if (searchPanelOpen(v.state)) closeSearchPanel(v);
      },
      replace(q, replacement, all) {
        if (!mv) return 0;
        if (!app.settings.editMode) {
          app.toast(tl('閲覧専用のため置換できません（設定 → 編集モード）'), 'warning');
          return 0;
        }
        const query = makeQuery(q, replacement);
        applyQuery(query);
        const v = lastFocused ?? mv.b;
        const before = countMatches(v, query).total;
        if (all) replaceAll(v);
        else replaceNext(v);
        return all ? before : 1;
      },
      goToLine(n) {
        const v = lastFocused ?? mv?.b;
        if (!v) return;
        const line = v.state.doc.line(Math.min(Math.max(1, n), v.state.doc.lines));
        v.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
        v.focus();
      },
      revealComment: reveal,
      revealRange(side, line, from, to) {
        if (!mv) return;
        const view = side === 'left' ? mv.a : mv.b;
        const l = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
        const a = l.from + Math.min(from, l.length);
        view.dispatch({ selection: { anchor: a, head: l.from + Math.min(to, l.length) }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
        view.focus();
      },
      scrollToLine,
      commentAtCursor: () => (mv ? anchorOf(lastFocused ?? mv.b) : null),
      selectAll() {
        const v = lastFocused ?? mv?.b;
        if (!v) return;
        v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } });
        v.focus();
      },
      undo() {
        const v = lastFocused ?? mv?.b;
        if (v && !isReadOnly(sideOf(v))) undo(v);
      },
      redo() {
        const v = lastFocused ?? mv?.b;
        if (v && !isReadOnly(sideOf(v))) redo(v);
      },
      copy() {
        const v = lastFocused ?? mv?.b;
        const s = v?.state.selection.main;
        if (v && s && !s.empty) navigator.clipboard.writeText(v.state.sliceDoc(s.from, s.to)).catch(() => {});
      },
      cut() {
        const v = lastFocused ?? mv?.b;
        const s = v?.state.selection.main;
        if (!v || !s || s.empty || isReadOnly(sideOf(v))) return;
        navigator.clipboard.writeText(v.state.sliceDoc(s.from, s.to)).catch(() => {});
        v.dispatch({ changes: { from: s.from, to: s.to }, userEvent: 'delete.cut' });
      },
      paste() {
        const v = lastFocused ?? mv?.b;
        if (!v || isReadOnly(sideOf(v))) return;
        navigator.clipboard
          .readText()
          .then((t) => v.dispatch(v.state.replaceSelection(t), { userEvent: 'input.paste' }))
          .catch(() => app.toast(tl('クリップボードを読み取れませんでした。本文をクリックして Ctrl+V を押してください'), 'warning'));
      },
      selectDiff() {
        if (!mv) return;
        const v = lastFocused ?? mv.b;
        const list = chunks();
        const c = list[current] ?? list[cursorChunkIndex(v, true)];
        if (!c) return app.toast(tl('差分はありません'), 'info', 1500);
        const left = v === mv.a;
        let from = left ? c.fromA : c.fromB;
        let to = Math.max(from, (left ? c.toA : c.toB) - 1);
        // 行内差異（変わった文字）だけを選ぶ。この側に変わった文字がない（反対側だけの追加など）ときは差分の行全体
        const parts = c.changes.filter((ch) => (left ? ch.toA > ch.fromA : ch.toB > ch.fromB));
        if (parts.length) {
          const base = left ? c.fromA : c.fromB;
          from = base + (left ? parts[0].fromA : parts[0].fromB);
          to = base + (left ? parts[parts.length - 1].toA : parts[parts.length - 1].toB);
        }
        v.dispatch({ selection: { anchor: from, head: Math.min(to, v.state.doc.length) }, effects: EditorView.scrollIntoView(from, { y: 'center' }) });
        v.focus();
      },
      toggleBookmark,
      nextBookmark,
      clearBookmarks() {
        const n = allBookmarks().length;
        mv?.a.dispatch({ effects: clearBm.of(null) });
        mv?.b.dispatch({ effects: clearBm.of(null) });
        app.toast(n ? tl('ブックマークを {n} 件外しました', { n }) : tl('ブックマークはありません'), 'info', 1800);
      },
      bookmarks: () => allBookmarks().map(({ side, line, text }) => ({ side, line, text })),
      gotoBookmark(side, line) {
        if (mv) gotoBookmark(side === 'left' ? mv.a : mv.b, line);
      },
      flushEdits() {
        if (!mv) return;
        for (const k of Object.keys(syncTimer)) clearTimeout(syncTimer[k]);
        flushSide('left', mv.a);
        flushSide('right', mv.b);
      },
    };
    app.controllers.set(tab.id, ctl);
  });

  onMount(() => {
    // 幅が大きく変わったら作り直す（折り返し位置が変わると左右の行揃えがずれることがあるため）
    ro = new ResizeObserver(() => {
      placeSplit();
      const w = host.clientWidth;
      if (Math.abs(w - builtWidth) < 48) return;
      if (builtWidth !== 0 && !app.settings.wordWrap) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (Math.abs(host.clientWidth - builtWidth) >= 48) build();
      }, builtWidth === 0 ? 0 : 250);
    });
    ro.observe(host);
  });

  onDestroy(() => {
    ro?.disconnect();
    clearTimeout(resizeTimer);
    if (app.controllers.get(tab.id) === ctl) app.controllers.delete(tab.id);
    cancelAnimationFrame(rafId);
    for (const k of Object.keys(syncTimer)) clearTimeout(syncTimer[k]);
    // 編集中の内容を確実に状態へ反映
    if (mv && app.settings.editMode) {
      flushSide('left', mv.a);
      flushSide('right', mv.b);
    }
    mv?.destroy();
    mv = null;
  });

  // 再構築が必要な変化（ファイル再読込・差分オプション・折りたたみ）
  $effect(() => {
    void tab.version;
    void tab.left?.path;
    void tab.right?.path;
    void app.settings.ignoreWhitespace;
    void app.settings.ignoreCase;
    void app.settings.ignoreBlankLines;
    void app.settings.collapseUnchanged;
    void app.settings.diffContext;
    void app.settings.inlineDiff;
    untrack(build);
  });

  $effect(() => {
    const ro = { left: isReadOnly('left'), right: isReadOnly('right') };
    untrack(() => {
      mv?.a.dispatch({ effects: roComp.reconfigure(EditorState.readOnly.of(ro.left)) });
      mv?.b.dispatch({ effects: roComp.reconfigure(EditorState.readOnly.of(ro.right)) });
    });
  });

  $effect(() => {
    const ws = app.settings.showWhitespace;
    const ln = app.settings.showLineNumbers;
    const hl = app.settings.syntaxHighlight;
    void app.settings.showEol;
    untrack(() => {
      if (!mv) return;
      for (const [v, side] of [[mv.a, 'left'], [mv.b, 'right']] as const) {
        v.dispatch({
          effects: [
            wsComp.reconfigure(ws ? highlightWhitespace() : []),
            lnComp.reconfigure(ln ? lineNumbers() : []),
            hlComp.reconfigure(highlightFor(hl, curLang[side])),
            eolComp.reconfigure(eolExt(side)),
          ],
        });
      }
      scheduleMeasure();
    });
  });

  // 拡張子の割り当てを変えたら、言語を選び直す
  $effect(() => {
    void app.settings.syntaxMap;
    untrack(applyLanguages);
  });

  $effect(() => {
    const wrap = app.settings.wordWrap;
    untrack(() => mv && [mv.a, mv.b].forEach((v) => v.dispatch({ effects: wrapComp.reconfigure(wrap ? EditorView.lineWrapping : []) })));
  });

  $effect(() => {
    void JSON.stringify(tab.comments.map((c) => [c.side, c.lineStart, c.lineEnd, c.id]));
    untrack(applyComments);
  });

  $effect(() => {
    void app.codeZoom;
    void app.settings.codeFontSize;
    void app.settings.codeFontFamily;
    untrack(() => {
      mv?.a.requestMeasure();
      mv?.b.requestMeasure();
      scheduleMeasure();
    });
  });
</script>

<div class="tdv" style="--code-size: {(app.settings.codeFontSize * app.codeZoom) / 100}px">
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="locpane" class:hidden={!app.settings.showLocationPane} title={tl('差分の位置（クリックで移動）')} onclick={onMapClick} data-tour="locpane">
    {#each markers as m}
      <div class="mk" class:cur={m.cur} style="top:{m.top}%;height:{m.h}%"></div>
    {/each}
    <div class="vp" style="top:{viewport.top}%;height:{viewport.h}%"></div>
  </div>
  <div class="host" bind:this={host} style="--ts-l:{split};--ts-r:{1 - split}">
    {#if splitX > 0}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="emr-vsplit"
        class:active={liveSplit !== null}
        style="left:{splitX}px"
        title={tl('ドラッグで左右の幅を変更（ダブルクリックで半分ずつに戻す）')}
        onpointerdown={startSplit}
        ondblclick={resetSplit}
      ></div>
    {/if}
  </div>
  {#if tab.left && tab.right && tab.diffCount === 0}
    <div class="same card"><Icon name="check" size={16} /> {tl('2 つのファイルは同一です{p}', { p: app.settings.ignoreWhitespace !== 'none' || app.settings.ignoreCase || app.settings.ignoreBlankLines ? tl('（無視設定を適用中）') : '' })}</div>
  {/if}
</div>

<style>
  .tdv {
    position: relative;
    display: flex;
    height: 100%;
    min-height: 0;
    background: var(--bg1);
  }
  .locpane {
    position: relative;
    flex: none;
    width: 14px;
    background: var(--bg3);
    border-right: 1px solid var(--stroke2);
    cursor: pointer;
  }
  .mk {
    position: absolute;
    left: 2px;
    right: 2px;
    min-height: 2px;
    background: #e8b400;
    border-radius: 1px;
  }
  .mk.cur {
    background: var(--chg);
  }
  .vp {
    position: absolute;
    left: 0;
    right: 0;
    border: 1px solid var(--fg3);
    background: color-mix(in srgb, var(--fg3) 12%, transparent);
    pointer-events: none;
  }
  .host {
    flex: 1;
    min-width: 0;
    height: 100%;
    position: relative;
  }
  .same {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    color: var(--success);
    z-index: 5;
  }
  .host :global(.cm-mergeView) {
    height: 100%;
    overflow-y: auto;
  }
  .host :global(.cm-editor) {
    font-size: var(--code-size);
    background: var(--bg1);
    color: var(--fg1);
    user-select: text;
  }
  .host :global(.cm-scroller) {
    font-family: var(--code-font);
    line-height: 1.55;
  }
  .host :global(.cm-gutters) {
    background: var(--bg2);
    color: var(--fg4);
    border-right: 1px solid var(--stroke2);
  }
  .host :global(.cm-mergeViewEditor:first-child) {
    flex-grow: var(--ts-l, 1);
  }
  .host :global(.cm-mergeViewEditor:last-child) {
    flex-grow: var(--ts-r, 1);
  }
  .host :global(.cm-merge-a) {
    border-right: 2px solid var(--stroke1);
  }
  .host :global(.cm-activeLine) {
    background: color-mix(in srgb, var(--brand-fg) 6%, transparent);
  }
  .host :global(.cm-activeLineGutter) {
    background: color-mix(in srgb, var(--brand-fg) 10%, transparent);
    color: var(--fg1);
  }
  .host :global(.cm-cursor) {
    border-left-color: var(--fg1);
  }
  .host :global(.cm-selectionBackground),
  .host :global(.cm-focused .cm-selectionBackground) {
    background: color-mix(in srgb, var(--brand-fg) 28%, transparent) !important;
  }
  /* 選択範囲は文字の後ろに描かれ、差分の行の色（黄・赤）に隠れて見えなくなるので、半透明のまま前に重ねる */
  .host :global(.cm-selectionLayer) {
    z-index: 1 !important;
    pointer-events: none;
  }
  /* WinMerge 相当の配色：差分=黄、選択中の差分=赤 */
  .host :global(.cm-changedLine) {
    background: var(--diff-line) !important;
  }
  .host :global(.cm-changedText) {
    background: var(--diff-text) !important;
    border-radius: 2px;
  }
  .host :global(.cm-line.cm-emr-current) {
    background: var(--diff-cur-line) !important;
  }
  .host :global(.cm-emr-current .cm-changedText) {
    background: var(--diff-cur-text) !important;
  }
  .host :global(.cm-mergeSpacer) {
    background: var(--diff-empty) !important;
  }
  .host :global(.cm-changedLineGutter) {
    background: #e8b400 !important;
  }
  .host :global(.cm-deletedLineGutter) {
    background: var(--chg) !important;
  }
  .host :global(.cm-collapsedLines) {
    background: var(--bg3);
    color: var(--fg3);
    border-top: 1px solid var(--stroke2);
    border-bottom: 1px solid var(--stroke2);
    font-family: var(--ui-font);
    font-size: 12px;
  }
  .host :global(.cm-emr-cgutter) {
    width: 10px;
  }
  .host :global(.cm-emr-cmark) {
    display: block;
    width: 8px;
    height: 8px;
    margin-top: 0.45em;
    border-radius: 50%;
    background: #f2610c;
    cursor: pointer;
  }
  .host :global(.cm-line.cm-emr-commented) {
    box-shadow: inset 3px 0 0 #f2610c;
  }
  .locpane.hidden {
    display: none;
  }
  /* ブックマーク */
  .host :global(.cm-emr-bmgutter) {
    width: 14px;
    cursor: pointer;
  }
  .host :global(.cm-emr-bmgutter .cm-gutterElement:not(:has(.cm-emr-bm)):hover::before) {
    content: '';
    display: block;
    width: 10px;
    height: 12px;
    margin: 0.3em 0 0 2px;
    background: #0f6cbd;
    opacity: 0.3;
    clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%);
  }
  .host :global(.cm-emr-bm) {
    display: block;
    width: 10px;
    height: 12px;
    margin: 0.3em 0 0 2px;
    background: #0f6cbd;
    clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%);
  }
  .host :global(.cm-line.cm-emr-bmline) {
    background-image: linear-gradient(rgba(15, 108, 189, 0.12), rgba(15, 108, 189, 0.12));
  }
  /* 空白・改行の表示 */
  .host :global(.cm-emr-eol) {
    color: var(--fg4);
    font-size: 0.8em;
    margin-left: 2px;
    user-select: none;
  }
  .host :global(.cm-highlightSpace) {
    background-image: radial-gradient(circle at 50% 55%, var(--fg4) 12%, transparent 15%);
  }
  .host :global(.cm-highlightTab) {
    background-image: none;
    position: relative;
  }
  .host :global(.cm-highlightTab::before) {
    content: '→';
    position: absolute;
    left: 0;
    color: var(--fg4);
  }
  .host :global(.cm-searchMatch) {
    background: #ffe17a;
    color: #000;
  }
  .host :global(.cm-searchMatch-selected) {
    background: #ff9c1a;
  }
  .host :global(.cm-panels) {
    display: none;
  }
</style>
