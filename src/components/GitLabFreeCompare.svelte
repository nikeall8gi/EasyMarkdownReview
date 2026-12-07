<script lang="ts">
  /**
   * 左右を別々に指定して比べる：「ブランチ → ファイル → そのファイルを変更したコミット（版）」を左右それぞれで選ぶ。
   * 例：release/1.0 の a1b2c3 の docs/仕様.md ⇔ feature/x の d4e5f6 の docs/新仕様.md
   * - ブランチ・ファイル・版はすべて一覧から選ぶ（手入力しない）
   * - ファイルの一覧はブランチの先頭のファイル（サブフォルダーまで）。件数が多いときは進み具合を出す
   */
  import { onMount, untrack } from 'svelte';
  import { api, gitlabDocPath } from '../lib/api';
  import { app, type GitLabFreeSide, type GitLabTab } from '../lib/state/app.svelte';
  import { extMatches, nameMatcher, isMarkdownName } from '../lib/fileFilter';
  import type { GitLabCommit } from '../lib/types';
  import type { LoadProgress as Progress } from '../lib/progress';
  import GitLabRefPicker from './GitLabRefPicker.svelte';
  import LoadProgress from './LoadProgress.svelte';
  import Icon from './Icon.svelte';

  let { tab }: { tab: GitLabTab } = $props();

  type Key = 'l' | 'r';
  const NAMES: Record<Key, string> = { l: '左（旧）', r: '右（新）' };
  const blank = (): GitLabFreeSide => ({ ref: tab.ref, path: '', sha: '' });
  // 画面はタブごとに作り直すので、開いたときに一度だけ用意する
  untrack(() => {
    if (!tab.free) tab.free = { l: blank(), r: blank() };
  });
  const side = (k: Key) => tab.free![k];

  /** ブランチごとのファイル一覧（取得済み）と、左右の版の一覧 */
  let files = $state<Record<string, string[]>>({});
  let commits = $state<Record<Key, GitLabCommit[]>>({ l: [], r: [] });
  let more = $state<Record<Key, { page: number; has: boolean }>>({ l: { page: 1, has: false }, r: { page: 1, has: false } });
  let error = $state('');
  let busy = $state('');
  let big = $state<{ label: string; p: Progress | null } | null>(null);

  // ファイルの候補（絞り込み欄つき）
  let open = $state<Key | null>(null);
  let query = $state('');
  let focus = $state(0);
  const SHOW_MAX = 300;
  const ext = $derived(app.settings.gitlabFilter);
  const options = $derived.by(() => {
    if (!open) return [];
    const list = files[side(open).ref] ?? [];
    const m = nameMatcher(query);
    return list.filter((p) => extMatches(p, ext) && (!m || m(p)));
  });

  async function run<T>(label: string, f: () => Promise<T>): Promise<T | undefined> {
    busy = label;
    error = '';
    try {
      return await f();
    } catch (e) {
      error = String(e).replace(/^Error: /, '');
      return undefined;
    } finally {
      busy = '';
    }
  }

  async function loadFiles(ref: string, force = false) {
    if (files[ref] && !force) return;
    big = { label: 'ファイルの一覧を取得中', p: null };
    try {
      const r = await run('ファイルの一覧を取得中', () => api.gitlabFiles(tab.project, ref, (p) => big && (big.p = p)));
      if (r) files[ref] = r.sort((a, b) => a.localeCompare(b, 'ja'));
    } finally {
      big = null;
    }
  }

  async function loadCommits(k: Key, page = 1) {
    const s = side(k);
    if (!s.path) return;
    const r = await run('履歴を取得中', () => api.gitlabFileCommits(tab.project, s.ref, s.path, page));
    if (!r) return;
    commits[k] = page === 1 ? r.commits : [...commits[k], ...r.commits];
    more[k] = { page, has: r.hasMore };
    if (page === 1) {
      // 既定は最新の版。前に選んだ版が一覧にあればそのまま
      if (!r.commits.some((c) => c.id === s.sha)) s.sha = r.commits[0]?.id ?? '';
      if (r.commits.length === 0) error = `${NAMES[k]}：このブランチでは、このファイルの履歴が見つかりません`;
    }
  }

  function pickRef(k: Key, ref: string) {
    const s = side(k);
    s.ref = ref;
    s.sha = '';
    commits[k] = [];
    // 同じパスのファイルがあれば、そのまま新しいブランチの履歴を出す
    if (s.path) void loadCommits(k);
  }

  async function openFiles(k: Key) {
    if (open === k) return closeFiles();
    query = '';
    focus = 0;
    open = k;
    await loadFiles(side(k).ref);
    focus = Math.max(0, options.indexOf(side(k).path));
  }
  function closeFiles() {
    open = null;
  }
  function pickFile(path: string) {
    const k = open;
    closeFiles();
    if (!k) return;
    const s = side(k);
    s.path = path;
    s.sha = '';
    void loadCommits(k);
    // もう片方がまだ空なら、同じファイルを入れておく（ブランチ違いの同じファイルを比べることが多いため）
    const o = side(k === 'l' ? 'r' : 'l');
    if (!o.path) {
      o.path = path;
      void loadCommits(k === 'l' ? 'r' : 'l');
    }
    document.getElementById(`gl-free-file-${k}`)?.focus();
  }
  function onKey(e: KeyboardEvent) {
    const n = Math.min(options.length, SHOW_MAX);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) focus = e.key === 'ArrowDown' ? (focus + 1) % n : (focus - 1 + n) % n;
      document.getElementById(`gl-free-opt-${focus}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const p = options[Math.min(Math.max(focus, 0), n - 1)];
      if (p) pickFile(p);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      const k = open;
      closeFiles();
      if (k) document.getElementById(`gl-free-file-${k}`)?.focus();
    }
  }
  const focusNow = (el: HTMLInputElement) => void requestAnimationFrame(() => el.focus());

  function swap() {
    const { l, r } = tab.free!;
    tab.free = { l: r, r: l };
    commits = { l: commits.r, r: commits.l };
    more = { l: more.r, r: more.l };
  }

  // タブを切り替えて戻ったとき（画面を作り直す）は、選んであったファイルの版の一覧を取り直す
  onMount(() => {
    for (const k of ['l', 'r'] as const) if (side(k).path) void loadCommits(k);
  });

  const ready = $derived(!!(tab.free?.l.path && tab.free.l.sha && tab.free.r.path && tab.free.r.sha));
  async function compare() {
    if (!ready || !tab.free) return;
    const { l, r } = tab.free;
    busy = 'ファイルを取得中';
    try {
      await app.openCompare(gitlabDocPath(tab.project, l.sha, l.path), gitlabDocPath(tab.project, r.sha, r.path));
    } finally {
      busy = '';
    }
  }

  const fmtDate = (s: string) => {
    const d = new Date(s);
    const p = (n: number) => String(n).padStart(2, '0');
    return Number.isNaN(d.getTime()) ? s : `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
</script>

<div class="free">
  {#if big}<LoadProgress progress={big.p} label={big.label} oncancel={() => api.gitlabCancel()} />{/if}
  {#if error}<div class="err" role="alert"><Icon name="warning" size={16} />{error}</div>{/if}

  <div class="sides">
    {#each ['l', 'r'] as const as k (k)}
      {@const s = side(k)}
      <section class="side card" aria-label={NAMES[k]}>
        <h3><span class="lr">{k === 'l' ? '左' : '右'}</span>{NAMES[k]}</h3>
        <div class="field">
          <label for="gl-free-ref-{k}">ブランチ</label>
          <GitLabRefPicker id="gl-free-ref-{k}" project={tab.project} value={s.ref} label="{NAMES[k]}のブランチ" wide onpick={(r) => pickRef(k, r)} />
        </div>
        <div class="field">
          <label for="gl-free-file-{k}">ファイル</label>
          <div class="fpick">
            <button id="gl-free-file-{k}" class="input fbtn" title={s.path || 'ファイルを選んでください'} aria-haspopup="listbox" aria-expanded={open === k} onclick={() => openFiles(k)}>
              <Icon name={isMarkdownName(s.path) ? 'fileMd' : 'file'} size={14} /><span class="fname" class:muted={!s.path}>{s.path || '一覧から選ぶ'}</span><Icon name="chevronDown" size={14} />
            </button>
            {#if open === k}
              <div class="shade" role="presentation" onmousedown={closeFiles}></div>
              <div class="flist card">
                <input
                  class="input"
                  type="search"
                  spellcheck="false"
                  autocomplete="off"
                  placeholder="ファイル名で絞り込み（* ? も可）"
                  aria-label="ファイル名で絞り込み"
                  aria-controls="gl-free-list"
                  use:focusNow
                  bind:value={query}
                  oninput={() => (focus = 0)}
                  onkeydown={onKey}
                />
                <div class="fhead muted">
                  <span>{options.length.toLocaleString('ja-JP')} 件{files[s.ref] ? ` / 全 ${files[s.ref].length.toLocaleString('ja-JP')} 件` : ''}</span>
                  <button class="btn subtle small" title="GitLab から一覧を取り直す" onclick={() => loadFiles(s.ref, true)}><Icon name="refresh" size={12} />更新</button>
                </div>
                <div id="gl-free-list" class="fopts" role="listbox" aria-label="ファイル">
                  {#each options.slice(0, SHOW_MAX) as p, i (p)}
                    <button id="gl-free-opt-{i}" class="fopt" class:focus={i === focus} class:cur={p === s.path} role="option" aria-selected={p === s.path} title={p} onclick={() => pickFile(p)}>{p}</button>
                  {:else}
                    <div class="muted fempty">{big ? '読み込み中…' : files[s.ref] ? '条件に合うファイルはありません（拡張子・名前の絞り込みを確認してください）' : 'ファイルを読み込めていません（更新を押してください）'}</div>
                  {/each}
                  {#if options.length > SHOW_MAX}<div class="muted fempty">ほか {(options.length - SHOW_MAX).toLocaleString('ja-JP')} 件。名前を入力して絞り込んでください</div>{/if}
                </div>
              </div>
            {/if}
          </div>
        </div>
        <div class="field top">
          <span class="flabel">版</span>
          <div class="hist">
            <table class="commits">
              <thead><tr><th></th><th>ハッシュ</th><th>日時</th><th>作成者</th><th>内容</th></tr></thead>
              <tbody>
                {#each commits[k] as c (c.id)}
                  <tr class:sel={s.sha === c.id} onclick={() => (s.sha = c.id)}>
                    <td><input type="radio" name="gl-free-sha-{k}" aria-label="この版にする" checked={s.sha === c.id} onchange={() => (s.sha = c.id)} /></td>
                    <td><code>{c.shortId || c.id.slice(0, 8)}</code></td>
                    <td class="nowrap">{fmtDate(c.committedDate)}</td>
                    <td class="nowrap">{c.authorName}</td>
                    <td class="title" title={c.title}>{c.title}</td>
                  </tr>
                {:else}
                  <tr><td colspan="5" class="muted pad">{s.path ? (busy ? '読み込み中…' : 'このブランチには、このファイルの履歴がありません') : 'ファイルを選ぶと、そのファイルを変更したコミットが新しい順に並びます'}</td></tr>
                {/each}
              </tbody>
            </table>
            {#if more[k].has}<button class="btn subtle small" onclick={() => loadCommits(k, more[k].page + 1)}>さらに読み込む</button>{/if}
          </div>
        </div>
      </section>
    {/each}
  </div>

  <div class="acts">
    <button class="btn primary" disabled={!ready || !!busy} onclick={compare}><Icon name="compare" size={16} />比較</button>
    <button class="btn" disabled={!!busy} onclick={swap} title="左右の指定を入れ替えます"><Icon name="swap" size={16} />左右を入れ替え</button>
    <span class="muted small">
      {#if tab.free?.l.sha && tab.free.r.sha}
        <code>{tab.free.l.ref}</code>@<code>{tab.free.l.sha.slice(0, 8)}</code>:{tab.free.l.path} ⇔ <code>{tab.free.r.ref}</code>@<code>{tab.free.r.sha.slice(0, 8)}</code>:{tab.free.r.path}
      {:else}左右それぞれ、ブランチ → ファイル → 版の順に選んでください{/if}
    </span>
  </div>
</div>

<style>
  .free {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .sides {
    flex: 1;
    min-height: 320px;
    display: grid;
    /* 狭いときは上下に並べる */
    grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
    gap: 10px;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    min-width: 0;
    min-height: 0;
  }
  h3 {
    margin: 0;
    font-size: 14px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .lr {
    display: inline-block;
    padding: 0 6px;
    border-radius: 4px;
    background: var(--brand-bg2);
    color: var(--brand-fg);
    font-size: 12px;
  }
  .field {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }
  .field.top {
    flex: 1;
    min-height: 0;
    align-items: start;
  }
  .field label,
  .flabel {
    font-size: 12px;
    color: var(--fg2);
  }
  .fpick {
    position: relative;
    display: flex;
    min-width: 0;
  }
  .fbtn {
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
  .fname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .shade {
    position: fixed;
    inset: 0;
    z-index: 49;
  }
  .flist {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    right: 0;
    min-width: 320px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px;
    box-shadow: var(--shadow16);
  }
  .fhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px;
    font-size: 12px;
  }
  .fopts {
    max-height: 320px;
    overflow: auto;
  }
  .fopt {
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
    font-size: 12px;
  }
  .fopt:hover,
  .fopt.focus {
    background: var(--bg-hover);
  }
  .fopt.cur {
    font-weight: 600;
  }
  .fempty {
    padding: 6px 8px;
    font-size: 12px;
  }
  .hist {
    min-height: 140px;
    max-height: 100%;
    overflow: auto;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-m);
  }
  .commits {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .commits th {
    white-space: nowrap;
    position: sticky;
    top: 0;
    background: var(--bg2);
    text-align: left;
    font-weight: 600;
    padding: 4px 6px;
  }
  .commits td {
    padding: 3px 6px;
    border-top: 1px solid var(--stroke3);
  }
  .commits tr {
    cursor: pointer;
  }
  .commits tr.sel td {
    background: var(--brand-bg2);
  }
  .commits .title {
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .nowrap {
    white-space: nowrap;
  }
  .pad {
    padding: 10px 6px;
  }
  .acts {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .small {
    font-size: 12px;
  }
  .err {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--danger, #c50f1f);
    font-size: 13px;
  }
</style>
