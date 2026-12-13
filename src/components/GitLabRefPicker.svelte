<script module lang="ts">
  /** プロジェクトごとのブランチ一覧（左右の欄で共有し、二重に取得しない） */
  const cache = new Map<string, Promise<string[]>>();
  /** ［更新］で GitLab から取り直すとき：覚えているブランチ一覧を忘れる（次に一覧を開いたときに取り直す） */
  export function forgetBranches() {
    cache.clear();
  }
  /** 画面のほかの欄で取ったブランチ一覧を覚える（同じ一覧を二重に取りに行かない） */
  export function rememberBranches(project: string, names: string[]) {
    cache.set(project, Promise.resolve(names));
  }
</script>

<script lang="ts">
  /**
   * GitLab のブランチ・コミットを一覧から選ぶ欄（手入力しない）。
   * 候補は「開いたときのコミット」（MR のマージ先・変更後などのハッシュ）と、プロジェクトのブランチ。
   */
  import { api } from '../lib/api';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let {
    id,
    project,
    value,
    fixed = [],
    label,
    onpick,
    wide = false,
    demo = false,
  }: {
    id: string;
    project: string;
    value: string;
    /** 開いたときのコミットなど、ブランチ以外の候補 */
    fixed?: string[];
    label: string;
    onpick: (ref: string) => void;
    /** 欄の幅いっぱいに広げる */
    wide?: boolean;
    /** サンプル画面：GitLab と通信しない */
    demo?: boolean;
  } = $props();

  const BRANCH_LIMIT = 5000;
  const SHOW_MAX = 300;
  const isSha = (s: string) => /^[0-9a-f]{40}$/i.test(s);
  const show = (s: string) => (isSha(s) ? s.slice(0, 8) : s);

  let open = $state(false);
  let query = $state('');
  let focus = $state(0);
  let branches = $state<string[]>([]);
  let loading = $state(false);
  let error = $state('');
  let searched = $state<string[] | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function load(force = false) {
    if (demo) return;
    if (force) cache.delete(project);
    let p = cache.get(project);
    if (!p) {
      p = api.gitlabBranches(project, '').then((r) => r.map((b) => b.name));
      cache.set(project, p);
    }
    loading = true;
    error = '';
    try {
      branches = await p;
    } catch (e) {
      cache.delete(project);
      error = String(e).replace(/^Error: /, '');
    } finally {
      loading = false;
    }
  }

  type Opt = { ref: string; text: string; sub?: string };
  const options = $derived.by((): Opt[] => {
    const q = query.trim().toLowerCase();
    const hit = (s: string) => !q || s.toLowerCase().includes(q);
    const fx = [...new Set(fixed.filter(Boolean))].filter((f) => !branches.includes(f) && hit(f));
    const src = searched && q ? searched : branches;
    return [...fx.map((f) => ({ ref: f, text: show(f), sub: tl('開いたときのコミット') })), ...src.filter(hit).map((b) => ({ ref: b, text: b }))];
  });

  const focusNow = (el: HTMLInputElement) => void requestAnimationFrame(() => el.focus());

  async function openList() {
    query = '';
    searched = null;
    open = true;
    // 覚えている一覧があれば通信しない（［更新］のあとは取り直す）
    await load();
    focus = Math.max(0, options.findIndex((o) => o.ref === value));
  }
  function close() {
    open = false;
    clearTimeout(timer);
  }
  function pick(ref: string) {
    close();
    document.getElementById(id)?.focus();
    if (ref !== value) onpick(ref);
  }
  function onInput() {
    focus = 0;
    clearTimeout(timer);
    // 全件を取り切れていない大きなリポジトリだけ、入力した名前で GitLab に問い合わせる
    if (branches.length < BRANCH_LIMIT || !query.trim()) return (searched = null);
    const q = query.trim();
    timer = setTimeout(async () => {
      const r = await api.gitlabBranches(project, q).catch(() => null);
      if (r && query.trim() === q) searched = r.map((b) => b.name);
    }, 400);
  }
  function onKey(e: KeyboardEvent) {
    const n = Math.min(options.length, SHOW_MAX);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) focus = e.key === 'ArrowDown' ? (focus + 1) % n : (focus - 1 + n) % n;
      document.getElementById(`${id}-opt-${focus}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = options[Math.min(Math.max(focus, 0), n - 1)];
      if (o) pick(o.ref);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      document.getElementById(id)?.focus();
    }
  }
</script>

<div class="refpick" class:wide>
  <button {id} class="input refbtn" title={tl('{label}：{value}（押して一覧から選びます）', { label, value })} aria-haspopup="listbox" aria-expanded={open} onclick={() => (open ? close() : openList())}>
    <Icon name="branch" size={14} /><span class="rname">{show(value)}</span><Icon name="chevronDown" size={14} />
  </button>
  {#if open}
    <!-- 一覧の外を押したら閉じる -->
    <div class="rshade" role="presentation" onmousedown={close}></div>
    <div class="reflist card">
      <input
        class="input rfind"
        type="search"
        spellcheck="false"
        autocomplete="off"
        placeholder={tl('ブランチ名で絞り込み')}
        aria-label={tl('ブランチ名で絞り込み')}
        aria-controls="{id}-list"
        use:focusNow
        bind:value={query}
        oninput={onInput}
        onkeydown={onKey}
      />
      <div class="rhead muted">
        <span>{tl('{length} 件{p}', { length: options.length, p: branches.length ? tl(' / ブランチ {length}{p} 件', { length: branches.length, p: branches.length >= BRANCH_LIMIT ? '+' : '' }) : '' })}</span>
        <button class="btn subtle small" title={tl('GitLab から一覧を取り直す')} onclick={() => load(true)}><Icon name="refresh" size={12} />{tl('更新')}</button>
      </div>
      <div id="{id}-list" class="ropts" role="listbox" aria-label={label}>
        {#each options.slice(0, SHOW_MAX) as o, i (o.ref)}
          <button id="{id}-opt-{i}" class="ropt" class:focus={i === focus} class:cur={o.ref === value} role="option" aria-selected={o.ref === value} title={o.ref} onclick={() => pick(o.ref)}>
            {o.text}{#if o.sub}<span class="rsub">{o.sub}</span>{/if}
          </button>
        {:else}
          <div class="muted rempty">{error ? error : loading ? tl('読み込み中…') : branches.length ? tl('一致するブランチはありません') : tl('ブランチを読み込めていません（更新を押してください）')}</div>
        {/each}
        {#if options.length > SHOW_MAX}<div class="muted rempty">{tl('ほか {p} 件。名前を入力して絞り込んでください', { p: options.length - SHOW_MAX })}</div>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .refpick {
    position: relative;
    display: inline-flex;
    width: 190px;
    max-width: 100%;
  }
  .refpick.wide {
    width: 100%;
  }
  .refpick.wide .refbtn {
    height: 32px;
    font-size: 13px;
  }
  .refbtn {
    flex: 1;
    min-width: 0;
    height: 26px;
    font-size: 12px;
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
    cursor: pointer;
  }
  .rname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rshade {
    position: fixed;
    inset: 0;
    z-index: 49;
  }
  .reflist {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    min-width: 260px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    padding: 4px;
    box-shadow: var(--shadow16);
  }
  .rfind {
    margin: 2px 2px 4px;
  }
  .ropts {
    max-height: 300px;
    overflow: auto;
  }
  .rhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px 4px;
    font-size: 12px;
  }
  .ropt {
    display: block;
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    color: var(--fg1);
    padding: 4px 8px;
    border-radius: var(--radius-m);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ropt:hover,
  .ropt.focus {
    background: var(--bg-hover);
  }
  .ropt.cur {
    font-weight: 600;
  }
  .rsub {
    margin-left: 8px;
    font-size: 11px;
    font-weight: 400;
    color: var(--fg3);
  }
  .rempty {
    padding: 6px 8px;
    font-size: 12px;
  }
</style>
