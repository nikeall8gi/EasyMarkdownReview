<script lang="ts">
  /**
   * 1 ファイルの Markdown ソース表示（プレビュータブの「ソース」「分割」表示）。
   * 既定は閲覧専用。設定で編集モードを有効にした場合のみ編集・置換できる。
   */
  import { onMount, onDestroy, untrack } from 'svelte';
  import { EditorView, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, keymap } from '@codemirror/view';
  import { EditorState, Compartment, type Extension } from '@codemirror/state';
  import { history, historyKeymap, defaultKeymap, undo, redo } from '@codemirror/commands';
  import { search, SearchQuery, setSearchQuery, findNext, findPrevious, replaceNext, replaceAll, openSearchPanel, closeSearchPanel, searchPanelOpen } from '@codemirror/search';
  import { app, dictItem, type PreviewTab, type FindQuery, type ViewController } from '../lib/state/app.svelte';
  import { highlightFor, initialLanguage, languageFor } from '../lib/editor/langFor';
  import { indentExtensions } from '../lib/editor/indent';
  import { mapCommentLines } from '../lib/editor/commentLines';
  import type { CommentAnchor, ReviewComment } from '../lib/types';
  import { tl } from '../lib/i18n.svelte';

  let { tab, register }: { tab: PreviewTab; register: boolean } = $props();

  let host: HTMLDivElement;
  let view: EditorView | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const roComp = new Compartment();
  const wrapComp = new Compartment();
  const langComp = new Compartment();
  const hlComp = new Compartment();
  /** 今の言語（拡張子で選ぶ。Markdown 以外はコードの色分け） */
  let curLang: Extension = [];

  function applyLanguage() {
    const built = view;
    if (!built) return;
    void languageFor(tab.doc.name || tab.doc.path, app.settings.syntaxMap).then((lang) => {
      if (view !== built || lang === curLang) return;
      curLang = lang;
      built.dispatch({ effects: [langComp.reconfigure(lang), hlComp.reconfigure(highlightFor(app.settings.syntaxHighlight, lang))] });
    });
  }

  const hiddenPanel = () => {
    const dom = document.createElement('div');
    dom.style.display = 'none';
    return { dom, top: true };
  };

  function anchorOf(v: EditorView): CommentAnchor {
    const sel = v.state.selection.main;
    const doc = v.state.doc;
    const l1 = doc.lineAt(sel.from).number;
    let l2 = doc.lineAt(sel.to).number;
    if (!sel.empty && sel.to === doc.line(l2).from && l2 > l1) l2--;
    const quote = sel.empty ? doc.line(l1).text.trim() : v.state.sliceDoc(sel.from, sel.to).trim();
    return { side: 'single', lineStart: l1, lineEnd: Math.max(l1, l2), quote: quote.slice(0, 400), origin: 'text' };
  }

  /** 反映待ちの編集を、すぐ文書へ書き出す（保存・タブを閉じる・ウィンドウを閉じる前に呼ばれる） */
  function flushEdits() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    if (view) app.setDocText(tab.id, 'single', view.state.doc.toString());
  }

  let builtVersion = -1;
  function build() {
    builtVersion = tab.version;
    const top = view?.scrollDOM.scrollTop ?? 0;
    view?.destroy();
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: tab.doc.text,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          roComp.of(EditorState.readOnly.of(!app.settings.editMode)),
          wrapComp.of(app.settings.wordWrap ? EditorView.lineWrapping : []),
          langComp.of((curLang = initialLanguage(tab.doc.name || tab.doc.path, app.settings.syntaxMap))),
          hlComp.of(highlightFor(app.settings.syntaxHighlight, curLang)),
          search({ top: true, createPanel: hiddenPanel }),
          indentExtensions(),
          keymap.of([...historyKeymap, ...defaultKeymap.filter((k) => !/^(Alt|Shift-Alt|Mod-Alt)-/.test(k.key ?? ''))]),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            // 行が増減したら、コメントの行番号も本文に合わせて動かす
            const moved = mapCommentLines(tab.comments, 'single', u.startState.doc, u.state.doc, u.changes);
            if (moved.length) app.moveCommentLines(tab.id, moved);
            clearTimeout(timer);
            timer = setTimeout(flushEdits, 300);
          }),
          EditorView.domEventHandlers({
            contextmenu: (e, v) => {
              e.preventDefault();
              const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
              const sel = v.state.selection.main;
              if (pos !== null && (sel.empty || pos < sel.from || pos > sel.to)) v.dispatch({ selection: { anchor: pos } });
              const a = anchorOf(v);
              const s = v.state.selection.main;
              app.openMenu(e.clientX, e.clientY, [
                { label: tl('コメントを追加（L{lineStart}{p}）', { lineStart: a.lineStart, p: a.lineEnd !== a.lineStart ? `-${a.lineEnd}` : '' }), icon: 'commentAdd', shortcut: 'Ctrl+M', action: () => app.openCommentDialog(tab.id, a) },
                { separator: true },
                { label: tl('コピー'), icon: 'copy', shortcut: 'Ctrl+C', disabled: s.empty, action: () => navigator.clipboard.writeText(v.state.sliceDoc(s.from, s.to)) },
                dictItem(v.state.sliceDoc(s.from, s.to)),
                { label: tl('すべて選択'), shortcut: 'Ctrl+A', action: () => v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } }) },
              ]);
              return true;
            },
          }),
          EditorView.contentAttributes.of({ spellcheck: 'false', 'aria-label': tl('Markdown ソース') }),
        ],
      }),
    });
    view.scrollDOM.scrollTop = top;
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });
    applyLanguage();
  }

  // ---------------------------------------------------------------- プレビュー・ポップアップとのスクロール連動
  let suppressUntil = 0;
  let raf = 0;
  /** 画面中央に表示している行を状態へ書き出す（分割表示のプレビューとポップアップが追従する） */
  function onScroll() {
    if (performance.now() < suppressUntil || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!view) return;
      const sc = view.scrollDOM;
      const y = sc.getBoundingClientRect().top + sc.clientHeight / 2;
      const h = Math.max(0, Math.min(view.contentHeight - 1, y - view.documentTop));
      const n = view.state.doc.lineAt(view.lineBlockAtHeight(h).from).number;
      if (tab.sync?.left !== n) tab.sync = { left: n, right: n };
    });
  }
  /** 指定した行が画面中央に来るようにスクロールする（プレビュー・ポップアップから。書き出しは止める） */
  function scrollToLine(_side: string, line: number) {
    if (!view) return;
    const n = Math.min(Math.max(1, line), view.state.doc.lines);
    // 折り返しのある画面外の行は高さが見積もりなので、CodeMirror に測り直しながら中央へ寄せてもらう
    suppressUntil = performance.now() + 300;
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(n).from, { y: 'center' }) });
  }

  function makeQuery(q: FindQuery, replace = '') {
    return new SearchQuery({ search: q.text, caseSensitive: q.caseSensitive, regexp: q.regexp, wholeWord: q.wholeWord, replace });
  }
  function apply(query: SearchQuery) {
    if (!view) return;
    if (!searchPanelOpen(view.state)) openSearchPanel(view);
    view.dispatch({ effects: setSearchQuery.of(query) });
  }
  function count(query: SearchQuery) {
    let total = 0;
    let index = 0;
    if (!view || !query.valid) return { index, total };
    const from = view.state.selection.main.from;
    const cur = query.getCursor(view.state) as Iterator<{ from: number; to: number }>;
    for (let r = cur.next(); !r.done && total < 9999; r = cur.next()) {
      total++;
      if (r.value.from === from) index = total;
    }
    return { index, total };
  }

  function reveal(c: ReviewComment) {
    if (!view) return;
    const n = Math.min(Math.max(1, c.lineStart), view.state.doc.lines);
    const pos = view.state.doc.line(n).from;
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    view.focus();
  }

  let ctl: ViewController | null = null;
  const noop = () => app.toast(tl('ソース表示に差分はありません'), 'info', 1200);

  onMount(() => {
    build();
    ctl = {
      next: noop,
      prev: noop,
      first: noop,
      last: noop,
      current: noop,
      find(q, dir) {
        if (!view) return { index: 0, total: 0 };
        const query = makeQuery(q);
        apply(query);
        if (query.valid && q.text) (dir > 0 ? findNext : findPrevious)(view);
        return count(query);
      },
      clearFind() {
        if (view && searchPanelOpen(view.state)) closeSearchPanel(view);
      },
      replace(q, replacement, all) {
        if (!view) return 0;
        if (!app.settings.editMode) {
          app.toast(tl('閲覧専用のため置換できません（設定 → 編集モード）'), 'warning');
          return 0;
        }
        const query = makeQuery(q, replacement);
        apply(query);
        const before = count(query).total;
        if (all) replaceAll(view);
        else replaceNext(view);
        return all ? before : 1;
      },
      goToLine(n) {
        if (!view) return;
        const line = view.state.doc.line(Math.min(Math.max(1, n), view.state.doc.lines));
        view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
        view.focus();
      },
      revealComment: reveal,
      revealRange(_side, line, from, to) {
        if (!view) return;
        const l = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
        const a = l.from + Math.min(from, l.length);
        view.dispatch({ selection: { anchor: a, head: l.from + Math.min(to, l.length) }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
        view.focus();
      },
      commentAtCursor: () => (view ? anchorOf(view) : null),
      scrollToLine,
      flushEdits,
      // 編集メニュー（ソース表示でも使えるように）
      selectAll() {
        if (!view) return;
        view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
        view.focus();
      },
      copy() {
        const s = view?.state.selection.main;
        if (view && s && !s.empty) navigator.clipboard.writeText(view.state.sliceDoc(s.from, s.to)).catch(() => {});
      },
      undo() {
        if (view && app.settings.editMode) undo(view);
      },
      redo() {
        if (view && app.settings.editMode) redo(view);
      },
      cut() {
        const s = view?.state.selection.main;
        if (!view || !s || s.empty || !app.settings.editMode) return;
        navigator.clipboard.writeText(view.state.sliceDoc(s.from, s.to)).catch(() => {});
        view.dispatch({ changes: { from: s.from, to: s.to }, userEvent: 'delete.cut' });
      },
      paste() {
        const v = view;
        if (!v || !app.settings.editMode) return;
        navigator.clipboard
          .readText()
          .then((t) => v.dispatch(v.state.replaceSelection(t), { userEvent: 'input.paste' }))
          .catch(() => app.toast(tl('クリップボードを読み取れませんでした。本文をクリックして Ctrl+V を押してください'), 'warning'));
      },
    };
  });

  $effect(() => {
    if (register && ctl) app.controllers.set(tab.id, ctl);
  });

  onDestroy(() => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    if (view && app.settings.editMode) app.setDocText(tab.id, 'single', view.state.doc.toString());
    if (app.controllers.get(tab.id) === ctl) app.controllers.delete(tab.id);
    view?.destroy();
    view = null;
  });

  $effect(() => {
    const v = tab.version;
    untrack(() => view && v !== builtVersion && build());
  });
  $effect(() => {
    const ro = !app.settings.editMode;
    untrack(() => view?.dispatch({ effects: roComp.reconfigure(EditorState.readOnly.of(ro)) }));
  });
  $effect(() => {
    const hl = app.settings.syntaxHighlight;
    untrack(() => view?.dispatch({ effects: hlComp.reconfigure(highlightFor(hl, curLang)) }));
  });
  $effect(() => {
    void app.settings.syntaxMap;
    untrack(applyLanguage);
  });
  $effect(() => {
    const w = app.settings.wordWrap;
    untrack(() => view?.dispatch({ effects: wrapComp.reconfigure(w ? EditorView.lineWrapping : []) }));
  });
</script>

<div class="src" bind:this={host} style="--code-size: {(app.settings.codeFontSize * app.codeZoom) / 100}px"></div>

<style>
  .src {
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--bg1);
  }
  .src :global(.cm-editor) {
    height: 100%;
    font-family: var(--code-font);
    font-size: var(--code-size);
  }
  .src :global(.cm-scroller) {
    font-family: inherit;
    line-height: 1.6;
  }
  .src :global(.cm-gutters) {
    background: var(--bg2);
    color: var(--fg4);
    border-right: 1px solid var(--stroke2);
  }
  .src :global(.cm-activeLine) {
    background: color-mix(in srgb, var(--brand) 5%, transparent);
  }
  .src :global(.cm-activeLineGutter) {
    background: var(--bg4);
  }
</style>
