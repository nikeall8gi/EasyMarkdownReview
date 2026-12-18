<script lang="ts">
  /**
   * メイン画面：左＝フォルダツリー / 中央＝比較・プレビュー / 右＝コメント一覧。
   * キー操作は WinMerge と同じ割り当て（Alt+↓/↑ 等）をウィンドウ全体で受け付ける。
   */
  import { onMount, tick } from 'svelte';
  import { api, basename, isTauri } from './lib/api';
  import { app, isDocTab, tabDirty } from './lib/state/app.svelte';
  import { POPUP_CHANNEL, type FromPopup, type PopupState, type ToPopup } from './lib/popupSync';
  import { applyLook, isTextInput, zoomDelta } from './lib/ui';
  import { dragWidth } from './lib/panes';
  import Toolbar from './components/Toolbar.svelte';
  import MenuBar, { type MenuActions } from './components/MenuBar.svelte';
  import TabBar from './components/TabBar.svelte';
  import StatusBar from './components/StatusBar.svelte';
  import FolderTree from './components/FolderTree.svelte';
  import SearchPanel from './components/SearchPanel.svelte';
  import Merge3View from './components/Merge3View.svelte';
  import CommentsPanel from './components/CommentsPanel.svelte';
  import CompareTabView from './components/CompareTabView.svelte';
  import PreviewTabView from './components/PreviewTabView.svelte';
  import FolderCompareView from './components/FolderCompareView.svelte';
  import GitLabView from './components/GitLabView.svelte';
  import SelectView from './components/SelectView.svelte';
  import StartView from './components/StartView.svelte';
  import FindDialog from './components/FindDialog.svelte';
  import CommentDialog from './components/CommentDialog.svelte';
  import ContextMenu from './components/ContextMenu.svelte';
  import ReviewTableView from './components/ReviewTableView.svelte';
  import ConfirmDialog from './components/ConfirmDialog.svelte';
  import { suggestGit } from './lib/git';
  import Toasts from './components/Toasts.svelte';
  import BusyWindow from './components/BusyWindow.svelte';
  import SettingsView from './components/SettingsView.svelte';
  import HelpView from './components/HelpView.svelte';
  import Tour from './components/Tour.svelte';
  import Icon from './components/Icon.svelte';
  import { tl } from './lib/i18n.svelte';

  let toolbar = $state<Toolbar>(null!);
  let findbar = $state<FindDialog | null>(null);
  let menubar = $state<MenuBar | null>(null);
  /** 使い方を開くときに表示するページ（ショートカット一覧など） */
  let helpTab = $state('start');
  $effect(() => {
    // 閉じたら次は「はじめに」から（F1・［使い方］で開いたとき）
    if (app.overlay !== 'help') helpTab = 'start';
  });
  let blockedCount = $state(0);
  let dragging = $state(false);
  let gotoValue = $state('');
  let lastBlockToast = 0;
  let bc: BroadcastChannel | null = null;

  // ------------------------------------------------------------ 見た目の反映
  $effect(() => {
    const s = app.settings;
    applyLook({
      dark: app.dark,
      uiFont: s.uiFontFamily,
      uiSize: s.uiFontSize,
      codeFont: s.codeFontFamily,
      previewFont: s.previewFontFamily,
      redgreen: s.diffColors === 'redgreen',
      insUnderline: s.insUnderline,
      blinkMode: s.blinkMode,
    });
  });

  // ------------------------------------------------------------ 操作
  function openFind(replace: boolean) {
    const t = app.active;
    if (!isDocTab(t)) return;
    app.findMode = replace ? 'replace' : 'find';
    queueMicrotask(() => findbar?.focus());
  }

  function commentHere() {
    const t = app.active;
    if (!isDocTab(t)) return;
    const a = app.controller()?.commentAtCursor?.();
    if (a) app.openCommentDialog(t.id, a);
    else app.toast(tl('コメントする位置を本文でクリックしてから実行してください'), 'info');
  }

  function zoomTarget(target?: EventTarget | null): 'code' | 'preview' {
    const el = (target instanceof Element ? target : document.activeElement) as Element | null;
    if (el?.closest('.cm-editor, .tdv, .src')) return 'code';
    if (el?.closest('.pv-wrap')) return 'preview';
    const t = app.active;
    if (t?.kind === 'compare' && t.view === 'text') return 'code';
    if (t?.kind === 'preview' && t.pview === 'source') return 'code';
    return 'preview';
  }

  function setView(n: 1 | 2 | 3 | 4) {
    const t = app.active;
    if (t?.kind === 'compare') t.view = (['text', 'side', 'inline', 'new'] as const)[n - 1];
    else if (t?.kind === 'preview' && n < 4) t.pview = (['preview', 'source', 'split'] as const)[n - 1];
  }

  function cycleTab(d: 1 | -1) {
    if (app.tabs.length < 2) return;
    const i = app.tabs.findIndex((t) => t.id === app.activeId);
    app.activate(app.tabs[(i + d + app.tabs.length) % app.tabs.length].id);
  }

  async function openPopup() {
    try {
      await api.openPopupPreview();
      app.popupOpen = true;
      postState();
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }

  async function openPreviewFiles() {
    const p = await api.pickPaths(false, true, tl('プレビューで開く Markdown ファイル（複数選択で比較）'));
    if (p.length >= 2) await app.openCompare(p[0], p[1]);
    else if (p[0]) await app.openPreview(p[0]);
  }

  const menuActions: MenuActions = {
    openFind,
    openPopup: () => isDocTab(app.active) && openPopup(),
    commentHere,
    goToLine: () => {
      if (!isDocTab(app.active)) return;
      gotoValue = '';
      app.goToLineOpen = true;
    },
    openSettings: (section) => {
      app.openSettings(section);
    },
    openHelp: (tab = 'start') => {
      helpTab = tab;
      app.overlay = 'help';
    },
    startTour: () => {
      app.overlay = 'none';
      app.tourStep = 0;
    },
    openPreviewFiles,
  };

  function onKeyDown(e: KeyboardEvent) {
    // ブラウザー既定の動作（再読み込み・印刷・戻る/進む・ソース表示）は常に無効化
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (k === 'F5' || (ctrl && (k === 'r' || k === 'R')) || (ctrl && /^[pPuUjJ]$/.test(k)) || k === 'F7' || k === 'BrowserBack' || k === 'BrowserForward') {
      e.preventDefault();
    }
    if (e.altKey && !ctrl && (k === 'ArrowLeft' || k === 'ArrowRight') && app.active?.kind !== 'compare') e.preventDefault();

    if (app.ask || app.tourStep >= 0 || menubar?.isOpen()) return;
    // 履歴の一覧（ComboInput）を開いている間の ↑↓・Enter・Esc は一覧の操作
    if (e.target instanceof HTMLElement && e.target.getAttribute('aria-expanded') === 'true' && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(k)) return;
    // 図の拡大表示を開いている間のキーは、拡大表示の操作（後ろの画面を動かさない）
    if (document.querySelector('.mm-viewer')) return;
    if (app.commentDialog || app.contextMenu || app.goToLineOpen) {
      if (k === 'F1') e.preventDefault();
      return;
    }
    if (app.overlay !== 'none') {
      if (k === 'Escape' || k === 'F1' || (ctrl && k === ',')) {
        e.preventDefault();
        e.stopPropagation();
        app.overlay = k === 'Escape' ? 'none' : k === 'F1' ? 'help' : 'settings';
      }
      return;
    }

    const c = app.controller();
    const handled = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };

    // --- メニュー（Alt+F / E / V / T / H）。検索ダイアログ・選択画面では各画面のアクセスキーを優先
    if (e.altKey && !ctrl && !e.shiftKey && /^[fevthFEVTH]$/.test(k)) {
      const inOwn = (e.target as Element | null)?.closest?.('.find-dlg, .select-view');
      if (!inOwn) {
        handled();
        // メニュー バーを非表示にしていても Alt+英字で一時的に戻して開く
        if (!app.settings.showMenuBar) app.update('showMenuBar', true);
        tick().then(() => menubar?.openByKey(k));
        return;
      }
    }

    // --- ブックマーク・行内差異（WinMerge 互換）
    if (k === 'F4' && !e.altKey) return (handled(), c?.selectDiff?.());
    if (k === 'F2' && !e.altKey) {
      handled();
      if (ctrl && e.shiftKey) c?.clearBookmarks?.();
      else if (ctrl) c?.toggleBookmark?.();
      else c?.nextBookmark?.(e.shiftKey ? -1 : 1);
      return;
    }

    // --- WinMerge 互換：差分移動・コピー
    if (e.altKey && !e.shiftKey) {
      if (!ctrl && k === 'ArrowDown') return (handled(), c?.next());
      if (!ctrl && k === 'ArrowUp') return (handled(), c?.prev());
      if (!ctrl && k === 'Home') return (handled(), c?.first());
      if (!ctrl && k === 'End') return (handled(), c?.last());
      if (!ctrl && k === 'Enter') return (handled(), c?.current());
      if (k === 'ArrowRight') return (handled(), c?.copyToRight?.(ctrl));
      if (k === 'ArrowLeft') return (handled(), c?.copyToLeft?.(ctrl));
    }

    // 見え消しの図を変更前／変更後に切り替える（プレビューが受け取る）
    if (e.altKey && !ctrl && !e.shiftKey && e.code === 'KeyB') return (handled(), void window.dispatchEvent(new Event('emr-old-figure')));

    // --- 拡大・縮小
    const z = zoomDelta(e);
    if (z !== null) return (handled(), app.zoom(zoomTarget(), z));

    if (k === 'F1') return (handled(), (app.overlay = 'help'));
    if (k === 'F5') return (handled(), app.reloadActive());
    if (k === 'F3') {
      handled();
      if (app.findMode !== 'none') findbar?.find(e.shiftKey ? -1 : 1);
      else if (app.lastFind?.text && isDocTab(app.active)) {
        const r = app.controller()?.find?.(app.lastFind, e.shiftKey ? -1 : 1);
        if (r && r.total === 0) app.toast(tl('「{text}」は見つかりません', { text: app.lastFind.text }), 'info', 2000);
      } else openFind(false);
      return;
    }
    if (k === 'Escape' && app.peek) return (handled(), (app.peek = null));
    if (k === 'Escape' && app.findMode !== 'none') return (handled(), app.controller()?.clearFind?.(), (app.findMode = 'none'));

    if (!ctrl) return;
    const lower = k.length === 1 ? k.toLowerCase() : k;
    if (e.shiftKey) {
      if (lower === 'p') return (handled(), isDocTab(app.active) && openPopup());
      if (lower === 'm') return (handled(), app.togglePane('right'));
      if (lower === 'e') return (handled(), isDocTab(app.active) && app.exportComments(app.active));
      if (k === 'Tab') return (handled(), cycleTab(-1));
      if (lower === 'r') return (handled(), openFind(true));
      if (lower === 'g') return (handled(), app.openGitLab());
      if (lower === 'f') return (handled(), app.openSearch());
      return;
    }
    if (isTextInput(e.target) && !['s', 'f', 'w', 'Tab'].includes(lower)) return;
    switch (lower) {
      case 'f':
        return (handled(), openFind(false));
      case 'h':
      case 'r':
        return (handled(), openFind(true));
      case 'g':
        if (isDocTab(app.active)) {
          handled();
          gotoValue = '';
          app.goToLineOpen = true;
        }
        return;
      case 's':
        return (handled(), app.saveActive());
      case 'm':
        return (handled(), commentHere());
      case 'w':
        return (handled(), app.activeId && app.closeTab(app.activeId));
      case 'Tab':
        return (handled(), cycleTab(1));
      case 'PageDown':
        return (handled(), cycleTab(1));
      case 'PageUp':
        return (handled(), cycleTab(-1));
      case 'b':
        return (handled(), app.togglePane('left'));
      case 'j':
        if (app.active?.kind !== 'compare') return;
        return (handled(), app.toggleDiffPane(app.active));
      case ',':
        return (handled(), (app.overlay = 'settings'));
      case 'o':
      case 'n':
        return (handled(), app.openSelect());
      case '1':
      case '2':
      case '3':
      case '4':
        return (handled(), setView(Number(lower) as 1 | 2 | 3 | 4));
    }
  }

  function onWheel(e: WheelEvent) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    if (app.overlay !== 'none') return;
    app.zoom(zoomTarget(e.target), e.deltaY < 0 ? 10 : -10);
  }

  function onContextMenu(e: MouseEvent) {
    // 各部品で独自メニューを出さなかった場所では、ブラウザー既定のメニューを出さない（入力欄は除く）
    if (!e.defaultPrevented && !isTextInput(e.target)) e.preventDefault();
  }

  // ------------------------------------------------------------ ドラッグ＆ドロップ（Tauri はネイティブでファイルパスを渡す）
  let hot: Element | null = null;
  function setHot(el: Element | null) {
    if (hot === el) return;
    hot?.removeAttribute('data-drop-hot');
    hot = el;
    hot?.setAttribute('data-drop-hot', '');
  }
  function dropTargetAt(x: number, y: number): Element | null {
    const r = window.devicePixelRatio || 1;
    return document.elementFromPoint(x / r, y / r)?.closest('[data-drop-side]') ?? null;
  }

  // ------------------------------------------------------------ ポップアップ同期
  let postTimer: ReturnType<typeof setTimeout> | undefined;
  function buildPopupState(): PopupState {
    const t = app.active;
    const s = app.settings;
    const look = {
      dark: app.dark,
      uiFont: s.uiFontFamily,
      uiSize: s.uiFontSize,
      previewFont: s.previewFontFamily,
      codeFont: s.codeFontFamily,
      redgreen: s.diffColors === 'redgreen',
      insUnderline: s.insUnderline,
      blinkMode: s.blinkMode,
    };
    const base = { opts: app.previewOpts, look, categories: s.categories, userName: app.lastAuthor || s.userName, authors: app.authorCandidates(app.active), extraCategories: app.extraCategoryNames(app.active) };
    if (t?.kind === 'compare' && t.left && t.right) {
      return $state.snapshot({
        ...base,
        tabId: t.id,
        title: t.title,
        compare: true,
        mode: t.view === 'inline' || t.view === 'new' ? t.view : 'side',
        left: { text: t.left.text, path: t.left.path },
        right: { text: t.right.text, path: t.right.path },
        single: null,
        comments: t.comments,
      }) as PopupState;
    }
    if (t?.kind === 'preview') {
      return $state.snapshot({
        ...base,
        tabId: t.id,
        title: t.title,
        compare: false,
        mode: 'single',
        left: null,
        right: null,
        single: { text: t.doc.text, path: t.doc.path },
        comments: t.comments,
      }) as PopupState;
    }
    return $state.snapshot({ ...base, tabId: null, title: '', compare: false, mode: 'single', left: null, right: null, single: null, comments: [] }) as PopupState;
  }
  function postState() {
    if (!bc || !app.popupOpen) return;
    bc.postMessage({ type: 'state', state: buildPopupState() } satisfies ToPopup);
  }
  $effect(() => {
    // 表示中のタブ・内容・コメント・設定が変わったらポップアップへ送る（間引きあり）
    if (!app.popupOpen) return;
    void buildPopupState();
    clearTimeout(postTimer);
    postTimer = setTimeout(postState, 150);
  });
  $effect(() => {
    const id = app.selectedCommentId;
    if (bc && app.popupOpen) bc.postMessage({ type: 'select', id } satisfies ToPopup);
  });
  $effect(() => {
    // メインのテキスト比較・ソース表示をスクロールしたら、ポップアップも同じ箇所へ
    const t = app.active;
    const s = t && (t.kind === 'compare' || t.kind === 'preview') ? t.sync : undefined;
    if (!bc || !app.popupOpen || !t || !s) return;
    bc.postMessage({ type: 'follow', tabId: t.id, left: s.left, right: s.right } satisfies ToPopup);
  });

  // ------------------------------------------------------------ 起動
  onMount(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    app.systemDark = mq.matches;
    const onScheme = () => (app.systemDark = mq.matches);
    mq.addEventListener('change', onScheme);

    const onBlocked = (e: Event) => {
      blockedCount++;
      const now = Date.now();
      if (now - lastBlockToast > 5000) {
        lastBlockToast = now;
        let host = '';
        try {
          host = new URL((e as CustomEvent<{ url: string }>).detail.url).host;
        } catch {
          /* noop */
        }
        app.toast(tl('外部への通信をブロックしました{p}', { p: host ? `（${host}）` : '' }), 'warning');
      }
    };
    const onOpenExternal = (e: Event) => {
      const url = (e as CustomEvent<{ url: string }>).detail.url;
      api.openExternal(url).catch((err) => app.toast(String(err), 'error'));
    };
    window.addEventListener('emr-net-blocked', onBlocked);
    window.addEventListener('emr-open-external', onOpenExternal);
    window.addEventListener('wheel', onWheel, { passive: false });
    const onUnload = () => void app.flushAll();
    window.addEventListener('beforeunload', onUnload);
    // ほかのウィンドウで変えた設定を、前面に来たときに読み直す
    const onFocus = () => {
      if (app.ready) void app.reloadSettings();
    };
    window.addEventListener('focus', onFocus);

    bc = new BroadcastChannel(POPUP_CHANNEL);
    bc.onmessage = (ev: MessageEvent<FromPopup>) => {
      const m = ev.data;
      if (m.type === 'hello') {
        app.popupOpen = true;
        postState();
      } else if (m.type === 'bye') app.popupOpen = false;
      else if (m.type === 'addComment') {
        if (!app.tabs.some((t) => t.id === m.tabId)) app.toast(tl('コメントを付ける文書のタブが閉じられています'), 'warning', 6000);
        else app.saveComment(m.tabId, m.anchor, { category: m.category, author: m.author, body: m.body }, null);
      }
      else if (m.type === 'selectComment') app.selectedCommentId = m.id;
      else if (m.type === 'openLocal') app.openPreview(m.path);
      else if (m.type === 'openDictionary') app.openDictionary(m.text);
      else if (m.type === 'wide') app.update('previewWide', m.wide);
      // ポップアップでスクロールしたら、メインの差分ビュー（と下のプレビュー差分）を同じ箇所へ
      else if (m.type === 'scroll' && m.tabId === app.activeId) app.controllers.get(m.tabId)?.scrollToLine?.(m.side, m.line);
    };

    const unlisten: (() => void)[] = [];
    (async () => {
      await app.loadSettings();
      app.ready = true;
      await app.refreshSelectedLeft();
      if (isTauri) {
        const [{ listen }, { getCurrentWebview }, { getCurrentWindow }] = await Promise.all([
          import('@tauri-apps/api/event'),
          import('@tauri-apps/api/webview'),
          import('@tauri-apps/api/window'),
        ]);
        unlisten.push(await listen<{ kind: string; paths: string[] }>('launch-request', (ev) => app.handleLaunch(ev.payload as never)));
        // 別ウィンドウを閉じたら、比較画面の下にプレビュー差分を戻す
        unlisten.push(await listen('popup-closed', () => (app.popupOpen = false)));
        unlisten.push(
          await getCurrentWebview().onDragDropEvent((ev) => {
            const p = ev.payload;
            if (p.type === 'enter' || p.type === 'over') {
              dragging = true;
              setHot(dropTargetAt(p.position.x, p.position.y));
            } else if (p.type === 'drop') {
              const side = dropTargetAt(p.position.x, p.position.y)?.getAttribute('data-drop-side') as 'left' | 'right' | 'mine' | 'base' | 'theirs' | null;
              dragging = false;
              setHot(null);
              app.handleDrop(p.paths, side ?? null);
            } else {
              dragging = false;
              setHot(null);
            }
          }),
        );
        unlisten.push(
          await getCurrentWindow().onCloseRequested(async (ev) => {
            app.flushEdits();
            const dirty = app.tabs.filter(tabDirty);
            if (dirty.length && !(await app.confirm(tl('保存せずに終了しますか？'), tl('次の変更は失われます：{join}', { join: dirty.map((t) => t.title).join('、') }), tl('保存せずに終了')))) {
              ev.preventDefault();
              return;
            }
            // 保存待ちのコメント・設定を書き終えてから閉じる
            await app.flushAll();
          }),
        );
      }
      await app.handleLaunch(await api.takeLaunchRequest());
      void suggestGit();
    })();

    return () => {
      mq.removeEventListener('change', onScheme);
      window.removeEventListener('emr-net-blocked', onBlocked);
      window.removeEventListener('emr-open-external', onOpenExternal);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('focus', onFocus);
      unlisten.forEach((u) => u());
      bc?.close();
    };
  });

  // ------------------------------------------------------------ 左右のパネル
  const panes = $derived(app.panes);
  // 別のタブへ移ったら、重ねて出したパネルは閉じる
  $effect(() => {
    void app.activeId;
    app.peek = null;
  });

  function startResize(e: PointerEvent, which: 'left' | 'right') {
    e.preventDefault();
    const startX = e.clientX;
    const startW = which === 'left' ? app.settings.leftPanelWidth : app.settings.rightPanelWidth;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const d = ev.clientX - startX;
      const s = app.settings;
      if (which === 'left') s.leftPanelWidth = dragWidth('left', startW + d, app.winW, panes.right.on ? s.rightPanelWidth : 0);
      else s.rightPanelWidth = dragWidth('right', startW - d, app.winW, panes.left.on ? s.leftPanelWidth : 0);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      app.saveSettingsSoon();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  function goToLine() {
    const n = parseInt(gotoValue, 10);
    app.goToLineOpen = false;
    if (Number.isFinite(n)) app.controller()?.goToLine?.(n);
  }

  const dialogFile = $derived.by(() => {
    const d = app.commentDialog;
    if (!d) return '';
    const t = app.tabs.find((x) => x.id === d.tabId);
    if (t?.kind === 'preview') return t.doc.path;
    if (t?.kind === 'compare') return (d.anchor.side === 'left' ? t.left?.path : t.right?.path) ?? '';
    return '';
  });

  const canReplace = $derived(
    app.settings.editMode && ((app.active?.kind === 'compare' && app.active.view === 'text') || (app.active?.kind === 'preview' && app.active.pview !== 'preview')),
  );
</script>

<svelte:window bind:innerWidth={app.winW} onkeydowncapture={onKeyDown} oncontextmenu={onContextMenu} />

{#if app.ready}
  <div class="app">
    {#if app.settings.showMenuBar}<MenuBar bind:this={menubar} actions={menuActions} />{/if}
    {#if app.settings.showToolbar}<Toolbar bind:this={toolbar} onFind={openFind} onPopup={openPopup} onSettings={(sec) => app.openSettings(sec)} />{/if}
    <div class="main">
      {#if panes.left.on}
        <div class="col left" class:over={!panes.left.dock} style="width:{app.settings.leftPanelWidth}px">
          <!-- フォルダツリーは開いたフォルダを覚えておくため、検索の間も消さずに隠す -->
          <div class="lv" hidden={app.leftView !== 'tree'}><FolderTree /></div>
          {#if app.leftView === 'search'}<SearchPanel />{/if}
        </div>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        {#if panes.left.dock}<div class="splitter" title={tl('ドラッグで幅を変更')} onpointerdown={(e) => startResize(e, 'left')}></div>{/if}
      {/if}
      <!-- 重ねて出したパネルは、中央を押すと閉じる -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="center" onpointerdown={() => (app.peek = null)}>
        {#if app.settings.showTabBar}<TabBar />{/if}
        <div class="stage">
          {#if !app.active}
            <StartView onOpenFiles={openPreviewFiles} onCompareFiles={() => app.openSelect()} />
          {:else}
            {#key app.active.id}
              {#if app.active.kind === 'compare'}
                <CompareTabView tab={app.active} onPopup={openPopup} />
              {:else if app.active.kind === 'preview'}
                <PreviewTabView tab={app.active} />
              {:else if app.active.kind === 'select'}
                <SelectView tab={app.active} onHelp={() => (app.overlay = 'help')} onSettings={() => app.openSettings('general')} />
              {:else if app.active.kind === 'gitlab'}
                <GitLabView tab={app.active} />
              {:else if app.active.kind === 'reviews'}
                <ReviewTableView tab={app.active} />
              {:else if app.active.kind === 'merge3'}
                <Merge3View tab={app.active} />
              {:else}
                <FolderCompareView tab={app.active} />
              {/if}
            {/key}
          {/if}
          {#if app.findMode !== 'none' && isDocTab(app.active)}
            <FindDialog
              bind:this={findbar}
              replaceMode={app.findMode === 'replace'}
              {canReplace}
              onClose={() => (app.findMode = 'none')}
            />
          {/if}
        </div>
      </div>
      {#if panes.right.on}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        {#if panes.right.dock}<div class="splitter" title={tl('ドラッグで幅を変更')} onpointerdown={(e) => startResize(e, 'right')}></div>{/if}
        <div class="col right" class:over={!panes.right.dock} style="width:{app.settings.rightPanelWidth}px"><CommentsPanel /></div>
      {/if}
    </div>
    {#if app.settings.showStatusBar}
    <StatusBar
      {blockedCount}
      onSecurity={() => {
        app.settingsSection = 'security';
        app.overlay = 'settings';
      }}
    />
    {/if}
  </div>

  {#if dragging}
    <div class="dropveil">
      <div class="card">
        <Icon name="fileMd" size={28} />
        <div>
          <strong>{tl('ドロップして開く')}</strong>
          <span>{tl('1 ファイル＝プレビュー ／ 2 ファイル＝比較 ／ 2 フォルダ＝フォルダ比較{p}', { p: app.active?.kind === 'compare' ? tl(' ／ 左右の見出しへドロップ＝その側を入れ替え') : '' })}</span>
        </div>
      </div>
    </div>
  {/if}

  {#if !app.settings.helpSeen && app.overlay === 'none' && app.tourStep < 0}
    <div class="teach card" role="status">
      <Icon name="sparkle" size={20} />
      <div>
        <strong>{tl('はじめての方へ')}</strong>
        <p>{tl('3 ステップの使い方と、画面を順番に案内するツアーがあります。')}</p>
        <div class="row">
          <button class="btn primary small" onclick={() => (app.tourStep = 0)}>{tl('ツアーを開始')}</button>
          <button class="btn small" onclick={() => (app.overlay = 'help')}>{tl('使い方を見る')}</button>
          <button class="btn subtle small" onclick={() => app.update('helpSeen', true)}>{tl('閉じる')}</button>
        </div>
      </div>
    </div>
  {/if}

  {#if app.overlay === 'settings'}
    <SettingsView initialSection={app.settingsSection} />
  {:else if app.overlay === 'help'}
    <HelpView
      initialTab={helpTab}
      onTour={() => {
        app.overlay = 'none';
        app.tourStep = 0;
      }}
    />
  {/if}

  {#if app.commentDialog}
    {@const d = app.commentDialog}
    <CommentDialog
      anchor={d.anchor}
      editing={d.editing}
      categories={app.settings.categories}
      author={app.lastAuthor || app.settings.userName}
      authors={app.authorCandidates(app.tabs.find((x) => x.id === d.tabId))}
      extraCategories={app.extraCategoryNames(app.tabs.find((x) => x.id === d.tabId))}
      fileLabel={dialogFile ? basename(dialogFile) : ''}
      onSave={(input) => app.saveComment(d.tabId, d.anchor, input, d.editing)}
      onClose={() => (app.commentDialog = null)}
    />
  {/if}

  {#if app.goToLineOpen}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="scrim" onmousedown={(e) => e.target === e.currentTarget && (app.goToLineOpen = false)}>
      <div class="goto card" role="dialog" aria-label={tl('指定行へ移動')}>
        <strong>{tl('指定行へ移動')}</strong>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          class="input"
          type="number"
          min="1"
          placeholder={tl('行番号')}
          autofocus
          bind:value={gotoValue}
          onkeydown={(e) => (e.key === 'Enter' ? goToLine() : e.key === 'Escape' && (app.goToLineOpen = false))}
        />
        <button class="btn primary" onclick={goToLine}>{tl('移動')}</button>
      </div>
    </div>
  {/if}

  {#if app.contextMenu}
    <ContextMenu x={app.contextMenu.x} y={app.contextMenu.y} items={app.contextMenu.items} anchor={app.contextMenu.anchor} onClose={() => (app.contextMenu = null)} />
  {/if}

  <Tour />

  {#if app.ask}<ConfirmDialog ask={app.ask} onanswer={(ok) => app.answer(ok)} />{/if}

  <BusyWindow />
  <Toasts raised={!app.settings.helpSeen && app.overlay === 'none' && app.tourStep < 0} />
{/if}

<style>
  .app {
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--canvas);
  }
  .main {
    position: relative;
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .col {
    flex: none;
    min-width: 0;
    height: 100%;
  }
  .lv {
    height: 100%;
  }
  .lv[hidden] {
    display: none;
  }
  /* 狭いウィンドウでは、開いたときだけ上に重ねる */
  .col.over {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 40;
    max-width: 85vw;
    box-shadow: var(--shadow28);
  }
  .col.over.left {
    left: 0;
  }
  .col.over.right {
    right: 0;
  }
  .left {
    border-right: 1px solid var(--stroke2);
  }
  .right {
    border-left: 1px solid var(--stroke2);
  }
  .splitter {
    flex: none;
    width: 5px;
    margin: 0 -2px;
    z-index: 5;
    cursor: col-resize;
    position: relative;
  }
  .splitter:hover {
    background: color-mix(in srgb, var(--brand) 35%, transparent);
  }
  .center {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    background: var(--bg1);
  }
  .dropveil {
    position: fixed;
    inset: auto 0 40px 0;
    display: flex;
    justify-content: center;
    pointer-events: none;
    z-index: 600;
  }
  .dropveil .card {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 12px 18px;
    color: var(--brand-fg);
    box-shadow: var(--shadow28);
    border: 2px solid var(--brand-stroke);
  }
  .dropveil strong {
    display: block;
    color: var(--fg1);
  }
  .dropveil span {
    font-size: 12.5px;
    color: var(--fg2);
  }
  :global([data-drop-hot]) {
    outline: 3px dashed var(--brand-stroke) !important;
    outline-offset: -3px;
    background-color: color-mix(in srgb, var(--brand) 8%, transparent) !important;
  }
  .teach {
    position: fixed;
    right: 24px;
    bottom: 40px;
    z-index: 500;
    display: flex;
    gap: 12px;
    max-width: 360px;
    padding: 14px 16px;
    color: #f2610c;
    border: 1px solid color-mix(in srgb, #f2610c 50%, transparent);
    box-shadow: var(--shadow28);
  }
  .teach strong {
    color: var(--fg1);
  }
  .teach p {
    margin: 4px 0 10px;
    color: var(--fg2);
    font-size: 13px;
  }
  .teach .row {
    display: flex;
    gap: 6px;
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 800;
    display: grid;
    place-items: start center;
    padding-top: 18vh;
    background: rgba(0, 0, 0, 0.2);
  }
  .goto {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 16px;
    box-shadow: var(--shadow28);
  }
  .goto .input {
    width: 140px;
  }
</style>
