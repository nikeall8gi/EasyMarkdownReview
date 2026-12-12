<script lang="ts">
  /** Fluent 2 のコマンドバー */
  import { api, basename, shortName } from '../lib/api';
  import { app, isDocTab, tabDirty, type MenuItem } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';

  let { onFind, onPopup, onSettings }: { onFind: (replace: boolean) => void; onPopup: () => void; onSettings?: (section: string) => void } = $props();

  const t = $derived(app.active);
  const canNav = $derived(!!t && (t.kind === 'folder' || (t.kind === 'compare' && !!t.left && !!t.right) || (t.kind === 'merge3' && !!t.mine && !!t.base && !!t.theirs)));
  /** 差分が 1 つも無いときの表示。フォルダ比較で差異を隠しているだけのときは、無いように見せない */
  const none = $derived.by(() => {
    if (!t || !canNav) return '';
    if (t.kind !== 'folder') return '差分なし';
    const s = t.result?.summary;
    return !s ? '' : s.different + s.leftOnly + s.rightOnly + s.errors > 0 ? '差異は非表示' : '差異なし';
  });
  const counter = $derived(t && t.diffCount > 0 ? `${t.diffIndex >= 0 ? t.diffIndex + 1 : '-'} / ${t.diffCount}` : none);

  /** ボタンの下にメニューを出す（カーソルが離れたら閉じる） */
  function drop(e: MouseEvent, items: MenuItem[] | (() => MenuItem[])) {
    const b = e.currentTarget as HTMLElement;
    const r = b.getBoundingClientRect();
    app.openMenu(r.left, r.bottom + 4, items, b);
  }

  function openMenu(e: MouseEvent) {
    drop(e, [
      { label: 'ファイルまたはフォルダを選んで比較…', icon: 'compare', shortcut: 'Ctrl+O', action: () => app.openSelect() },
      { label: 'プレビューで開く…', icon: 'book', action: openFiles },
      { label: '3 者比較（元・自分・相手）…', icon: 'merge', action: () => app.openMerge3() },
      { separator: true },
      { label: 'フォルダをツリーに開く…', icon: 'folderOpen', action: openFolder },
      { label: 'GitLab から開く（コミットの比較・マージリクエスト）…', icon: 'branch', shortcut: 'Ctrl+Shift+G', action: () => app.openGitLab() },
      { label: 'レビュー結果の一覧表', icon: 'table', action: () => app.openReviewTable() },
      { separator: true },
      {
        label: '最近使ったファイル',
        icon: 'history',
        disabled: !app.settings.recent.length,
        children: app.settings.recent.slice(0, 10).map(
          (r): MenuItem => ({
            label: r.paths.map(shortName).join(' ⇔ '),
            icon: r.kind === 'compare' ? 'compare' : r.kind === 'folder' ? 'folderCompare' : 'fileMd',
            action: () => (r.kind === 'compare' ? app.openCompare(r.paths[0], r.paths[1]) : r.kind === 'folder' ? app.openFolderCompare(r.paths[0], r.paths[1]) : app.openPreview(r.paths[0])),
          }),
        ),
      },
    ]);
  }

  export async function openFiles() {
    const p = await api.pickPaths(false, true, 'プレビューで開く Markdown ファイル（複数選択で比較）');
    if (p.length >= 2) await app.openCompare(p[0], p[1]);
    else if (p[0]) await app.openPreview(p[0]);
  }

  export async function compareFiles() {
    const a = await api.pickPaths(false, true, '左側（旧）のファイルを選択（2 つ同時に選ぶこともできます）');
    if (a.length === 0) return;
    if (a.length >= 2) return app.openCompare(a[0], a[1]);
    const b = await api.pickPaths(false, false, '右側（新）のファイルを選択');
    await app.openCompare(a[0], b[0] ?? null);
  }

  async function compareFolders() {
    const a = await api.pickPaths(true, false, '左側（旧）のフォルダを選択');
    if (!a[0]) return;
    const b = await api.pickPaths(true, false, '右側（新）のフォルダを選択');
    if (b[0]) await app.openFolderCompare(a[0], b[0]);
  }

  async function openFolder() {
    const a = await api.pickPaths(true, false, 'ツリーに表示するフォルダを選択');
    if (a[0]) {
      app.update('treeRoot', a[0]);
      app.setPane('left', true);
    }
  }

  function optionsMenu(e: MouseEvent) {
    const s = app.settings;
    drop(e, () => [
      { label: '空白の変更を無視', checked: s.ignoreWhitespace === 'change', action: () => app.update('ignoreWhitespace', s.ignoreWhitespace === 'change' ? 'none' : 'change') },
      { label: '空白をすべて無視', checked: s.ignoreWhitespace === 'all', action: () => app.update('ignoreWhitespace', s.ignoreWhitespace === 'all' ? 'none' : 'all') },
      { label: '大文字・小文字を無視', checked: s.ignoreCase, action: () => app.update('ignoreCase', !s.ignoreCase) },
      { label: '空行を無視', checked: s.ignoreBlankLines, action: () => app.update('ignoreBlankLines', !s.ignoreBlankLines) },
      { separator: true },
      { label: '同じ行を折りたたむ', checked: s.collapseUnchanged, action: () => app.update('collapseUnchanged', !s.collapseUnchanged) },
      { label: '右端で折り返す', checked: s.wordWrap, action: () => app.update('wordWrap', !s.wordWrap) },
      { separator: true },
      { label: '変化点を点滅しない', checked: s.blinkMode === 'off', action: () => app.update('blinkMode', 'off') },
      { label: '変化点を数回点滅', checked: s.blinkMode === 'finite', action: () => app.update('blinkMode', 'finite') },
      { label: '変化点を点滅し続ける', checked: s.blinkMode === 'infinite', action: () => app.update('blinkMode', 'infinite') },
      { separator: true },
      { label: '追加を緑で表示（削除は赤）', checked: s.diffColors === 'redgreen', action: () => app.update('diffColors', s.diffColors === 'redgreen' ? 'red' : 'redgreen') },
    ]);
  }

  /** patch：比較（左右あり）と手元のフォルダ比較で書き出せる */
  const canPatch = $derived((t?.kind === 'compare' && !!t.left && !!t.right) || (t?.kind === 'folder' && !!t.result && !t.gitlab));
  function exportPatch() {
    if (t?.kind === 'compare') app.exportPatch(t);
    else if (t?.kind === 'folder') app.controller()?.exportPatch?.();
  }
  /** patch の ▾：書き出しと β の機能の切り替え */
  function patchMenu(e: MouseEvent) {
    type Beta = typeof app.settings.patchBeta;
    const beta = (k: keyof Beta) => ({ checked: app.settings.patchBeta[k], action: () => app.update('patchBeta', { ...app.settings.patchBeta, [k]: !app.settings.patchBeta[k] }) });
    drop(e, () => [
      { label: '差分を patch で出力…', icon: 'export', action: exportPatch },
      { separator: true },
      { label: '名前の変更を検出（β）', ...beta('renames') },
      { label: 'バイナリの中身も書く（β）', ...beta('binary') },
      { label: '改行コードの違いも書く（β）', ...beta('eol') },
      { separator: true },
      { label: 'patch の設定…', icon: 'settings', action: () => onSettings?.('patch') },
    ]);
  }

  /** フォルダ比較の［表示］：ツリー表示・表示する結果・サブフォルダの開閉 */
  function folderMenu(e: MouseEvent) {
    drop(e, () => app.controller()?.viewMenu?.() ?? []);
  }
  const treeOn = $derived(app.settings.folderView.tree);
  /** 隠している項目があるか（気づけるよう、ボタンに色を付ける） */
  const hiding = $derived(t?.kind === 'folder' && Object.values(t.show).includes(false));

  /** ブックマークのメニュー：付ける・外す、次・前、付いている行の一覧（クリックで移動） */
  function bookmarkMenu(e: MouseEvent) {
    const c = app.controller();
    const list = c?.bookmarks?.() ?? [];
    drop(e, [
      { label: 'カーソルのある行に付ける／外す', icon: 'bookmark', shortcut: 'Ctrl+F2', action: () => c?.toggleBookmark?.() },
      { label: '次のブックマーク', icon: 'down', shortcut: 'F2', disabled: !list.length, action: () => c?.nextBookmark?.(1) },
      { label: '前のブックマーク', icon: 'up', shortcut: 'Shift+F2', disabled: !list.length, action: () => c?.nextBookmark?.(-1) },
      { separator: true },
      ...(list.length
        ? list.map((b): MenuItem => ({ label: `${b.side === 'left' ? '左' : '右'} ${b.line} 行目　${b.text || '（空行）'}`, icon: b.side === 'left' ? 'left' : 'right', action: () => c?.gotoBookmark?.(b.side, b.line) }))
        : [{ label: '付いていません（行番号の左をクリックでも付けられます）', disabled: true } as MenuItem]),
      { separator: true },
      { label: 'すべて外す', icon: 'trash', shortcut: 'Ctrl+Shift+F2', disabled: !list.length, action: () => c?.clearBookmarks?.() },
    ]);
  }

  function commentHere() {
    const c = app.controller()?.commentAtCursor?.();
    if (c && t) app.openCommentDialog(t.id, c);
    else app.toast('コメントする位置を本文でクリックしてから実行してください', 'info');
  }

</script>

<div class="cmdbar" role="toolbar" aria-label="コマンド">
  <button class="btn subtle pair" onclick={openMenu} data-tour="open" title="開く（ファイル・比較・フォルダ） (Ctrl+O)" aria-label="開く">
    <Icon name="folderOpen" /><span class="lb">開く</span><Icon name="chevronDown" size={12} />
  </button>

  <span class="div"></span>

  {#if t?.kind === 'preview'}
    <div class="seg" role="radiogroup" aria-label="表示切替" data-tour="views">
      <button class:on={t.pview === 'preview'} role="radio" aria-checked={t.pview === 'preview'} title="プレビュー (Ctrl+1)" aria-label="プレビュー" onclick={() => (t.pview = 'preview')}><Icon name="book" size={16} /></button>
      <button class:on={t.pview === 'source'} role="radio" aria-checked={t.pview === 'source'} title="Markdown ソース (Ctrl+2)" aria-label="ソース" onclick={() => (t.pview = 'source')}><Icon name="code" size={16} /></button>
      <button class:on={t.pview === 'split'} role="radio" aria-checked={t.pview === 'split'} title="ソースとプレビューを並べる (Ctrl+3)" aria-label="分割" onclick={() => (t.pview = 'split')}><Icon name="columns" size={16} /></button>
    </div>
  {/if}

  {#if canNav}
    <div class="grp" data-tour="nav">
      <button class="btn subtle icon" title="最初の差分 (Alt+Home)" onclick={() => app.controller()?.first()}><Icon name="first" /></button>
      <button class="btn subtle icon" title="前の差分 (Alt+↑)" onclick={() => app.controller()?.prev()}><Icon name="up" /></button>
      <span class="counter" title="現在の差分 / 差分の数">{counter}</span>
      <button class="btn subtle icon" title="次の差分 (Alt+↓)" onclick={() => app.controller()?.next()}><Icon name="down" /></button>
      <button class="btn subtle icon" title="最後の差分 (Alt+End)" onclick={() => app.controller()?.last()}><Icon name="last" /></button>
    </div>
    {#if t?.kind === 'compare'}
      <button class="btn subtle icon" title="ブックマーク（付ける・移動・一覧） (Ctrl+F2 / F2)" onclick={bookmarkMenu} data-tour="bookmark"><Icon name="bookmark" /></button>
    {/if}
    {#if t?.kind === 'compare' && t.view === 'text'}
      <div class="grp">
        <button class="btn subtle icon" title="右へコピー (Alt+→)" disabled={!app.settings.editMode} onclick={() => app.controller()?.copyToRight?.(false)}><Icon name="copyRight" /></button>
        <button class="btn subtle icon" title="左へコピー (Alt+←)" disabled={!app.settings.editMode} onclick={() => app.controller()?.copyToLeft?.(false)}><Icon name="copyLeft" /></button>
      </div>
    {/if}
  {/if}

  {#if isDocTab(t)}
    <span class="div"></span>
    <button class="btn subtle icon labeled" title="コメントを追加 (Ctrl+M)" aria-label="コメントを追加" onclick={commentHere} data-tour="comment"><Icon name="commentAdd" /><span class="lb">コメント</span></button>
    <button class="btn subtle icon" title="検索 (Ctrl+F)" onclick={() => onFind(false)}><Icon name="search" /></button>
    {#if app.settings.editMode}
      <button class="btn subtle icon" title="置換 (Ctrl+H / Ctrl+R)" onclick={() => onFind(true)}><Icon name="replace" /></button>
      <button class="btn subtle icon" title="保存 (Ctrl+S)" disabled={!tabDirty(t)} onclick={() => app.saveActive()}><Icon name="save" /></button>
    {/if}
  {/if}
  {#if t && t.kind !== 'select'}
    <button class="btn subtle icon" title="再読み込み (F5)" onclick={() => app.reloadActive()}><Icon name="refresh" /></button>
  {/if}
  {#if t?.kind === 'folder'}
    <span class="div"></span>
    <button class="btn subtle icon" class:on={treeOn} aria-pressed={treeOn} title="ツリー表示" aria-label="ツリー表示" onclick={() => app.update('folderView', { ...app.settings.folderView, tree: !treeOn })}><Icon name="tree" /></button>
    <button class="btn subtle icon" title="すべてのサブフォルダを展開" disabled={!treeOn || !t.result} onclick={() => app.controller()?.foldAll?.(true)}><Icon name="expandAll" /></button>
    <button class="btn subtle icon" title="すべてのサブフォルダを折りたたむ" disabled={!treeOn || !t.result} onclick={() => app.controller()?.foldAll?.(false)}><Icon name="collapseAll" /></button>
    <button class="btn subtle pair" class:on={hiding} title={hiding ? '表示（隠している項目があります）' : '表示（項目の切り替え・サブフォルダの開閉）'} aria-label="表示" onclick={folderMenu}><Icon name="eye" /><Icon name="chevronDown" size={12} /></button>
  {/if}
  {#if t?.kind === 'compare' && t.left && t.right}
    <button class="btn subtle icon" title="左右を入れ替え" onclick={() => app.swapSides(t)}><Icon name="swap" /></button>
    <button class="btn subtle icon" title="比較オプション（無視する差分・点滅など）" onclick={optionsMenu}><Icon name="filter" /></button>
  {/if}
  {#if canPatch}
    <div class="grp" data-tour="patch">
      <button class="btn subtle icon" title="差分を patch で出力（左が旧・右が新）" onclick={exportPatch}><Icon name="export" /></button>
      <button class="btn subtle icon narrow" title="patch のオプション（β の機能・設定）" aria-label="patch のオプション" onclick={patchMenu}><Icon name="chevronDown" size={12} /></button>
    </div>
  {/if}
  {#if isDocTab(t)}
    <button class="btn subtle icon" title="プレビューを別ウィンドウで開く (Ctrl+Shift+P)" onclick={onPopup} data-tour="popup"><Icon name="popup" /></button>
  {/if}

  <span class="sp"></span>

  {#if app.selectedLeft}
    <span class="chip" title="左側として選択中: {app.selectedLeft}">
      <Icon name="left" size={14} />左: {basename(app.selectedLeft)}
      <button class="x" title="選択を解除" onclick={() => app.selectLeft(null)}><Icon name="close" size={12} /></button>
    </span>
  {/if}
  <button class="btn subtle icon labeled" class:editing={app.settings.editMode} data-tour="editmode" aria-pressed={app.settings.editMode} title={app.settings.editMode ? '編集モード中（押すと閲覧専用に戻します）' : '閲覧専用（押すと編集モードにします）'} onclick={() => app.update('editMode', !app.settings.editMode)}><Icon name={app.settings.editMode ? 'edit' : 'lock'} /><span class="lb">{app.settings.editMode ? '編集中' : '閲覧専用'}</span></button>
  <button class="btn subtle icon" class:on={app.panes.left.on} aria-pressed={app.panes.left.on} title="フォルダツリー (Ctrl+B)" onclick={() => app.togglePane('left')}><Icon name="panelLeft" /></button>
  {#if t?.kind === 'compare'}
    <button class="btn subtle icon" class:on={t.view !== 'text'} aria-pressed={t.view !== 'text'} title="プレビュー差分（下に表示） (Ctrl+J)" onclick={() => app.toggleDiffPane(t)} data-tour="bottompane"><Icon name="panelBottom" /></button>
  {/if}
  {#if isDocTab(t)}
    <button class="btn subtle icon" class:on={app.panes.right.on} aria-pressed={app.panes.right.on} title="コメント一覧 (Ctrl+Shift+M)" onclick={() => app.togglePane('right')}><Icon name="panelRight" /></button>
  {/if}
  <div class="fixed">
    <span class="div"></span>
    <button class="btn subtle icon" title="使い方 (F1)" onclick={() => (app.overlay = 'help')} data-tour="help"><Icon name="help" /></button>
    <button class="btn subtle icon" title="設定 (Ctrl+,)" onclick={() => (app.overlay = 'settings')} data-tour="settings"><Icon name="settings" /></button>
  </div>
</div>

<style>
  .cmdbar {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 44px;
    padding: 0 8px;
    background: var(--bg1);
    border-bottom: 1px solid var(--stroke2);
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    container: cmdbar / inline-size;
  }
  /* よく使うボタン（開く・コメント・編集モード）は名前も出す。幅が足りないときはアイコンだけにする */
  .lb {
    font-size: 13px;
  }
  .btn.labeled {
    padding: 5px 8px 5px 6px;
  }
  @container cmdbar (max-width: 1100px) {
    .lb {
      display: none;
    }
    .btn.labeled {
      padding: 5px;
    }
  }
  /* ほかのボタンはアイコンだけ（名前はツールチップ）。幅が足りないときは間を詰める */
  @container cmdbar (max-width: 900px) {
    .div {
      margin: 0 3px;
    }
    .grp {
      margin-left: 0;
    }
    .btn.icon:not(.narrow) {
      min-width: 28px;
      width: 28px;
    }
  }
  /* ［使い方］［設定］：それでも足りない幅では右端に固定し、ほかのボタンを横スクロールさせる */
  .fixed {
    display: flex;
    align-items: center;
    flex: none;
    position: sticky;
    right: -8px;
    height: 100%;
    padding-right: 8px;
    margin-right: -8px;
    background: var(--bg1);
  }
  .div {
    width: 1px;
    height: 20px;
    margin: 0 6px;
    background: var(--stroke2);
    flex: none;
  }
  .sp {
    flex: 1;
    min-width: 8px;
  }
  .grp {
    display: flex;
    align-items: center;
    gap: 0;
    margin-left: 6px;
  }
  .btn.pair {
    gap: 2px;
    padding: 0 6px;
  }
  .btn.icon.narrow {
    min-width: 20px;
    width: 20px;
    padding: 0;
  }
  .counter {
    min-width: 64px;
    text-align: center;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--fg2);
  }
  .seg {
    display: flex;
    padding: 2px;
    border-radius: var(--radius-l);
    background: var(--bg4);
    flex: none;
  }
  .seg button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg2);
    white-space: nowrap;
  }
  .seg button:hover {
    color: var(--fg1);
  }
  .seg button.on {
    background: var(--bg1);
    color: var(--brand-fg);
    font-weight: 600;
    box-shadow: var(--shadow2);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    max-width: 260px;
    padding: 0 4px 0 8px;
    border-radius: 13px;
    background: var(--brand-bg2);
    color: var(--brand-fg);
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    flex: none;
  }
  .x {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: inherit;
  }
  .x:hover {
    background: var(--bg-hover);
  }
  .btn.editing {
    color: var(--warning);
    background: var(--warning-bg);
  }
  .btn {
    flex: none;
    white-space: nowrap;
  }
</style>
