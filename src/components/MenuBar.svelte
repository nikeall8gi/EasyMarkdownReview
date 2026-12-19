<script lang="ts" module>
  export interface MItem {
    label?: string;
    shortcut?: string;
    /** チェック表示（true/false で切り替え項目になる） */
    checked?: boolean;
    disabled?: boolean;
    separator?: boolean;
    children?: MItem[];
    action?: () => void;
  }
  export interface MenuActions {
    openFind: (replace: boolean) => void;
    openPopup: () => void;
    commentHere: () => void;
    goToLine: () => void;
    openSettings: (section: string) => void;
    openHelp: (tab?: string) => void;
    startTour: () => void;
    openPreviewFiles: () => void;
  }
</script>

<script lang="ts">
  /**
   * メニューバー（WinMerge の ファイル / 編集 / 表示 / ツール / ヘルプ に相当）。
   * Alt+F / E / V / T / H で開き、←→↑↓・Enter・Esc で操作できる。
   */
  import { api, basename, isTauri, shortName } from '../lib/api';
  import { closeOnLeave } from '../lib/closeOnLeave';
  import { app, isDocTab, tabDirty } from '../lib/state/app.svelte';
  import { DEFAULT_FONTS } from '../lib/settings';
  import { i18n, tl } from '../lib/i18n.svelte';
  import { gitLensItems } from '../lib/commitNotes';
  import { clearMermaidCache } from '../lib/mermaid/engine';
  import Icon from './Icon.svelte';

  let { actions }: { actions: MenuActions } = $props();

  let open = $state<number>(-1);
  let focusIdx = $state(-1);
  let subOpen = $state(-1);
  let subFocus = $state(-1);
  let bar = $state<HTMLDivElement | null>(null);

  const s = $derived(app.settings);
  const t = $derived(app.active);
  const ctl = () => app.controller();
  const isCompare = $derived(t?.kind === 'compare' && !!t.left && !!t.right);
  /** テキスト比較が表示されている（下にプレビュー差分を開いていても上に表示される） */
  const isText = $derived(isCompare);
  /** メニューを開くたびに増やす。表示中の画面の操作（コントローラー）は状態の変化として伝わらないため、開いた時点で読み直す */
  let openSeq = $state(0);
  const canEdit = $derived(app.settings.editMode && (isText || (t?.kind === 'preview' && t.pview !== 'preview')));

  async function openFolderInTree() {
    const a = await api.pickPaths(true, false, tl('ツリーに表示するフォルダを選択'));
    if (a[0]) {
      app.update('treeRoot', a[0]);
      app.setPane('left', true);
    }
  }

  async function exit() {
    if (isTauri) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
    } else window.close();
  }

  function resetFonts() {
    app.update('uiFontFamily', DEFAULT_FONTS.ui);
    app.update('codeFontFamily', DEFAULT_FONTS.code);
    app.update('previewFontFamily', DEFAULT_FONTS.preview);
    app.codeZoom = 100;
    app.previewZoom = 100;
  }

  function zoomTarget(): 'code' | 'preview' {
    if (t?.kind === 'compare' && t.view === 'text') return 'code';
    if (t?.kind === 'preview' && t.pview === 'source') return 'code';
    return 'preview';
  }

  function setTheme(v: 'light' | 'dark' | 'system') {
    app.update('theme', v);
    app.update('themeChosen', true);
  }

  /** Mermaid の設定を変えたら、描いた図を描き直す（設定画面と同じ） */
  function setMermaid<K extends 'mermaidAutoFix' | 'mermaidLook'>(k: K, v: (typeof s)[K]) {
    app.update(k, v);
    clearMermaidCache();
  }

  const toggle = (k: 'showWhitespace' | 'showEol' | 'inlineDiff' | 'markdownBreaks' | 'insUnderline' | 'showLineNumbers' | 'wordWrap' | 'showMenuBar' | 'showToolbar' | 'showStatusBar' | 'showTabBar' | 'showLocationPane' | 'ignoreCase' | 'ignoreBlankLines') =>
    app.update(k, !app.settings[k]);

  const menus = $derived.by((): { title: string; key: string; items: MItem[] }[] => {
    void openSeq;
    const c = ctl();
    const doc = isDocTab(t);
    return [
      {
        title: tl('ファイル'),
        key: 'F',
        items: [
          { label: tl('開く（ファイルまたはフォルダの選択）…'), shortcut: 'Ctrl+O', action: () => app.openSelect() },
          { label: tl('プレビューで開く…'), action: actions.openPreviewFiles },
          { label: tl('3 者比較（元・自分・相手）…'), action: () => app.openMerge3() },
          { label: tl('フォルダをツリーに表示…'), action: openFolderInTree },
          { label: tl('GitLab から開く…'), shortcut: 'Ctrl+Shift+G', action: () => app.openGitLab() },
          {
            label: tl('最近使ったファイル'),
            disabled: !s.recent.length,
            children: s.recent.slice(0, 10).map((r) => ({
              label: r.paths.map(shortName).join(' ⇔ '),
              action: () => (r.kind === 'compare' ? app.openCompare(r.paths[0], r.paths[1]) : r.kind === 'folder' ? app.openFolderCompare(r.paths[0], r.paths[1]) : app.openPreview(r.paths[0])),
            })),
          },
          { separator: true },
          { label: tl('保存'), shortcut: 'Ctrl+S', disabled: !doc || !app.settings.editMode || !tabDirty(t!), action: () => app.saveActive() },
          { label: tl('再読み込み'), shortcut: 'F5', disabled: !t || t.kind === 'select', action: () => app.reloadActive() },
          { separator: true },
          { label: tl('コメントを Markdown で出力…'), shortcut: 'Ctrl+Shift+E', disabled: !doc, action: () => isDocTab(t) && app.exportComments(t) },
          {
            label: tl('差分を patch で出力…'),
            disabled: !((t?.kind === 'compare' && !!t.left && !!t.right) || (t?.kind === 'folder' && !!t.result && !t.gitlab)),
            action: () => (t?.kind === 'compare' ? app.exportPatch(t) : t?.kind === 'folder' && app.controller()?.exportPatch?.()),
          },
          { label: tl('プレビューを別ウィンドウで開く'), shortcut: 'Ctrl+Shift+P', disabled: !doc, action: actions.openPopup },
          { separator: true },
          { label: tl('閉じる'), shortcut: 'Ctrl+W', disabled: !t, action: () => app.activeId && app.closeTab(app.activeId) },
          { label: tl('終了'), shortcut: 'Alt+F4', action: exit },
        ],
      },
      {
        title: tl('編集'),
        key: 'E',
        items: [
          { label: tl('元に戻す'), shortcut: 'Ctrl+Z', disabled: !canEdit || !c?.undo, action: () => c?.undo?.() },
          { label: tl('やり直し'), shortcut: 'Ctrl+Y', disabled: !canEdit || !c?.redo, action: () => c?.redo?.() },
          { separator: true },
          { label: tl('切り取り'), shortcut: 'Ctrl+X', disabled: !canEdit || !c?.cut, action: () => c?.cut?.() },
          { label: tl('コピー'), shortcut: 'Ctrl+C', disabled: !c?.copy, action: () => c?.copy?.() },
          { label: tl('貼り付け'), shortcut: 'Ctrl+V', disabled: !canEdit || !c?.paste, action: () => c?.paste?.() },
          { separator: true },
          { label: tl('行内差異を選択'), shortcut: 'F4', disabled: !isText, action: () => c?.selectDiff?.() },
          { label: tl('すべて選択'), shortcut: 'Ctrl+A', disabled: !c?.selectAll, action: () => c?.selectAll?.() },
          { separator: true },
          { label: tl('検索…'), shortcut: 'Ctrl+F', disabled: !doc, action: () => actions.openFind(false) },
          { label: tl('置換…'), shortcut: 'Ctrl+H', disabled: !doc, action: () => actions.openFind(true) },
          { label: tl('次を検索'), shortcut: 'F3', disabled: !doc || !app.lastFind, action: () => c?.find?.(app.lastFind!, 1) },
          { label: tl('前を検索'), shortcut: 'Shift+F3', disabled: !doc || !app.lastFind, action: () => c?.find?.(app.lastFind!, -1) },
          { label: tl('フォルダの中を検索…'), shortcut: 'Ctrl+Shift+F', action: () => app.openSearch() },
          { separator: true },
          {
            label: tl('ブックマーク'),
            disabled: !isText,
            children: [
              { label: tl('ブックマークの設定／解除'), shortcut: 'Ctrl+F2', action: () => c?.toggleBookmark?.() },
              { label: tl('次のブックマーク'), shortcut: 'F2', action: () => c?.nextBookmark?.(1) },
              { label: tl('前のブックマーク'), shortcut: 'Shift+F2', action: () => c?.nextBookmark?.(-1) },
              { label: tl('すべてのブックマークを解除'), shortcut: 'Ctrl+Shift+F2', action: () => c?.clearBookmarks?.() },
            ],
          },
          { label: tl('移動（行番号を指定）…'), shortcut: 'Ctrl+G', disabled: !doc, action: actions.goToLine },
          { label: tl('コメントを追加…'), shortcut: 'Ctrl+M', disabled: !doc, action: actions.commentHere },
          { separator: true },
          { label: tl('設定…'), shortcut: 'Ctrl+,', action: () => actions.openSettings('general') },
        ],
      },
      {
        title: tl('表示'),
        key: 'V',
        items: [
          // フォルダ比較：表示する項目・サブフォルダの開閉（WinMerge の［表示］と同じ並び）
          ...(t?.kind === 'folder' && c?.viewMenu ? [...c.viewMenu(), { separator: true }] : []),
          { label: tl('フォントの選択…'), action: () => actions.openSettings('display') },
          { label: tl('デフォルト フォントを使用'), action: resetFonts },
          {
            label: tl('言語（Language）'),
            children: [
              { label: tl('Windows に合わせる'), checked: !s.language, action: () => app.setLanguage('') },
              ...i18n.packs.map((p) => ({ label: p.name, checked: s.language === p.code, action: () => app.setLanguage(p.code) })),
            ],
          },
          {
            label: tl('テーマ'),
            children: (
              [
                ['light', tl('ライト')],
                ['dark', tl('ダーク')],
                ['system', tl('Windows と同じ')],
              ] as const
            ).map(([v, label]) => ({ label, checked: s.theme === v, action: () => setTheme(v) })),
          },
          {
            label: tl('拡大／縮小'),
            children: [
              { label: tl('拡大'), shortcut: 'Ctrl+=', action: () => app.zoom(zoomTarget(), 10) },
              { label: tl('縮小'), shortcut: 'Ctrl+-', action: () => app.zoom(zoomTarget(), -10) },
              { label: tl('元のサイズ'), shortcut: 'Ctrl+0', action: () => app.zoom(zoomTarget(), 'reset') },
            ],
          },
          // テキスト比較の項目は、フォルダ比較では出さない
          ...(t?.kind === 'folder' ? [] : [
          {
            label: tl('シンタックス ハイライト'),
            children: [
              { label: tl('なし'), checked: !s.syntaxHighlight, action: () => app.update('syntaxHighlight', false) },
              { label: tl('あり（拡張子で言語を自動選択）'), checked: s.syntaxHighlight, action: () => app.update('syntaxHighlight', true) },
            ],
          },
          { separator: true },
          {
            label: tl('Diff コンテキスト'),
            children: [
              { label: tl('すべて表示'), checked: !s.collapseUnchanged, action: () => app.update('collapseUnchanged', false) },
              { separator: true },
              ...[0, 1, 3, 5, 7, 9].map((n) => ({
                label: tl('差分の前後 {n} 行だけ表示', { n }),
                checked: s.collapseUnchanged && s.diffContext === n,
                action: () => {
                  app.update('diffContext', n);
                  app.update('collapseUnchanged', true);
                },
              })),
            ],
          },
          { separator: true },
          { label: tl('空白を表示'), checked: s.showWhitespace, action: () => toggle('showWhitespace') },
          { label: tl('改行を表示'), checked: s.showEol, action: () => toggle('showEol') },
          { label: tl('行内差異を表示'), checked: s.inlineDiff, action: () => toggle('inlineDiff') },
          { label: tl('行番号を表示'), checked: s.showLineNumbers, action: () => toggle('showLineNumbers') },
          { label: tl('行を右端で折り返す'), checked: s.wordWrap, action: () => toggle('wordWrap') },
          { label: tl('改行をそのまま表示（プレビュー）'), checked: s.markdownBreaks, action: () => toggle('markdownBreaks') },
          { label: tl('追加した文字の下線（プレビュー差分）'), checked: s.insUnderline, action: () => toggle('insUnderline') },
          {
            label: tl('Mermaid 図'),
            children: [
              { label: tl('構文を自動補正して表示'), checked: s.mermaidAutoFix, action: () => setMermaid('mermaidAutoFix', !s.mermaidAutoFix) },
              { separator: true },
              { label: 'classic', checked: s.mermaidLook === 'classic', action: () => setMermaid('mermaidLook', 'classic') },
              { label: 'neo', checked: s.mermaidLook === 'neo', action: () => setMermaid('mermaidLook', 'neo') },
              { separator: true },
              { label: tl('Mermaid 図の設定…'), action: () => actions.openSettings('mermaid') },
            ],
          },
          { separator: true },
          { label: tl('プレビュー差分ペイン（下に表示）'), shortcut: 'Ctrl+J', checked: t?.kind === 'compare' && t.view !== 'text', disabled: t?.kind !== 'compare', action: () => t?.kind === 'compare' && app.toggleDiffPane(t) },
          { label: tl('テキスト比較のみ'), shortcut: 'Ctrl+1', checked: t?.kind === 'compare' && t.view === 'text', disabled: t?.kind !== 'compare', action: () => t?.kind === 'compare' && (t.view = 'text') },
          { label: tl('プレビュー差分ペイン：並列'), shortcut: 'Ctrl+2', checked: t?.kind === 'compare' && t.view === 'side', disabled: t?.kind !== 'compare', action: () => t?.kind === 'compare' && (t.view = 'side') },
          { label: tl('プレビュー差分ペイン：見え消し'), shortcut: 'Ctrl+3', checked: t?.kind === 'compare' && t.view === 'inline', disabled: t?.kind !== 'compare', action: () => t?.kind === 'compare' && (t.view = 'inline') },
          { label: tl('プレビュー差分ペイン：新のみ'), shortcut: 'Ctrl+4', checked: t?.kind === 'compare' && t.view === 'new', disabled: t?.kind !== 'compare', action: () => t?.kind === 'compare' && (t.view = 'new') },
          { label: tl('プレビュー差分：差分箇所のみ表示'), checked: s.diffPaneDiffOnly, action: () => app.update('diffPaneDiffOnly', !s.diffPaneDiffOnly) },
          { label: tl('プレビュー差分：スクロールを連動'), checked: s.diffPaneFollow, action: () => app.update('diffPaneFollow', !s.diffPaneFollow) },
          { label: tl('ペインの交換（左右を入れ替え）'), disabled: !isCompare, action: () => t?.kind === 'compare' && app.swapSides(t) },
          ]),
          { separator: true },
          { label: tl('メニュー バー'), checked: s.showMenuBar, action: () => toggle('showMenuBar') },
          { label: tl('ツール バー'), checked: s.showToolbar, action: () => toggle('showToolbar') },
          { label: tl('ステータス バー'), checked: s.showStatusBar, action: () => toggle('showStatusBar') },
          { label: tl('タブ バー'), checked: s.showTabBar, action: () => toggle('showTabBar') },
          { label: tl('ロケーション ペイン（差分の位置）'), checked: s.showLocationPane, action: () => toggle('showLocationPane') },
          { label: tl('フォルダツリー'), shortcut: 'Ctrl+B', checked: app.panes.left.on, action: () => app.togglePane('left') },
          { label: tl('コメント一覧'), shortcut: 'Ctrl+Shift+M', checked: app.panes.right.on, disabled: !doc, action: () => app.togglePane('right') },
          { separator: true },
          { label: tl('再読み込み'), shortcut: 'F5', disabled: !t || t.kind === 'select', action: () => app.reloadActive() },
        ],
      },
      {
        title: tl('ツール'),
        key: 'T',
        items: [
          { label: tl('設定…'), shortcut: 'Ctrl+,', action: () => actions.openSettings('general') },
          { label: tl('レビュー結果の一覧表'), action: () => app.openReviewTable() },
          { label: tl('表記チェック'), disabled: !doc, action: () => app.openNotationCheck() },
          { label: tl('表記の辞書'), action: () => app.openDictionary() },
          { label: tl('用語集（CSV）を選択…'), action: () => app.pickGlossary() },
          { label: tl('用語集のテンプレート作成…'), action: () => app.makeGlossaryTemplate() },
          { separator: true },
          {
            label: tl('空白の扱い'),
            children: [
              { label: tl('空白を比較する'), checked: s.ignoreWhitespace === 'none', action: () => app.update('ignoreWhitespace', 'none') },
              { label: tl('空白の変更を無視'), checked: s.ignoreWhitespace === 'change', action: () => app.update('ignoreWhitespace', 'change') },
              { label: tl('空白をすべて無視'), checked: s.ignoreWhitespace === 'all', action: () => app.update('ignoreWhitespace', 'all') },
            ],
          },
          { label: tl('大文字・小文字を無視'), checked: s.ignoreCase, action: () => toggle('ignoreCase') },
          { label: tl('空行を無視'), checked: s.ignoreBlankLines, action: () => toggle('ignoreBlankLines') },
          { separator: true },
          {
            label: tl('変化点の点滅'),
            children: [
              { label: tl('点滅しない'), checked: s.blinkMode === 'off', action: () => app.update('blinkMode', 'off') },
              { label: tl('数回点滅'), checked: s.blinkMode === 'finite', action: () => app.update('blinkMode', 'finite') },
              { label: tl('点滅し続ける'), checked: s.blinkMode === 'infinite', action: () => app.update('blinkMode', 'infinite') },
            ],
          },
          { label: tl('追加を緑で表示（削除は赤）'), checked: s.diffColors === 'redgreen', action: () => app.update('diffColors', s.diffColors === 'redgreen' ? 'red' : 'redgreen') },
          // GitLab の 2 つの版を比べているときの、コミットの件名（設定［GitLens］）
          { label: 'GitLens', children: gitLensItems() },
          {
            label: 'patch',
            children: [
              { label: tl('名前の変更を検出（β）'), checked: s.patchBeta.renames, action: () => app.update('patchBeta', { ...s.patchBeta, renames: !s.patchBeta.renames }) },
              { label: tl('バイナリの中身も書く（β）'), checked: s.patchBeta.binary, action: () => app.update('patchBeta', { ...s.patchBeta, binary: !s.patchBeta.binary }) },
              { label: tl('改行コードの違いも書く（β）'), checked: s.patchBeta.eol, action: () => app.update('patchBeta', { ...s.patchBeta, eol: !s.patchBeta.eol }) },
              { separator: true },
              { label: tl('patch の設定…'), action: () => actions.openSettings('patch') },
            ],
          },
          { separator: true },
          { label: tl('編集モード'), checked: s.editMode, action: () => app.update('editMode', !s.editMode) },
          { label: tl('エクスプローラー連携・スタートメニュー…'), action: () => actions.openSettings('windows') },
          { label: tl('コメント分類の編集…'), action: () => actions.openSettings('categories') },
        ],
      },
      {
        title: tl('ヘルプ'),
        key: 'H',
        items: [
          { label: tl('使い方'), shortcut: 'F1', action: () => actions.openHelp() },
          { label: tl('画面ツアー'), action: actions.startTour },
          { label: tl('ショートカット一覧'), action: () => actions.openHelp('keys') },
          { separator: true },
          { label: tl('セキュリティ（外部通信）'), action: () => actions.openSettings('security') },
          { label: tl('バージョン情報'), action: () => actions.openSettings('about') },
        ],
      },
    ];
  });

  const items = $derived(open >= 0 ? menus[open].items : []);
  const enabled = (list: MItem[]) => list.map((it, i) => (!it.separator && !it.disabled ? i : -1)).filter((i) => i >= 0);

  export function openMenu(i: number) {
    openSeq++;
    open = i;
    focusIdx = enabled(menus[i].items)[0] ?? -1;
    subOpen = -1;
    subFocus = -1;
    queueMicrotask(() => bar?.focus());
  }
  export function isOpen() {
    return open >= 0;
  }
  /** Alt+英字でメニューを開く。開いたら true */
  export function openByKey(key: string): boolean {
    const i = menus.findIndex((m) => m.key === key.toUpperCase());
    if (i < 0) return false;
    openMenu(i);
    return true;
  }
  function close() {
    open = -1;
    subOpen = -1;
  }
  function run(it: MItem) {
    if (it.disabled || it.separator) return;
    if (it.children) return;
    // チェックの項目は、続けて選べるよう閉じない
    if (it.checked === undefined) close();
    it.action?.();
  }

  /** 開いた一覧がウィンドウより長ければ、下端までの高さにしてスクロールする */
  function fitDrop(el: HTMLElement) {
    const fit = () => (el.style.maxHeight = `${window.innerHeight - el.getBoundingClientRect().top - 8}px`);
    fit();
    window.addEventListener('resize', fit);
    return { destroy: () => window.removeEventListener('resize', fit) };
  }
  /** サブメニューは親の一覧のスクロールで切れないよう画面に固定し、はみ出すときは内側へ寄せる */
  function fitSub(el: HTMLElement) {
    const fit = () => {
      const r = el.parentElement!.getBoundingClientRect();
      el.style.maxHeight = `${window.innerHeight - 16}px`;
      const { offsetWidth: w, offsetHeight: h } = el;
      const right = r.right + 2;
      el.style.left = `${right + w > window.innerWidth - 8 ? Math.max(8, r.left - w - 2) : right}px`;
      el.style.top = `${Math.max(8, Math.min(r.top - 5, window.innerHeight - h - 8))}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return { destroy: () => window.removeEventListener('resize', fit) };
  }
  // ↑↓で選んだ項目が隠れていれば、見える位置までスクロールする
  $effect(() => {
    void focusIdx;
    void subFocus;
    bar?.querySelectorAll('.item.focus').forEach((el) => el.scrollIntoView({ block: 'nearest' }));
  });

  // カーソルが離れたら閉じる
  $effect(() => {
    if (open >= 0 && bar) {
      const el = bar;
      return closeOnLeave(() => el.querySelectorAll('.top, .drop'), close);
    }
  });

  function onKey(e: KeyboardEvent) {
    if (open < 0) return;
    const list = subOpen >= 0 ? (items[subOpen].children ?? []) : items;
    const en = enabled(list);
    const cur = subOpen >= 0 ? subFocus : focusIdx;
    const setCur = (v: number) => (subOpen >= 0 ? (subFocus = v) : (focusIdx = v));
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    switch (e.key) {
      case 'Escape':
        stop();
        if (subOpen >= 0) subOpen = -1;
        else close();
        return;
      case 'ArrowDown':
      case 'ArrowUp': {
        stop();
        const p = en.indexOf(cur);
        const n = e.key === 'ArrowDown' ? (p + 1) % en.length : (p - 1 + en.length) % en.length;
        setCur(en[n] ?? -1);
        return;
      }
      case 'ArrowRight':
        stop();
        if (subOpen < 0 && items[focusIdx]?.children && !items[focusIdx].disabled) {
          subOpen = focusIdx;
          subFocus = enabled(items[focusIdx].children!)[0] ?? -1;
        } else openMenu((open + 1) % menus.length);
        return;
      case 'ArrowLeft':
        stop();
        if (subOpen >= 0) subOpen = -1;
        else openMenu((open - 1 + menus.length) % menus.length);
        return;
      case 'Enter':
      case ' ': {
        stop();
        const it = list[cur];
        if (!it) return;
        if (it.children && subOpen < 0) {
          subOpen = cur;
          subFocus = enabled(it.children)[0] ?? -1;
        } else run(it);
        return;
      }
    }
  }
</script>

<svelte:window onkeydowncapture={onKey} />

{#if open >= 0}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="backdrop" onmousedown={close} oncontextmenu={(e) => (e.preventDefault(), close())}></div>
{/if}

<div class="menubar" role="menubar" tabindex="-1" bind:this={bar} aria-label={tl('メニュー')}>
  {#each menus as m, i}
    <div class="top-wrap">
      <button
        class="top"
        class:on={open === i}
        role="menuitem"
        aria-haspopup="true"
        aria-expanded={open === i}
        onclick={() => (open === i ? close() : openMenu(i))}
        onmouseenter={() => open >= 0 && open !== i && openMenu(i)}
      >
        {m.title}(<u>{m.key}</u>)
      </button>
      {#if open === i}
        <div class="drop" role="menu" use:fitDrop onscroll={() => (subOpen = -1)}>
          {#each items as it, j}
            {#if it.separator}
              <div class="sep"></div>
            {:else}
              <div class="item-wrap">
                <button
                  class="item"
                  class:focus={j === focusIdx}
                  role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                  aria-checked={it.checked}
                  disabled={it.disabled}
                  onclick={() => (it.children ? ((subOpen = j), (subFocus = -1)) : run(it))}
                  onmousemove={() => {
                    focusIdx = j;
                    subOpen = it.children && !it.disabled ? j : -1;
                  }}
                >
                  <span class="ck">{#if it.checked}<Icon name="check" size={16} />{/if}</span>
                  <span class="lbl">{it.label}</span>
                  <span class="sc">{it.shortcut ?? ''}</span>
                  <span class="arrow">{#if it.children}<Icon name="chevronRight" size={12} />{/if}</span>
                </button>
                {#if it.children && subOpen === j}
                  <div class="drop sub" role="menu" use:fitSub>
                    {#each it.children as ch, k}
                      {#if ch.separator}
                        <div class="sep"></div>
                      {:else}
                        <button class="item" class:focus={k === subFocus} role={ch.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={ch.checked} disabled={ch.disabled} onclick={() => run(ch)} onmousemove={() => (subFocus = k)}>
                          <span class="ck">{#if ch.checked}<Icon name="check" size={16} />{/if}</span>
                          <span class="lbl">{ch.label}</span>
                          <span class="sc">{ch.shortcut ?? ''}</span>
                          <span class="arrow"></span>
                        </button>
                      {/if}
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 880;
  }
  .menubar {
    display: flex;
    align-items: stretch;
    height: 28px;
    padding: 0 4px;
    background: var(--bg1);
    border-bottom: 1px solid var(--stroke3);
    position: relative;
    z-index: 890;
    outline: none;
    user-select: none;
  }
  .top-wrap {
    position: relative;
  }
  .top {
    height: 100%;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--fg1);
    font-size: 13px;
  }
  .top:hover,
  .top.on {
    background: var(--bg-hover);
  }
  .drop {
    position: absolute;
    top: 100%;
    left: 0;
    min-width: 280px;
    padding: 4px;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-l);
    box-shadow: var(--shadow16);
    z-index: 895;
    overflow-y: auto;
  }
  .drop.sub {
    position: fixed;
  }
  .item-wrap {
    position: relative;
  }
  .item {
    display: grid;
    grid-template-columns: 20px 1fr auto 14px;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 32px;
    padding: 0 10px 0 8px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg1);
    text-align: left;
    white-space: nowrap;
  }
  .item.focus:not(:disabled),
  .item:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .item:disabled {
    color: var(--fg-disabled);
  }
  .ck {
    display: flex;
    justify-content: center;
    color: var(--fg2);
  }
  .sc {
    color: var(--fg3);
    font-size: 12px;
    padding-left: 24px;
  }
  .arrow {
    display: flex;
    color: var(--fg3);
  }
  .sep {
    height: 1px;
    margin: 4px 0;
    background: var(--stroke2);
  }
</style>
