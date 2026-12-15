<script lang="ts">
  /**
   * 左の欄の［検索］：フォルダの中のファイルを文字で探し、結果を一覧から開く。
   * 探すのは PC の中だけ（Rust 側で読む。どこへも送らない）。結果はタブを切り替えても残す。
   */
  import { tick } from 'svelte';
  import { api, basename, dirname } from '../lib/api';
  import { app } from '../lib/state/app.svelte';
  import { parseExts, type ExtMode } from '../lib/fileFilter';
  import { searchSummary } from '../lib/searchSample';
  import type { SearchFile, SearchHit } from '../lib/types';
  import Icon from './Icon.svelte';
  import LeftViews from './LeftViews.svelte';
  import LoadProgress from './LoadProgress.svelte';
  import { tl } from '../lib/i18n.svelte';

  const s = app.search;
  let input = $state<HTMLInputElement>(null!);
  let list = $state<HTMLDivElement>(null!);
  const r = $derived(s.result);
  const root = $derived(s.root || app.settings.treeRoot);
  const invalidExt = $derived(s.ext.mode === 'custom' && s.ext.exts.trim() !== '' && parseExts(s.ext.exts).length === 0);

  // ［検索］を開いたら、探す文字の欄へ
  $effect(() => {
    if (s.focus) void tick().then(() => input?.select());
  });

  /** 一覧の行（ファイルと、その中の一致）。閉じたファイルの一致は出さない */
  interface Row {
    f: SearchFile;
    h: SearchHit | null;
    i: number;
  }
  const rows = $derived.by(() => {
    const out: Row[] = [];
    if (!r) return out;
    const closed = new Set(s.collapsed);
    for (const f of r.files) {
      out.push({ f, h: null, i: -1 });
      if (!closed.has(f.path)) f.hits.forEach((h, i) => out.push({ f, h, i }));
    }
    return out;
  });
  const isSel = (row: Row) => s.sel?.path === row.f.path && s.sel.i === row.i;

  function toggle(f: SearchFile) {
    s.collapsed = s.collapsed.includes(f.path) ? s.collapsed.filter((p) => p !== f.path) : [...s.collapsed, f.path];
  }
  function foldAll(open: boolean) {
    s.collapsed = open ? [] : (r?.files.map((f) => f.path) ?? []);
  }
  function open(row: Row) {
    void app.openSearchHit(row.f, row.h);
  }
  async function pickFolder() {
    const [dir] = await api.pickPaths(true, false, tl('探すフォルダを選択'));
    if (!dir) return;
    if (s.demo) app.endSearchDemo();
    s.root = dir;
    s.result = null;
  }
  function useTreeRoot() {
    if (s.demo) app.endSearchDemo();
    s.root = app.settings.treeRoot;
    s.result = null;
  }
  function onQueryKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void app.runSearch();
    } else if (e.key === 'Escape' && s.loading) {
      e.stopPropagation();
      app.cancelSearch();
    } else if (e.key === 'ArrowDown' && rows.length) {
      e.preventDefault();
      s.sel = { path: rows[0].f.path, i: rows[0].i };
      list?.focus();
    }
  }
  function onListKey(e: KeyboardEvent) {
    if (!rows.length) return;
    const at = rows.findIndex(isSel);
    const cur = rows[at];
    let ni = at;
    if (e.key === 'ArrowDown') ni = Math.min(rows.length - 1, at + 1);
    else if (e.key === 'ArrowUp') ni = Math.max(0, at - 1);
    else if (e.key === 'Enter' && cur) {
      e.preventDefault();
      if (cur.h) open(cur);
      else toggle(cur.f);
      return;
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && cur && !cur.h) {
      const closed = s.collapsed.includes(cur.f.path);
      if (closed === (e.key === 'ArrowRight')) toggle(cur.f);
      e.preventDefault();
      return;
    } else return;
    e.preventDefault();
    const n = rows[ni];
    s.sel = { path: n.f.path, i: n.i };
    void tick().then(() => list?.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' }));
  }
  function menu(e: MouseEvent, row: Row) {
    e.preventDefault();
    s.sel = { path: row.f.path, i: row.i };
    const line = row.h ? `${row.h.pre}${row.h.hit}${row.h.post}` : '';
    app.openMenu(e.clientX, e.clientY, [
      { label: row.h ? tl('この場所を開く') : tl('プレビューで開く'), icon: 'book', shortcut: 'Enter', action: () => open(row) },
      { separator: true },
      ...(row.h ? [{ label: tl('この行をコピー'), icon: 'copy' as const, action: () => navigator.clipboard.writeText(line) }] : []),
      { label: tl('パスをコピー'), icon: 'copy', action: () => navigator.clipboard.writeText(row.f.path) },
      { label: tl('エクスプローラーで表示'), icon: 'external', disabled: !!s.demo, action: () => api.revealInExplorer(row.f.path) },
      { separator: true },
      { label: tl('すべて開く'), action: () => foldAll(true) },
      { label: tl('すべて閉じる'), action: () => foldAll(false) },
    ]);
  }
  const setMode = (mode: ExtMode) => (s.ext = { ...s.ext, mode });
</script>

<nav class="sp" data-tour="search" aria-label={tl('フォルダの中の検索')}>
  <header>
    <LeftViews />
    <span class="grow"></span>
    <button class="btn subtle icon small" title={tl('閉じる (Ctrl+B)')} onclick={() => app.setPane('left', false)}><Icon name="close" size={16} /></button>
  </header>

  <div class="form">
    <div class="q">
      <Icon name="search" size={14} />
      <input
        bind:this={input}
        class="input"
        type="search"
        spellcheck="false"
        placeholder={tl('フォルダの中を検索')}
        aria-label={tl('探す文字')}
        title={tl('Enter で検索します')}
        bind:value={s.query}
        onkeydown={onQueryKey}
      />
      <button class="tg" class:on={s.caseSensitive} aria-pressed={s.caseSensitive} title={tl('大文字と小文字を区別')} onclick={() => (s.caseSensitive = !s.caseSensitive)}>Aa</button>
      <button class="tg word" class:on={s.wholeWord} aria-pressed={s.wholeWord} title={tl('単語単位で探す')} onclick={() => (s.wholeWord = !s.wholeWord)}>ab</button>
      <button class="tg" class:on={s.regexp} aria-pressed={s.regexp} title={tl('正規表現で探す')} onclick={() => (s.regexp = !s.regexp)}>.*</button>
    </div>
    <div class="line">
      <select class="input sel" aria-label={tl('探すファイル')} value={s.ext.mode} onchange={(e) => setMode((e.currentTarget as HTMLSelectElement).value as ExtMode)}>
        <option value="md">{tl('Markdown のみ')}</option>
        <option value="all">{tl('すべてのファイル')}</option>
        <option value="custom">{tl('拡張子を指定…')}</option>
      </select>
      {#if s.ext.mode === 'custom'}
        <input class="input grow" class:bad={invalidExt} spellcheck="false" placeholder={tl('例: md, txt')} aria-label={tl('探す拡張子')} bind:value={s.ext.exts} />
      {/if}
      <label class="chk" title={tl('サブフォルダの中も探す')}><input type="checkbox" bind:checked={s.recursive} />{tl('サブフォルダ')}</label>
    </div>
    <div class="line">
      <button class="btn subtle small folder" title={root ? tl('探すフォルダ：{root}\n押すと別のフォルダを選べます', { root }) : tl('フォルダを選択')} onclick={pickFolder}>
        <Icon name="folderOpen" size={14} /><span class="path">{root ? basename(root) || root : tl('フォルダを選択…')}</span>
      </button>
      {#if s.root && app.settings.treeRoot && s.root !== app.settings.treeRoot}
        <button class="btn subtle small" title={tl('フォルダツリーのフォルダ（{treeRoot}）を探す', { treeRoot: app.settings.treeRoot })} onclick={useTreeRoot}>{tl('ツリーのフォルダ')}</button>
      {/if}
      <span class="grow"></span>
      {#if s.loading}
        <button class="btn small" onclick={() => app.cancelSearch()}>{tl('中止')}</button>
      {:else}
        <button class="btn primary small" disabled={!s.query.trim() || !root} onclick={() => app.runSearch()}><Icon name="search" size={14} />{tl('検索')}</button>
      {/if}
    </div>
  </div>

  {#if s.loading}
    <div class="prog"><LoadProgress compact progress={s.progress} label={tl('ファイルを検索中')} oncancel={() => app.cancelSearch()} /></div>
  {/if}
  {#if s.error}<div class="msg err" role="alert"><Icon name="warning" size={14} />{s.error}</div>{/if}
  {#if r && !s.loading}
    <div class="sum" aria-live="polite">
      <span class="muted">{searchSummary(r)}</span>
      {#if r.skipped}<span class="muted" title={tl('大きすぎる・文字でない・読めないファイル')}>{tl('（{skipped} 件は読めず）', { skipped: r.skipped })}</span>{/if}
      <span class="grow"></span>
      {#if r.files.length}
        <button class="btn subtle icon small" title={tl('すべて開く')} onclick={() => foldAll(true)}><Icon name="chevronDown" size={14} /></button>
        <button class="btn subtle icon small" title={tl('すべて閉じる')} onclick={() => foldAll(false)}><Icon name="chevronRight" size={14} /></button>
      {/if}
    </div>
  {/if}

  {#if !root}
    <div class="empty muted">
      <Icon name="folderOpen" size={28} />
      <p>{tl('探すフォルダを選んでください')}</p>
      <button class="btn primary small" onclick={pickFolder}><Icon name="folderOpen" size={14} />{tl('フォルダを選択')}</button>
    </div>
  {:else if !r && !s.loading && !s.error}
    <div class="empty muted">
      <Icon name="search" size={28} />
      <p>{tl('文字を入れて Enter')}</p>
      <p class="small">{tl('押すとその場所を開きます')}</p>
    </div>
  {:else if r}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="list" role="tree" aria-label={tl('検索結果')} tabindex="0" bind:this={list} onkeydown={onListKey}>
      {#each rows as row (row.f.path + ':' + row.i)}
        {#if !row.h}
          <div
            class="row file"
            class:sel={isSel(row)}
            role="treeitem"
            aria-selected={isSel(row)}
            aria-expanded={!s.collapsed.includes(row.f.path)}
            tabindex="-1"
            title={row.f.path}
            onclick={() => {
              s.sel = { path: row.f.path, i: -1 };
              toggle(row.f);
            }}
            ondblclick={() => open(row)}
            onkeydown={() => {}}
            oncontextmenu={(e) => menu(e, row)}
          >
            <span class="chev"><Icon name={s.collapsed.includes(row.f.path) ? 'chevronRight' : 'chevronDown'} size={12} /></span>
            <Icon name="fileMd" size={16} class="ic-md" />
            <span class="name">{basename(row.f.relPath)}</span>
            <span class="dir">{dirname(row.f.relPath)}</span>
            <span class="badge" title={tl('{count} か所', { count: row.f.count })}>{row.f.count}</span>
          </div>
        {:else}
          <div
            class="row hit"
            class:sel={isSel(row)}
            role="treeitem"
            aria-selected={isSel(row)}
            tabindex="-1"
            title={tl('押すとこの場所を開きます')}
            onclick={() => open(row)}
            onkeydown={() => {}}
            oncontextmenu={(e) => menu(e, row)}
          >
            <span class="ln">{row.h.line}</span>
            <span class="tx">{row.h.pre}<mark>{row.h.hit}</mark>{row.h.post}</span>
          </div>
        {/if}
      {/each}
      {#if r.files.some((f) => f.count > f.hits.length)}
        <p class="more muted small">{tl('一致が多いファイルは、先頭の {max} か所だけ出しています', { max: Math.max(...r.files.map((f) => f.hits.length)) })}</p>
      {/if}
    </div>
  {/if}
</nav>

<style>
  .sp {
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
    container: lhead-search / inline-size;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-bottom: 1px solid var(--stroke2);
  }
  .q {
    display: flex;
    align-items: center;
    gap: 2px;
    color: var(--fg3);
  }
  .q input {
    flex: 1;
    min-width: 0;
    height: 30px;
    margin-left: 4px;
  }
  .tg {
    width: 28px;
    height: 28px;
    flex: none;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: var(--fg2);
    font: 600 12px/1 var(--code-font, monospace);
    cursor: pointer;
  }
  .tg.word {
    text-decoration: underline;
  }
  .tg:hover {
    background: var(--bg-hover);
  }
  .tg.on {
    background: var(--brand-bg-subtle, var(--bg-selected));
    border-color: var(--brand-stroke);
    color: var(--brand-fg);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 12px;
  }
  .sel.input {
    width: auto;
    height: 28px;
    font-size: 12px;
  }
  .line .input.grow {
    height: 28px;
  }
  .bad {
    border-color: var(--danger);
  }
  .chk {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .folder {
    min-width: 0;
    max-width: 60%;
  }
  .path {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .prog {
    padding: 6px 8px;
  }
  .msg {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    font-size: 12px;
  }
  .msg.err {
    color: var(--danger);
  }
  .sum {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px 6px 2px 10px;
    font-size: 12px;
    min-height: 28px;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    outline: none;
    padding-bottom: 8px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 24px;
    padding: 1px 8px 1px 6px;
    font-size: 13px;
    cursor: pointer;
    content-visibility: auto;
    contain-intrinsic-size: auto 24px;
  }
  .row:hover {
    background: var(--bg-hover);
  }
  .row.sel {
    background: var(--bg-selected);
    box-shadow: inset 3px 0 0 var(--brand);
  }
  .list:focus-visible .row.sel {
    outline: 1px solid var(--brand-stroke);
    outline-offset: -1px;
  }
  .chev {
    width: 14px;
    display: inline-flex;
    justify-content: center;
    color: var(--fg3);
    flex: none;
  }
  .name {
    font-weight: 600;
    white-space: nowrap;
  }
  .dir {
    flex: 1;
    min-width: 0;
    color: var(--fg3);
    font-size: 11px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .badge {
    flex: none;
    min-width: 18px;
    padding: 0 5px;
    border-radius: 9px;
    background: var(--bg3, var(--bg1));
    color: var(--fg2);
    font-size: 11px;
    text-align: center;
  }
  .hit {
    padding-left: 24px;
    align-items: baseline;
  }
  .ln {
    flex: none;
    min-width: 3.4em;
    text-align: right;
    color: var(--fg3);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .tx {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 12px;
  }
  mark {
    background: color-mix(in srgb, #f7c948 55%, transparent);
    color: inherit;
    border-radius: 2px;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 32px 16px;
    text-align: center;
  }
  .empty p {
    margin: 0;
  }
  .small {
    font-size: 12px;
  }
  .more {
    padding: 6px 12px;
    margin: 0;
  }
</style>
