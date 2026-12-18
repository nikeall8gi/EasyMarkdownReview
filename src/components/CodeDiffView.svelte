<script lang="ts">
  /**
   * 読み取り専用の、軽いテキスト（コード）差分。左右に並べ、変わらない所は畳む。
   * GitLab のマージリクエストの変更ファイルのプレビューで使う。
   */
  import { onDestroy, onMount, untrack } from 'svelte';
  import { MergeView, getChunks, goToNextChunk, goToPreviousChunk } from '@codemirror/merge';
  import { Compartment, EditorState, type Extension } from '@codemirror/state';
  import { EditorView, highlightActiveLine, highlightActiveLineGutter, lineNumbers } from '@codemirror/view';
  import { highlightFor, initialLanguage, languageFor } from '../lib/editor/langFor';
  import { foldSame, refold } from '../lib/editor/foldSame';
  import { app, type ViewController } from '../lib/state/app.svelte';
  import { commitLens, commitLensOld, sendLens, sendNotes, setLensOpts } from '../lib/editor/commitLens';
  import { lensOpts, type SideNotes } from '../lib/commitNotes';
  import { syncOtherCursor } from '../lib/editor/pairLine';

  interface Doc {
    text: string;
    path: string;
  }
  /** whole：変わっていない行も畳まずに全体を出す（畳むときの前後の行数は設定「Diff コンテキストの行数」） */
  /** register：差分の移動（Alt+↓ など）を受け付ける操作を親へ渡す */
  /** notes：左右の行ごとのコミット（変わった塊の上とカーソルのある行に、コミットメッセージを出す。左は塊の上だけ） */
  /** onBuilt：作り直したあと（次のファイルへ進んだとき、最初の差分を出すのに使う） */
  let { left, right, whole = false, register, notes = null, onBuilt }: { left: Doc; right: Doc; whole?: boolean; register?: (c: ViewController | null) => void; notes?: SideNotes | null; onBuilt?: () => void } = $props();
  /** 差分の移動で動いたか（作り直すと戻す。開いたままのカーソルは「最後の差分にいる」とみなさない） */
  let moved = false;

  /** 新しい側（右）で、次・前の差分へカーソルを移して画面に出す */
  function jump(dir: 1 | -1, from?: 'start' | 'end') {
    const v = mv?.b;
    if (!v) return;
    if (from) v.dispatch({ selection: { anchor: from === 'start' ? 0 : v.state.doc.length } });
    const went = (dir > 0 ? goToNextChunk : goToPreviousChunk)({ state: v.state, dispatch: (tr) => v.dispatch(tr) });
    // 塊が 1 つだけで、カーソルがその中にあると動かない：最初・最後へのときは、その塊の始めを出す
    const only = getChunks(v.state)?.chunks;
    if (!went && from && only?.length === 1) v.dispatch({ selection: { anchor: only[0].fromB }, effects: EditorView.scrollIntoView(only[0].fromB, { y: 'center' }) });
    moved = true;
  }
  /** 最後の塊にいるか（塊が無いときも true） */
  function atEnd(): boolean {
    const v = mv?.b;
    const list = v ? getChunks(v.state)?.chunks : null;
    if (!v || !list?.length) return true;
    return moved && v.state.selection.main.head >= list[list.length - 1].fromB;
  }
  /** 最初の塊か、それより前にいるか（塊が無いときも true。前の差分へ移ると最後の塊へ回ってしまう位置） */
  function atStart(): boolean {
    const v = mv?.b;
    const list = v ? getChunks(v.state)?.chunks : null;
    if (!v || !list?.length) return true;
    return v.state.selection.main.head <= list[0].toB;
  }
  onMount(() =>
    register?.({
      next: () => jump(1),
      prev: () => jump(-1),
      first: () => jump(1, 'start'),
      last: () => jump(-1, 'end'),
      current: () => mv?.b.dispatch({ effects: EditorView.scrollIntoView(mv.b.state.selection.main.head, { y: 'center' }) }),
      atEnd,
      atStart,
    }),
  );

  let host: HTMLDivElement;
  let mv: MergeView | null = null;

  const langComp = new Compartment();
  const hlComp = new Compartment();

  function exts(path: string, side: 'a' | 'b') {
    const lang = initialLanguage(path, app.settings.syntaxMap);
    return [
      // コミットメッセージ：左にも変わった塊の上の見出しを出す（左右で行がずれない）
      side === 'b' ? commitLens(lensOpts()) : commitLensOld(() => mv?.b.state, lensOpts()),
      lineNumbers(),
      // カーソルのある行（テキスト比較と同じく、行と行番号の背景を変える）
      highlightActiveLineGutter(),
      highlightActiveLine(),
      // 片側でカーソルを動かしたら、反対側も対応する行へ（テキスト比較と同じく、左右で同じ行に色が付く）
      EditorView.updateListener.of((u) => {
        if (mv && u.selectionSet && !u.docChanged && u.transactions.some((t) => t.isUserEvent('select'))) syncOtherCursor(mv, u.view);
      }),
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      app.settings.wordWrap ? EditorView.lineWrapping : [],
      langComp.of(lang),
      hlComp.of(highlightFor(app.settings.syntaxHighlight, lang)),
      foldSame,
    ];
  }

  function setLang(view: EditorView, lang: Extension) {
    view.dispatch({ effects: [langComp.reconfigure(lang), hlComp.reconfigure(highlightFor(app.settings.syntaxHighlight, lang))] });
  }

  function build() {
    mv?.destroy();
    mv = new MergeView({
      a: { doc: left.text, extensions: exts(left.path, 'a') },
      b: { doc: right.text, extensions: exts(right.path, 'b') },
      parent: host,
      highlightChanges: app.settings.inlineDiff,
      gutter: true,
    });
    const built = mv;
    if (notes) sendNotes(built, notes);
    // 同じ行を畳む。前後に残す行数は、テキスト比較と同じく設定「Diff コンテキストの行数」（0 なら変わった行だけ）
    if (!whole) {
      refold(built.a, app.settings.diffContext, () => built.b);
      refold(built.b, app.settings.diffContext, () => built.a);
    }
    void languageFor(left.path, app.settings.syntaxMap).then((l) => mv === built && setLang(built.a, l));
    void languageFor(right.path, app.settings.syntaxMap).then((l) => mv === built && setLang(built.b, l));
    moved = false;
    onBuilt?.();
  }

  $effect(() => {
    void left;
    void right;
    void app.settings.wordWrap;
    void app.settings.syntaxHighlight;
    void app.settings.inlineDiff;
    void app.settings.syntaxMap;
    void app.settings.diffContext;
    void whole;
    if (host) untrack(build);
  });

  // コミットメッセージは、中身を作り直さずに差し替える
  $effect(() => {
    const n = notes;
    untrack(() => sendNotes(mv, n));
  });
  // 設定［GitLens］の切り替え
  $effect(() => {
    const o = lensOpts();
    untrack(() => sendLens(mv, setLensOpts.of(o)));
  });

  onDestroy(() => {
    register?.(null);
    mv?.destroy();
    mv = null;
  });
</script>

<div class="cdv" bind:this={host} style="--code-size: {(app.settings.codeFontSize * app.codeZoom) / 100}px"></div>

<style>
  .cdv {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--bg1);
  }
  .cdv :global(.cm-mergeView) {
    height: 100%;
    overflow-y: auto;
  }
  .cdv :global(.cm-editor) {
    font-size: var(--code-size);
    background: var(--bg1);
    color: var(--fg1);
  }
  .cdv :global(.cm-scroller) {
    font-family: var(--code-font);
    line-height: 1.55;
  }
  .cdv :global(.cm-gutters) {
    background: var(--bg2);
    color: var(--fg4);
    border-right: 1px solid var(--stroke2);
  }
  .cdv :global(.cm-merge-a) {
    border-right: 2px solid var(--stroke1);
  }
  /* カーソルのある行（テキスト比較と同じ色） */
  .cdv :global(.cm-activeLine) {
    background: color-mix(in srgb, var(--brand-fg) 6%, transparent);
  }
  .cdv :global(.cm-activeLineGutter) {
    background: color-mix(in srgb, var(--brand-fg) 10%, transparent);
    color: var(--fg1);
  }
  /* テキスト比較と同じ配色：差分=黄 */
  .cdv :global(.cm-changedLine) {
    background: var(--diff-line) !important;
  }
  .cdv :global(.cm-changedText) {
    background: var(--diff-text) !important;
    border-radius: 2px;
  }
  .cdv :global(.cm-mergeSpacer) {
    background: var(--diff-empty) !important;
  }
  .cdv :global(.cm-changedLineGutter) {
    background: #e8b400 !important;
  }
  .cdv :global(.cm-deletedLineGutter) {
    background: var(--chg) !important;
  }
  .cdv :global(.cm-collapsedLines) {
    background: var(--bg3);
    color: var(--fg3);
  }
</style>
