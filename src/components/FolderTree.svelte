<script lang="ts">
  /**
   * 左列：フォルダツリー。
   * 開いたフォルダだけを読み込む遅延ツリーで、表示中の行だけを描画する（数千ファイルでも軽い）。
   */
  import { untrack } from 'svelte';
  import { api, basename, dirname } from '../lib/api';
  import { app, isDocTab } from '../lib/state/app.svelte';
  import type { DirEntryInfo } from '../lib/types';
  import { filterTree, type ExtFilter } from '../lib/fileFilter';
  import FileFilterBar from './FileFilterBar.svelte';
  import Icon from './Icon.svelte';
  import LeftViews from './LeftViews.svelte';
  import { tl } from '../lib/i18n.svelte';

  const ROW_H = 28;

  let children = $state.raw<Record<string, DirEntryInfo[]>>({});
  let expanded = $state.raw<Record<string, boolean>>({});
  let loading = $state.raw<Record<string, boolean>>({});
  let errors = $state.raw<Record<string, string>>({});
  let sel = $state<string | null>(null);
  let scrollTop = $state(0);
  let viewH = $state(400);
  let list = $state<HTMLDivElement>(null!);

  const root = $derived(app.settings.treeRoot);
  /** 拡張子の絞り込み（設定に保存）と名前の絞り込み（起動中のみ） */
  const ext = $derived(app.settings.treeFilter);
  let nameQuery = $state('');
  /** Markdown のみのときは Rust 側で絞り込み、それ以外はすべて取得して画面側で絞り込む */
  const fetchAll = $derived(ext.mode !== 'md');

  interface Row {
    e: DirEntryInfo;
    depth: number;
  }

  const rows = $derived.by((): Row[] => {
    if (!root) return [];
    return filterTree(
      root,
      (k) => children[k],
      (e) => ({ key: e.path, name: e.name, isDir: e.isDir }),
      (k) => !!expanded[k],
      ext,
      nameQuery,
    ).map((r) => ({ e: r.item, depth: r.depth }));
  });

  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW_H) - 8));
  const end = $derived(Math.min(rows.length, Math.ceil((scrollTop + viewH) / ROW_H) + 8));
  const openPaths = $derived.by(() => {
    const t = app.active;
    const s = new Set<string>();
    if (isDocTab(t)) {
      if (t.kind === 'preview') s.add(t.doc.path);
      else for (const d of [t.left, t.right]) if (d) s.add(d.path);
    }
    return s;
  });

  async function load(path: string, force = false) {
    if (!force && children[path]) return;
    loading = { ...loading, [path]: true };
    try {
      const list = await api.listDir(path, fetchAll);
      children = { ...children, [path]: list };
      const { [path]: _, ...rest } = errors;
      errors = rest;
    } catch (e) {
      errors = { ...errors, [path]: String(e) };
      children = { ...children, [path]: [] };
    } finally {
      const { [path]: _, ...rest } = loading;
      loading = rest;
    }
  }

  async function refreshAll() {
    const open = [root, ...Object.keys(expanded).filter((k) => expanded[k])];
    children = {};
    for (const p of open) if (p) await load(p, true);
  }

  // ルートや表示対象が変わったら読み直す（状態の読み書きは追跡しない）
  $effect(() => {
    const r = root;
    void fetchAll;
    untrack(() => {
      children = {};
      expanded = {};
      if (r) load(r, true);
    });
  });

  async function toggle(e: DirEntryInfo, force?: boolean) {
    const next = force ?? !expanded[e.path];
    expanded = { ...expanded, [e.path]: next };
    if (next) await load(e.path);
  }

  async function pickRoot() {
    const p = await api.pickPaths(true, false, tl('ツリーに表示するフォルダを選択'));
    if (p[0]) app.update('treeRoot', p[0]);
  }

  function goUp() {
    const up = dirname(root);
    if (up && up !== root) app.update('treeRoot', up);
  }

  function activate(e: DirEntryInfo) {
    sel = e.path;
    if (e.isDir) toggle(e);
    else app.handleDrop([e.path], null);
  }

  function menu(ev: MouseEvent, e: DirEntryInfo) {
    ev.preventDefault();
    ev.stopPropagation();
    sel = e.path;
    const t = app.active;
    const left = app.selectedLeft;
    const waiting = t?.kind === 'compare';
    const items = e.isDir
      ? [
          { label: tl('このフォルダをツリーの最上位にする'), icon: 'folderOpen' as const, action: () => app.update('treeRoot', e.path) },
          { label: tl('このフォルダの中を検索'), icon: 'search' as const, action: () => app.openSearch(e.path) },
          { separator: true },
          { label: tl('左側として選択'), icon: 'left' as const, action: () => app.selectLeft(e.path) },
          {
            label: left && left !== e.path ? tl('比較（左：{basename}）', { basename: basename(left) }) : tl('比較…'),
            icon: 'folderCompare' as const,
            action: () => app.compareWithSelected(e.path),
          },
          { separator: true },
          { label: tl('エクスプローラーで表示'), icon: 'external' as const, action: () => api.revealInExplorer(e.path) },
          { label: tl('パスをコピー'), icon: 'copy' as const, action: () => navigator.clipboard.writeText(e.path) },
        ]
      : [
          { label: tl('プレビューで開く'), icon: 'book' as const, shortcut: 'Enter', action: () => app.openPreview(e.path) },
          { separator: true },
          { label: tl('左側として選択'), icon: 'left' as const, action: () => app.selectLeft(e.path) },
          {
            label: left && left !== e.path ? tl('比較（左：{basename}）', { basename: basename(left) }) : tl('比較…'),
            icon: 'compare' as const,
            action: () => app.compareWithSelected(e.path),
          },
          { label: tl('現在の比較の左側に設定'), icon: 'copyLeft' as const, disabled: !waiting, action: () => t?.kind === 'compare' && app.setCompareSide(t, 'left', e.path) },
          { label: tl('現在の比較の右側に設定'), icon: 'copyRight' as const, disabled: !waiting, action: () => t?.kind === 'compare' && app.setCompareSide(t, 'right', e.path) },
          { separator: true },
          { label: tl('エクスプローラーで表示'), icon: 'external' as const, action: () => api.revealInExplorer(e.path) },
          { label: tl('パスをコピー'), icon: 'copy' as const, action: () => navigator.clipboard.writeText(e.path) },
        ];
    app.openMenu(ev.clientX, ev.clientY, items);
  }

  function onKey(ev: KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey) return;
    const i = rows.findIndex((r) => r.e.path === sel);
    const cur = rows[i];
    let ni = i;
    switch (ev.key) {
      case 'ArrowDown':
        ni = Math.min(rows.length - 1, i + 1);
        break;
      case 'ArrowUp':
        ni = Math.max(0, i - 1);
        break;
      case 'Home':
        ni = 0;
        break;
      case 'End':
        ni = rows.length - 1;
        break;
      case 'ArrowRight':
        if (cur?.e.isDir && !expanded[cur.e.path]) toggle(cur.e, true);
        else ni = Math.min(rows.length - 1, i + 1);
        break;
      case 'ArrowLeft':
        if (cur?.e.isDir && expanded[cur.e.path]) toggle(cur.e, false);
        else {
          const parent = cur ? dirname(cur.e.path) : '';
          const pi = rows.findIndex((r) => r.e.path === parent);
          if (pi >= 0) ni = pi;
        }
        break;
      case 'Enter':
        if (cur) activate(cur.e);
        break;
      case 'ContextMenu':
        if (cur) {
          const el = list.querySelector(`[data-i="${i}"]`) as HTMLElement | null;
          const r = el?.getBoundingClientRect();
          menu(new MouseEvent('contextmenu', { clientX: (r?.left ?? 0) + 40, clientY: (r?.bottom ?? 0) }), cur.e);
        }
        break;
      default:
        return;
    }
    ev.preventDefault();
    if (ni !== i && rows[ni]) {
      sel = rows[ni].e.path;
      const top = ni * ROW_H;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (top + ROW_H > list.scrollTop + list.clientHeight) list.scrollTop = top + ROW_H - list.clientHeight;
    }
  }
</script>

<nav class="tree" data-tour="tree" aria-label={tl('フォルダツリー')}>
  <header>
    <LeftViews />
    <span class="sp"></span>
    <button class="btn subtle icon small" title={tl('フォルダを開く')} onclick={pickRoot}><Icon name="folderOpen" size={16} /></button>
    <button class="btn subtle icon small" title={tl('最新の情報に更新')} onclick={refreshAll} disabled={!root}><Icon name="refresh" size={16} /></button>
    <button class="btn subtle icon small" title={tl('閉じる (Ctrl+B)')} onclick={() => app.setPane('left', false)}><Icon name="close" size={16} /></button>
  </header>
  <div data-tour="tree-filter"><FileFilterBar idPrefix="tree" {ext} bind:name={nameQuery} onExt={(f: ExtFilter) => app.update('treeFilter', f)} /></div>

  {#if !root}
    <div class="empty">
      <Icon name="folderOpen" size={32} />
      <p class="muted">{tl('Markdown 資料のあるフォルダを開くと、ここに一覧が表示されます。')}</p>
      <button class="btn primary" onclick={pickRoot}><Icon name="folderOpen" size={16} />{tl('フォルダを開く')}</button>
      <p class="muted small">{tl('フォルダをウィンドウへドラッグ＆ドロップしても開けます。')}</p>
    </div>
  {:else}
    <div class="crumb" title={root}>
      <button class="btn subtle icon small" title={tl('親フォルダへ')} onclick={goUp}><Icon name="up" size={14} /></button>
      <span class="path">{basename(root) || root}</span>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class="list"
      role="tree"
      tabindex="0"
      bind:this={list}
      bind:clientHeight={viewH}
      onscroll={() => (scrollTop = list.scrollTop)}
      onkeydown={onKey}
    >
      {#if loading[root] && !children[root]}
        <div class="muted pad">{tl('読み込み中…')}</div>
      {:else if errors[root]}
        <div class="err pad">{errors[root]}</div>
      {:else if rows.length === 0}
        <div class="muted pad">{nameQuery.trim() ? tl('名前に一致するファイルがありません') : ext.mode === 'md' ? tl('Markdown ファイルがありません') : tl('条件に合うファイルがありません')}</div>
      {/if}
      <div class="spacer" style="height:{rows.length * ROW_H}px">
        {#each rows.slice(start, end) as r, k (r.e.path)}
          {@const i = start + k}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            class="row"
            role="treeitem"
            tabindex="-1"
            aria-selected={sel === r.e.path}
            aria-expanded={r.e.isDir ? !!expanded[r.e.path] : undefined}
            data-i={i}
            class:sel={sel === r.e.path}
            class:open={openPaths.has(r.e.path)}
            class:left={app.selectedLeft === r.e.path}
            class:dim={!r.e.isDir && !r.e.isMarkdown}
            style="top:{i * ROW_H}px;padding-left:{6 + r.depth * 14}px"
            title={r.e.path}
            onclick={() => {
              sel = r.e.path;
              if (r.e.isDir) toggle(r.e);
            }}
            ondblclick={() => !r.e.isDir && activate(r.e)}
            oncontextmenu={(ev) => menu(ev, r.e)}
          >
            {#if r.e.isDir}
              <span class="chev"><Icon name={expanded[r.e.path] ? 'chevronDown' : 'chevronRight'} size={12} /></span>
              <Icon name={expanded[r.e.path] ? 'folderOpen' : 'folder'} size={16} class="ic-folder" />
            {:else}
              <span class="chev"></span>
              <Icon name={r.e.isMarkdown ? 'fileMd' : 'file'} size={16} class={r.e.isMarkdown ? 'ic-md' : ''} />
            {/if}
            <span class="name">{r.e.name}</span>
            {#if loading[r.e.path]}<span class="muted small">…</span>{/if}
            {#if app.selectedLeft === r.e.path}<span class="tag" title={tl('左側として選択中')}>{tl('左')}</span>{/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}
</nav>

<style>
  .tree {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg2);
    min-width: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 8px 6px 8px 8px;
    border-bottom: 1px solid var(--stroke2);
    container: lhead-tree / inline-size;
  }
  .sp {
    flex: 1;
  }
  .crumb {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    font-weight: 600;
    font-size: 13px;
    border-bottom: 1px solid var(--stroke2);
  }
  .path {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .list {
    position: relative;
    flex: 1;
    overflow: auto;
    outline: none;
  }
  .list:focus-visible .row.sel {
    outline: 2px solid var(--brand-stroke);
    outline-offset: -2px;
  }
  .spacer {
    position: relative;
  }
  .row {
    position: absolute;
    left: 0;
    right: 0;
    height: 28px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding-right: 8px;
    white-space: nowrap;
    cursor: default;
    border-radius: var(--radius-m);
    margin: 0 4px;
  }
  .row:hover {
    background: var(--bg-hover);
  }
  .row.sel {
    background: var(--bg-selected);
  }
  .row.open .name {
    font-weight: 700;
    color: var(--brand-fg);
  }
  .row.dim {
    color: var(--fg3);
  }
  .chev {
    width: 12px;
    flex: none;
    color: var(--fg3);
    display: inline-flex;
  }
  .row :global(.ic-folder) {
    color: #c19c00;
  }
  .row :global(.ic-md) {
    color: var(--brand-fg);
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tag {
    margin-left: auto;
    font-size: 10px;
    font-weight: 700;
    padding: 0 5px;
    border-radius: var(--radius-m);
    color: #fff;
    background: var(--brand);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 32px 18px;
    text-align: center;
    color: var(--fg3);
  }
  .small {
    font-size: 12px;
  }
  .pad {
    padding: 12px 16px;
  }
  .err {
    color: var(--danger);
  }
</style>
