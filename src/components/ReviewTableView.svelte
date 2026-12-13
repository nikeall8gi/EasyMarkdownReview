<script lang="ts">
  /**
   * レビュー結果の一覧表：いくつもの文書のコメントを 1 つの表にまとめ、絞り込んで CSV に書き出す。
   * 行をダブルクリックすると、その文書を開いてコメントを選ぶ。
   */
  import { api } from '../lib/api';
  import { app, type ReviewTab } from '../lib/state/app.svelte';
  import { fmtDate, lineLabel } from '../lib/exportMd';
  import { filterReviewRows, reviewChoices, reviewCsvFileName, reviewTableCsv, sideText, sortReviewRows, statusText, type ReviewRow, type ReviewSortKey } from '../lib/reviewTable';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { tab }: { tab: ReviewTab } = $props();

  const all = $derived(tab.rows ?? []);
  const shown = $derived(sortReviewRows(filterReviewRows(all, tab.filter), tab.sort.key, tab.sort.desc));
  const openCount = $derived(all.filter((r) => r.c.status !== 'done').length);
  const cats = $derived(reviewChoices(all, (c) => c.categoryName));
  const authors = $derived(reviewChoices(all, (c) => c.author));
  const filtering = $derived(tab.filter.status !== 'all' || !!tab.filter.category || !!tab.filter.author || !!tab.filter.text.trim());
  let selected = $state(-1);

  const color = (r: ReviewRow) => app.settings.categories.find((x) => x.id === r.c.categoryId || x.name === r.c.categoryName)?.color ?? '#9aa0a6';

  function setSource(s: ReviewTab['source']) {
    if (tab.source === s) return;
    tab.source = s;
    tab.rows = null;
    selected = -1;
    if (s === 'folder' && !tab.folder) return void pickFolder();
    void app.loadReviewTable(tab.id);
  }
  async function pickFolder() {
    const [dir] = await api.pickPaths(true, false, tl('レビュー md（名前_レビュー_日付.md）のあるフォルダを選択'));
    if (!dir) return;
    tab.folder = dir;
    tab.rows = null;
    void app.loadReviewTable(tab.id);
  }
  function sortBy(key: ReviewSortKey) {
    tab.sort = { key, desc: tab.sort.key === key ? !tab.sort.desc : key === 'date' };
  }
  async function exportCsv() {
    try {
      const saved = await api.exportCsv(reviewCsvFileName(), reviewTableCsv(shown));
      if (saved) app.toast(tl('書き出しました（{length} 件）：{saved}', { length: shown.length, saved }), 'success', 5000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }
  function onKey(e: KeyboardEvent) {
    if (!shown.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      selected = Math.max(0, Math.min(shown.length - 1, selected + (e.key === 'ArrowDown' ? 1 : -1)));
      document.getElementById(`rv-row-${selected}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && shown[selected]) {
      e.preventDefault();
      void app.openReviewRow(shown[selected]);
    }
  }
  function menu(e: MouseEvent, r: ReviewRow, i: number) {
    e.preventDefault();
    selected = i;
    app.openMenu(e.clientX, e.clientY, [
      { label: tl('文書を開いてコメントを選ぶ'), icon: 'goTo', shortcut: 'Enter', disabled: !r.open, action: () => app.openReviewRow(r) },
      { label: tl('コメントをコピー'), icon: 'copy', action: () => navigator.clipboard.writeText(`[${r.c.categoryName}] ${r.doc} ${lineLabel(r.c)}\n> ${r.c.quote}\n${r.c.body}`) },
      { separator: true },
      { label: tl('表示中の一覧を CSV に書き出す…'), icon: 'export', disabled: !shown.length, action: exportCsv },
    ]);
  }
  const arrow = (k: ReviewSortKey) => (tab.sort.key === k ? (tab.sort.desc ? '▼' : '▲') : '');
</script>

{#snippet head(label: string, key: ReviewSortKey | null)}
  {#if key}
    <th><button class="sort" title={tl('{label}で並べ替え', { label })} onclick={() => sortBy(key)}>{label}<span class="ar">{arrow(key)}</span></button></th>
  {:else}
    <th>{label}</th>
  {/if}
{/snippet}

<div class="rv" data-tour="review-table">
  <div class="bar">
    <div class="seg" role="tablist" aria-label={tl('読み込むコメント')}>
      <button class="btn small" class:on={tab.source === 'pc'} role="tab" aria-selected={tab.source === 'pc'} disabled={tab.demo} title={tl('この PC で書いたコメントを、すべての文書から集めます')} onclick={() => setSource('pc')}><Icon name="comment" size={16} />{tl('この PC のコメント')}</button>
      <button class="btn small" class:on={tab.source === 'folder'} role="tab" aria-selected={tab.source === 'folder'} disabled={tab.demo} title={tl('各自が書き出したレビュー md を、フォルダから集めます')} onclick={() => setSource('folder')}><Icon name="folder" size={16} />{tl('フォルダのレビュー md')}</button>
    </div>
    {#if tab.source === 'folder'}
      <button class="btn small addr" title={tab.folder || tl('フォルダを選択')} onclick={pickFolder}><Icon name="folderOpen" size={16} /><span class="path">{tab.folder || tl('フォルダを選択…')}</span></button>
    {/if}
    <span class="sp"></span>
    <button class="btn small" disabled={!shown.length} title={tl('表示中の一覧を CSV に書き出す（Excel で開けます）')} onclick={exportCsv}><Icon name="export" size={14} />{tl('CSV 出力…')}</button>
  </div>

  <div class="bar filters">
    <select class="input" aria-label={tl('状態')} bind:value={tab.filter.status}>
      <option value="all">{tl('すべての状態')}</option>
      <option value="open">{tl('未対応')}</option>
      <option value="done">{tl('対応済み')}</option>
    </select>
    <select class="input" aria-label={tl('分類')} bind:value={tab.filter.category}>
      <option value="">{tl('すべての分類')}</option>
      {#each cats as o (o.value)}<option value={o.value}>{o.value}（{o.count}）</option>{/each}
    </select>
    <select class="input" aria-label={tl('記入者')} bind:value={tab.filter.author}>
      <option value="">{tl('すべての記入者')}</option>
      {#each authors as o (o.value)}<option value={o.value}>{o.value}（{o.count}）</option>{/each}
    </select>
    <span class="search"><Icon name="search" size={14} /><input class="input" type="search" spellcheck="false" placeholder={tl('文書名・コメントで絞り込み')} aria-label={tl('文書名・コメントで絞り込み')} bind:value={tab.filter.text} /></span>
    {#if filtering}<button class="btn subtle small" onclick={() => (tab.filter = { status: 'all', category: '', author: '', text: '' })}>{tl('条件を解除')}</button>{/if}
    <span class="sum muted" aria-live="polite">{tl('{p}全 {length} 件・', { p: filtering ? tl('{length} 件 / ', { length: shown.length }) : '', length: all.length })}<b class:zero={!openCount}>{tl('未対応 {openCount} 件', { openCount })}</b></span>
  </div>

  {#if tab.error}<div class="msg err" role="alert"><Icon name="warning" size={16} />{tab.error}</div>{/if}
  {#if tab.note}<div class="msg muted"><Icon name="info" size={16} />{tab.note}</div>{/if}

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="wrap" tabindex="0" role="grid" aria-label={tl('レビュー結果の一覧')} onkeydown={onKey}>
    {#if tab.rows === null || tab.loading}
      <div class="empty muted"><span class="spin"></span>{tl('読み込み中…')}</div>
    {:else if !all.length}
      <div class="empty muted">
        {#if tab.source === 'pc'}
          <Icon name="comment" size={28} />
          <p>{tl('コメントはまだありません')}</p>
          <p class="small">{tl('文書を開き、本文を右クリック →［コメントを追加］で書けます')}</p>
        {:else}
          <Icon name="folderOpen" size={28} />
          <p>{tab.folder ? tl('このフォルダに、レビュー md はありません') : tl('レビュー md のあるフォルダを選んでください')}</p>
          <p class="small">{tl('コメント一覧の［Markdown で書き出し］で保存した「名前_レビュー_日付.md」を集めます')}</p>
        {/if}
      </div>
    {:else}
      <table>
        <!-- 文の列は割合で分け合う（幅が足りなければ同じ比で縮む） -->
        <colgroup><col style:width="40px" /><col style:width="14%" /><col style:width="72px" /><col style:width="88px" /><col style:width="16%" /><col style:width="24%" /><col style:width="84px" /><col style:width="88px" /><col style:width="76px" /><col style:width="14%" /></colgroup>
        <thead>
          <tr>
            {@render head('No', null)}{@render head(tl('文書'), 'doc')}{@render head(tl('位置'), null)}{@render head(tl('分類'), 'category')}{@render head(tl('該当箇所'), null)}{@render head(tl('コメント'), null)}{@render head(tl('記入者'), 'author')}{@render head(tl('日時'), 'date')}{@render head(tl('状態'), 'status')}{@render head(tl('対応'), null)}
          </tr>
        </thead>
        <tbody>
          {#each shown as r, i (r.id)}
            <tr id="rv-row-{i}" class:sel={i === selected} class:done={r.c.status === 'done'} title={r.open ? tl('ダブルクリックで文書を開きます') : undefined} onclick={() => (selected = i)} ondblclick={() => app.openReviewRow(r)} oncontextmenu={(e) => menu(e, r, i)}>
              <td class="num">{i + 1}</td>
              <td class="doc" title={r.where || r.doc}>{r.doc}{#if r.from}<span class="from" title={tl('読み込み元：{from}', { from: r.from })}>{r.from}</span>{/if}</td>
              <td class="nowrap" title={sideText(r.c)}>{r.c.side === 'single' ? '' : r.c.side === 'left' ? tl('旧 ') : tl('新 ')}{lineLabel(r.c)}</td>
              <td><span class="cat" style="--c:{color(r)}">{r.c.categoryName}</span></td>
              <td title={r.c.quote}><span class="clip">{r.c.quote}</span></td>
              <td title={r.c.body}><span class="clip">{r.c.body}</span></td>
              <td class="cut" title={r.c.author}>{r.c.author}</td>
              <td class="nowrap" title={r.c.createdAt ? fmtDate(r.c.createdAt) : ''}>{r.c.createdAt ? fmtDate(r.c.createdAt).slice(0, 10) : ''}</td>
              <td><span class="st" class:open={r.c.status !== 'done'}>{statusText(r.c)}</span></td>
              <td title={r.c.response ?? ''}><span class="clip">{r.c.response ?? ''}</span></td>
            </tr>
          {:else}
            <tr><td colspan="10" class="muted pad">{tl('条件に合うコメントはありません')}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

<style>
  .rv {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 16px;
    background: var(--bg3);
    min-width: 0;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .seg {
    display: inline-flex;
    gap: 2px;
  }
  .seg .btn.on {
    background: var(--brand-bg-subtle, var(--bg-selected));
    border-color: var(--brand-stroke);
    color: var(--brand-fg);
  }
  .addr {
    flex: 1 1 240px;
    min-width: 0;
    justify-content: flex-start;
  }
  .path {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl;
    text-align: left;
  }
  .sp {
    flex: 1;
  }
  .filters select {
    width: auto;
    max-width: 180px;
    height: 30px;
  }
  .search {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 1 1 200px;
    min-width: 140px;
    max-width: 320px;
    color: var(--fg3);
  }
  .search input {
    flex: 1;
    min-width: 0;
    height: 30px;
  }
  .sum {
    margin-left: auto;
    font-size: 12px;
    white-space: nowrap;
  }
  .sum b {
    color: var(--danger);
    font-weight: 600;
  }
  .sum b.zero {
    color: var(--fg2);
  }
  .msg {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
  }
  .msg.err {
    color: var(--danger);
  }
  .wrap {
    flex: 1;
    min-height: 0;
    overflow: auto;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-l);
    outline: none;
  }
  .wrap:focus-visible {
    box-shadow: 0 0 0 2px var(--brand-stroke);
  }
  table {
    width: 100%;
    min-width: 900px;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 12px;
  }
  th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--bg2);
    text-align: left;
    font-weight: 600;
    padding: 0 6px;
    height: 30px;
    border-bottom: 1px solid var(--stroke1);
    white-space: nowrap;
    overflow: hidden;
  }
  .sort {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    padding: 0;
    cursor: pointer;
    display: inline-flex;
    gap: 2px;
  }
  .ar {
    color: var(--brand-fg);
    font-size: 9px;
  }
  td {
    padding: 4px 6px;
    border-top: 1px solid var(--stroke3);
    vertical-align: top;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  tbody tr {
    cursor: default;
  }
  tbody tr:hover {
    background: var(--bg-hover);
  }
  tr.sel {
    background: var(--bg-selected);
    box-shadow: inset 3px 0 0 var(--brand);
  }
  tr.done td:not(:nth-child(10)) {
    color: var(--fg3);
  }
  .num {
    text-align: right;
    color: var(--fg3);
  }
  .doc {
    font-weight: 600;
    white-space: nowrap;
  }
  .from {
    display: block;
    font-weight: 400;
    color: var(--fg3);
    font-size: 11px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nowrap,
  .cut {
    white-space: nowrap;
  }
  /* 長い文は 2 行まで（全文はマウスを載せると出る） */
  .clip {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    white-space: pre-wrap;
    word-break: break-all;
    overflow: hidden;
  }
  .cat {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .cat::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--c);
    flex: none;
  }
  .st {
    display: inline-block;
    padding: 0 6px;
    border-radius: 9px;
    background: var(--bg2);
    color: var(--fg2);
    white-space: nowrap;
  }
  .st.open {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
    color: var(--danger);
  }
  .empty {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    text-align: center;
    padding: 24px;
  }
  .empty p {
    margin: 0;
  }
  .small {
    font-size: 12px;
  }
  .pad {
    padding: 16px 8px;
    text-align: center;
  }
  .spin {
    width: 18px;
    height: 18px;
    border: 2px solid var(--stroke2);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
