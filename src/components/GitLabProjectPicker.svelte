<script module lang="ts">
  import type { GitLabProject } from '../lib/types';
  type Found = { projects: GitLabProject[]; hasMore: boolean };
  /** 取ったプロジェクトの一覧（接続先・ユーザーごと。アプリを閉じるまで覚え、取り直しは［更新］を押したときだけ） */
  const cache = new Map<string, Found>();
</script>

<script lang="ts">
  /** 参加しているプロジェクトを一覧から選ぶボタン。一覧は、押したときに 1 回だけ取る */
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let {
    owner,
    disabled = false,
    busy = false,
    fetchList,
    onpick,
  }: {
    /** 接続先とユーザー（変わったら別の一覧） */
    owner: string;
    disabled?: boolean;
    busy?: boolean;
    /** 取得（失敗は呼び出し側で表示し、undefined を返す） */
    fetchList: (search: string) => Promise<Found | undefined>;
    onpick: (path: string) => void;
  } = $props();

  const SHOW_MAX = 300;
  let open = $state(false);
  let query = $state('');
  let focus = $state(0);
  let all = $state.raw<Found | null>(null);
  /** GitLab に名前で問い合わせた結果（件数が多くて取り切れていないときだけ使う） */
  let found = $state.raw<{ q: string; list: GitLabProject[] } | null>(null);

  const q = $derived(query.trim().toLowerCase());
  const options = $derived((found && found.q === q ? found.list : (all?.projects ?? [])).filter((p) => p.pathWithNamespace.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)));
  const canSearch = $derived(!!all?.hasMore && !!q && found?.q !== q);

  const focusNow = (el: HTMLInputElement) => void requestAnimationFrame(() => el.focus({ preventScroll: true }));
  /** 一覧が画面の右や下にはみ出すときは、左へ寄せ、高さを詰める */
  function fit(el: HTMLElement) {
    const area = el.closest('.center')?.getBoundingClientRect();
    if (!area) return;
    el.style.maxWidth = `${area.width - 24}px`;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.min(0, area.right - 20 - r.right)}px`;
    el.style.maxHeight = `${Math.max(200, area.bottom - 12 - r.top)}px`;
  }

  async function load(force = false) {
    const key = owner;
    if (force) cache.delete(key);
    found = null;
    all = cache.get(key) ?? null;
    if (all) return;
    const r = await fetchList('');
    if (!r || key !== owner) return;
    cache.set(key, r);
    all = r;
  }
  async function search() {
    const w = q;
    const r = await fetchList(w);
    if (r) found = { q: w, list: r.projects };
  }
  function toggle() {
    open = !open;
    if (!open) return;
    query = '';
    focus = 0;
    void load();
  }
  function close() {
    open = false;
    document.getElementById('gl-proj-list')?.focus();
  }
  function pick(p: GitLabProject) {
    open = false;
    onpick(p.pathWithNamespace);
  }
  function onKey(e: KeyboardEvent) {
    const n = Math.min(options.length, SHOW_MAX);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) focus = e.key === 'ArrowDown' ? (focus + 1) % n : (focus - 1 + n) % n;
      document.getElementById(`gl-proj-opt-${focus}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const o = options[Math.min(focus, n - 1)];
      if (busy) return;
      if (o) pick(o);
      else if (canSearch) void search();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
</script>

<div class="pp">
  <button id="gl-proj-list" class="btn small" {disabled} title={tl('参加しているプロジェクトの一覧から選びます')} aria-haspopup="listbox" aria-expanded={open} onclick={toggle} data-tour="gitlab-projlist"><Icon name="chevronDown" size={14} />{tl('一覧')}</button>
  {#if open}
    <!-- 一覧の外を押したら閉じる -->
    <div class="shade" role="presentation" onmousedown={() => (open = false)}></div>
    <div class="list card" use:fit>
      <input class="input" type="search" spellcheck="false" autocomplete="off" placeholder={tl('名前で絞り込み')} aria-label={tl('プロジェクトを名前で絞り込み')} aria-controls="gl-proj-opts" use:focusNow bind:value={query} oninput={() => (focus = 0)} onkeydown={onKey} />
      <div class="head muted">
        <span>{all ? tl('{length} 件{p}', { length: options.length, p: all.hasMore && !q ? tl('（最近動きのあったもの）') : '' }) : ''}</span>
        <button class="btn subtle small" disabled={busy} title={tl('GitLab から一覧を取り直す')} onclick={() => load(true)}><Icon name="refresh" size={12} />{tl('更新')}</button>
      </div>
      <div id="gl-proj-opts" class="opts" role="listbox" aria-label={tl('プロジェクト')}>
        {#each options.slice(0, SHOW_MAX) as p, i (p.id)}
          <button id="gl-proj-opt-{i}" class="opt" class:focus={i === focus} role="option" aria-selected={i === focus} disabled={busy} title={p.pathWithNamespace} onclick={() => pick(p)}>
            <span class="ns">{p.pathWithNamespace.slice(0, -p.pathWithNamespace.split('/').pop()!.length)}</span><b>{p.pathWithNamespace.split('/').pop()}</b>
          </button>
        {:else}
          <div class="muted empty">{busy ? tl('読み込み中…') : all ? tl('一致するプロジェクトはありません') : tl('一覧を読み込めていません（更新を押してください）')}</div>
        {/each}
        {#if options.length > SHOW_MAX}<div class="muted empty">{tl('ほか {p} 件', { p: options.length - SHOW_MAX })}</div>{/if}
        {#if canSearch}<button class="btn small srch" disabled={busy} onclick={search}><Icon name="search" size={14} />{tl('「{trim}」を GitLab で検索', { trim: query.trim() })}</button>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .pp {
    position: relative;
    flex: none;
  }
  .shade {
    position: fixed;
    inset: 0;
    z-index: 49;
  }
  .list {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    width: 380px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    padding: 6px;
    box-shadow: var(--shadow16);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px 4px;
    font-size: 12px;
  }
  .opts {
    max-height: 340px;
    min-height: 0;
    overflow: auto;
  }
  .opt {
    display: block;
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    color: var(--fg1);
    padding: 5px 8px;
    border-radius: var(--radius-m);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .opt:hover,
  .opt.focus {
    background: var(--bg-hover);
  }
  .ns {
    color: var(--fg3);
  }
  .empty {
    padding: 6px 8px;
    font-size: 12px;
  }
  .srch {
    margin: 4px 8px;
  }
</style>
