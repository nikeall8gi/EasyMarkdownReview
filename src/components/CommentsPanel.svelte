<script lang="ts">
  /** 右列：コメント一覧（分類フィルター・対応状況・Markdown 書き出し） */
  import { app, isDocTab, type DocTab } from '../lib/state/app.svelte';
  import { lineLabel, sortComments } from '../lib/exportMd';
  import type { ReviewComment } from '../lib/types';
  import Icon from './Icon.svelte';

  let filterCat = $state<string>('all');
  let filterStatus = $state<'all' | 'open' | 'done'>('all');

  const tab = $derived(isDocTab(app.active) ? (app.active as DocTab) : null);
  const list = $derived(
    tab
      ? sortComments(tab.comments).filter(
          (c) => (filterCat === 'all' || c.categoryId === filterCat) && (filterStatus === 'all' || c.status === filterStatus),
        )
      : [],
  );
  const openCount = $derived(tab ? tab.comments.filter((c) => c.status !== 'done').length : 0);

  function catColor(c: ReviewComment) {
    return app.settings.categories.find((x) => x.id === c.categoryId)?.color ?? '#707070';
  }
  /** 設定にない（直接入力された）分類 */
  const extraCats = $derived(tab ? [...new Map(tab.comments.filter((c) => !app.settings.categories.some((x) => x.id === c.categoryId)).map((c) => [c.categoryId, c.categoryName])).entries()] : []);

  function select(c: ReviewComment) {
    app.selectedCommentId = c.id;
    app.controller()?.revealComment?.(c);
  }

  function edit(c: ReviewComment) {
    if (!tab) return;
    app.openCommentDialog(tab.id, { side: c.side, lineStart: c.lineStart, lineEnd: c.lineEnd, quote: c.quote, origin: c.origin }, c);
  }

  function remove(c: ReviewComment) {
    if (tab && window.confirm('このコメントを削除しますか？')) app.deleteComment(tab, c.id);
  }

  function menu(e: MouseEvent, c: ReviewComment) {
    e.preventDefault();
    if (!tab) return;
    app.openMenu(e.clientX, e.clientY, [
      { label: '該当箇所へ移動', icon: 'goTo', action: () => select(c) },
      { label: '編集', icon: 'edit', action: () => edit(c) },
      { label: c.status === 'done' ? '未対応に戻す' : '対応済みにする', icon: 'check', action: () => app.toggleDone(tab!, c.id) },
      { separator: true },
      { label: 'コメントをコピー', icon: 'copy', action: () => navigator.clipboard.writeText(`[${c.categoryName}] ${c.fileName} ${lineLabel(c)}\n> ${c.quote}\n${c.body}`) },
      { separator: true },
      { label: '削除', icon: 'trash', danger: true, action: () => remove(c) },
    ]);
  }

  const sideShort = (s: string) => (s === 'left' ? '左' : s === 'right' ? '右' : '');
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  $effect(() => {
    const id = app.selectedCommentId;
    if (id) document.getElementById(`cm-${id}`)?.scrollIntoView({ block: 'nearest' });
  });
</script>

<aside class="panel" data-tour="comments">
  <header>
    <Icon name="comment" />
    <h3>コメント</h3>
    {#if tab}<span class="badge">{tab.comments.length}</span>{/if}
    {#if openCount}<span class="badge open" title="未対応">未対応 {openCount}</span>{/if}
    <span class="sp"></span>
    <button class="btn subtle icon small" title="閉じる (Ctrl+Shift+M)" onclick={() => app.update('showRightPanel', false)}><Icon name="close" size={16} /></button>
  </header>

  {#if !tab}
    <div class="empty muted">比較またはプレビューを開くと、ここにコメントが表示されます。</div>
  {:else}
    <div class="filters">
      <div class="chips">
        <button class="chip" class:on={filterCat === 'all'} onclick={() => (filterCat = 'all')}>すべて</button>
        {#each app.settings.categories as c}
          <button class="chip" class:on={filterCat === c.id} style="--c:{c.color}" onclick={() => (filterCat = c.id)}><span class="dot"></span>{c.name}</button>
        {/each}
        {#each extraCats as [id, name]}
          <button class="chip" class:on={filterCat === id} style="--c:#707070" onclick={() => (filterCat = id)}><span class="dot"></span>{name}</button>
        {/each}
      </div>
      <select class="select small" bind:value={filterStatus} aria-label="状態で絞り込み">
        <option value="all">すべての状態</option>
        <option value="open">未対応のみ</option>
        <option value="done">対応済みのみ</option>
      </select>
    </div>

    <div class="list">
      {#if list.length === 0}
        <div class="empty muted">
          {#if tab.comments.length === 0}
            <Icon name="commentAdd" size={28} />
            <p>本文を<strong>右クリック →「コメントを追加」</strong><br />（または <kbd>Ctrl</kbd>+<kbd>M</kbd>）で指摘を書き込めます。</p>
          {:else}
            条件に一致するコメントはありません。
          {/if}
        </div>
      {/if}
      {#each list as c (c.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div id="cm-{c.id}" class="cm" class:sel={app.selectedCommentId === c.id} class:done={c.status === 'done'} style="--c:{catColor(c)}" onclick={() => select(c)} oncontextmenu={(e) => menu(e, c)} ondblclick={() => edit(c)}>
          <div class="top">
            <span class="cat"><span class="dot"></span>{c.categoryName}</span>
            <span class="loc">{sideShort(c.side)} {lineLabel(c)}</span>
            {#if c.origin === 'preview'}<span class="from" title="プレビューから指摘">P</span>{/if}
            <span class="sp"></span>
            <button class="btn subtle icon small" title={c.status === 'done' ? '未対応に戻す' : '対応済みにする'} onclick={(e) => (e.stopPropagation(), app.toggleDone(tab!, c.id))}>
              <Icon name="check" size={14} />
            </button>
            <button class="btn subtle icon small" title="その他" onclick={(e) => (e.stopPropagation(), menu(e, c))}><Icon name="more" size={14} /></button>
          </div>
          {#if c.quote}<div class="quote">{c.quote}</div>{/if}
          <div class="body">{c.body}</div>
          <div class="meta">{c.author}・{fmt(c.createdAt)}{c.updatedAt ? '（編集済）' : ''}{c.status === 'done' ? '・対応済' : ''}</div>
        </div>
      {/each}
    </div>

    <footer>
      <button class="btn primary" onclick={() => app.exportComments(tab!)} disabled={tab.comments.length === 0} title="Ctrl+Shift+E">
        <Icon name="export" size={16} />Markdown で書き出し
      </button>
      <button class="btn icon" title="Markdown をクリップボードへコピー" onclick={() => app.exportComments(tab!, true)} disabled={tab.comments.length === 0}><Icon name="copy" size={16} /></button>
    </footer>
  {/if}
</aside>

<style>
  .panel {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg2);
    min-width: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 8px 8px 14px;
    border-bottom: 1px solid var(--stroke2);
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .badge.open {
    background: color-mix(in srgb, #f2610c 18%, transparent);
    color: #c2410c;
  }
  .sp {
    flex: 1;
  }
  .filters {
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    border-bottom: 1px solid var(--stroke2);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 9px;
    border-radius: 12px;
    border: 1px solid var(--stroke1);
    background: var(--bg1);
    font-size: 12px;
  }
  .chip.on {
    background: var(--bg-selected);
    border-color: var(--brand-stroke);
    color: var(--brand-fg);
    font-weight: 600;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--c, var(--fg3));
  }
  .select.small {
    min-height: 26px;
    padding: 2px 6px;
    font-size: 12px;
  }
  .list {
    flex: 1;
    overflow: auto;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
    padding: 28px 16px;
    line-height: 1.7;
  }
  .cm {
    padding: 8px 10px 8px 12px;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-left: 4px solid var(--c);
    border-radius: var(--radius-l);
    box-shadow: var(--shadow2);
    cursor: default;
  }
  .cm:hover {
    border-color: var(--stroke1);
    border-left-color: var(--c);
  }
  .cm.sel {
    box-shadow: 0 0 0 2px var(--brand-stroke);
  }
  .cm.done {
    opacity: 0.6;
  }
  .cm.done .body {
    text-decoration: line-through;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .cat {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 700;
    color: var(--c);
  }
  .loc {
    font-size: 12px;
    color: var(--fg3);
  }
  .from {
    font-size: 10px;
    font-weight: 700;
    padding: 0 4px;
    border-radius: 3px;
    background: var(--bg5);
    color: var(--fg3);
  }
  .quote {
    margin-top: 4px;
    padding-left: 8px;
    border-left: 2px solid var(--stroke1);
    font-size: 12px;
    color: var(--fg3);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .body {
    margin-top: 4px;
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
  }
  .meta {
    margin-top: 4px;
    font-size: 11px;
    color: var(--fg4);
  }
  footer {
    display: flex;
    gap: 6px;
    padding: 10px;
    border-top: 1px solid var(--stroke2);
  }
  footer .primary {
    flex: 1;
  }
</style>
