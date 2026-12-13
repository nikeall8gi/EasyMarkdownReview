<script lang="ts">
  /**
   * MR のコメントを並べて読む（［コメント取得］で読み取ったものだけ。GitLab へは何も送らない）。
   * 未解決・解決済み・ファイルで絞り込み、ファイルのコメントは押すと比較を開いてその行へ移る。
   */
  import { app } from '../lib/state/app.svelte';
  import { api } from '../lib/api';
  import { filterMrThreads, mrCommentsCsv, mrCommentsCsvFileName, mrPlaceLabel, mrStatusLabel, mrThreadFiles, noteAuthor, type MrThreadRow, type MrThreadStatusFilter } from '../lib/mrComments';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let {
    rows,
    project,
    iid,
    fmt,
    canOpen,
    onOpen,
  }: {
    rows: MrThreadRow[];
    project: string;
    iid: number;
    fmt: (iso: string) => string;
    canOpen: (r: MrThreadRow) => boolean;
    onOpen: (r: MrThreadRow) => void;
  } = $props();

  let status = $state<MrThreadStatusFilter>('all');
  let file = $state('');
  let text = $state('');
  let selected = $state('');

  const shown = $derived(filterMrThreads(rows, { status, file, text }));
  const files = $derived(mrThreadFiles(rows));
  const count = (s: MrThreadStatusFilter) => (s === 'all' ? rows.length : rows.filter((r) => r.status === s).length);
  const STATUS: { v: MrThreadStatusFilter; label: string }[] = $derived([
    { v: 'all', label: tl('すべて') },
    { v: 'open', label: tl('未解決') },
    { v: 'done', label: tl('解決済み') },
  ]);
  const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
  const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);

  async function exportCsv() {
    try {
      const saved = await api.exportCsv(mrCommentsCsvFileName(project, iid), mrCommentsCsv(shown, fmt));
      if (saved) app.toast(tl('書き出しました（{length} 件）：{saved}', { length: shown.length, saved }), 'success', 5000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }
</script>

<div class="mcl" data-tour="gitlab-mr-comment-list">
  <div class="bar">
    <div class="seg" role="radiogroup" aria-label={tl('解決の状態')}>
      {#each STATUS as s (s.v)}
        <button class="btn small" class:on={status === s.v} role="radio" aria-checked={status === s.v} onclick={() => (status = s.v)}>{s.label}<span class="n">{count(s.v)}</span></button>
      {/each}
    </div>
    <select class="input" aria-label={tl('ファイル')} bind:value={file}>
      <option value="">{tl('すべてのファイル')}</option>
      {#each files as f (f.value)}<option value={f.value}>{f.label}（{f.count}）</option>{/each}
    </select>
    <span class="search"><Icon name="search" size={14} /><input class="input" type="search" spellcheck="false" placeholder={tl('コメント・記入者で絞り込み')} aria-label={tl('コメント・記入者で絞り込み')} bind:value={text} /></span>
    <span class="sp"></span>
    <button class="btn small" disabled={!shown.length} title={tl('表示中のコメントを CSV に書き出す（Excel で開けます）')} onclick={exportCsv}><Icon name="export" size={14} />{tl('CSV 出力…')}</button>
  </div>

  <div class="list" role="list" aria-label={tl('MR のコメント')}>
    {#each shown as r (r.id)}
      {@const open = canOpen(r)}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <div class="th card" role="listitem" class:done={r.status === 'done'} class:sel={selected === r.id} onclick={() => (selected = r.id)} ondblclick={() => open && onOpen(r)}>
        <div class="hd">
          {#if r.path}
            <button class="place" disabled={!open} title={open ? tl('比較を開いて、このコメントの行へ移動') : tl('変更ファイルの一覧に無いファイルです')} onclick={() => onOpen(r)}>
              <Icon name="fileMd" size={14} /><span class="dir">{dirOf(r.path)}</span><span class="name">{nameOf(r.path)}</span><span class="ln">{mrPlaceLabel(r)}</span>
            </button>
          {:else}
            <span class="place general"><Icon name="merge" size={14} />{tl('MR 全体')}</span>
          {/if}
          {#if r.status !== 'note'}<span class="st" class:open={r.status === 'open'}>{mrStatusLabel(r)}</span>{/if}
          {#if r.replies.length}<span class="muted xs">{tl('返信 {length} 件', { length: r.replies.length })}</span>{/if}
        </div>
        {#each [r.first, ...r.replies] as n, j (n.id)}
          <div class="note" class:reply={j > 0}>
            <div class="who"><b>{noteAuthor(n)}</b><span class="muted">{fmt(n.createdAt)}</span></div>
            <div class="body">{n.body}</div>
          </div>
        {/each}
        {#if r.old}<div class="muted xs">{tl('※ MR の前のコミットに付いたコメントのため、行がずれていることがあります')}</div>{/if}
      </div>
    {:else}
      <div class="empty muted">{rows.length ? tl('条件に合うコメントはありません') : tl('この MR にコメントはありません')}</div>
    {/each}
  </div>
</div>

<style>
  .mcl {
    flex: 1;
    min-height: 240px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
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
  .n {
    margin-left: 4px;
    font-variant-numeric: tabular-nums;
    color: var(--fg3);
  }
  .on .n {
    color: inherit;
  }
  select {
    width: auto;
    max-width: 240px;
    height: 28px;
  }
  .search {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 1 1 160px;
    min-width: 120px;
    max-width: 280px;
    color: var(--fg3);
  }
  .search input {
    flex: 1;
    min-width: 0;
    height: 28px;
  }
  .sp {
    flex: 1;
  }
  .list {
    flex: 1;
    min-height: 120px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 2px;
  }
  .th {
    flex: none;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    box-shadow: none;
  }
  .th.sel {
    border-color: var(--brand-stroke);
    box-shadow: inset 3px 0 0 var(--brand);
  }
  .th.done .body {
    color: var(--fg2);
  }
  .hd {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .place {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    border: 0;
    background: transparent;
    padding: 0;
    font: inherit;
    font-size: 12px;
    color: var(--brand-fg);
    cursor: pointer;
    text-align: left;
  }
  .place:disabled {
    color: var(--fg2);
    cursor: default;
  }
  .place:not(:disabled):hover .name {
    text-decoration: underline;
  }
  .place.general {
    color: var(--fg1);
    font-weight: 600;
    cursor: default;
  }
  .dir {
    color: var(--fg3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .name {
    font-weight: 600;
    white-space: nowrap;
  }
  .ln {
    margin-left: 4px;
    color: var(--fg2);
    white-space: nowrap;
  }
  .st {
    flex: none;
    padding: 0 6px;
    border-radius: 9px;
    font-size: 11px;
    background: var(--bg2);
    color: var(--fg2);
  }
  .st.open {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
    color: var(--danger);
  }
  .note.reply {
    margin-left: 14px;
    padding-left: 10px;
    border-left: 2px solid var(--stroke2);
  }
  .who {
    display: flex;
    gap: 8px;
    font-size: 12px;
  }
  .body {
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 12.5px;
    margin-top: 2px;
  }
  .xs {
    font-size: 11px;
  }
  .empty {
    padding: 24px;
    text-align: center;
  }
</style>
