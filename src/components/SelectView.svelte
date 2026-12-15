<script lang="ts">
  /**
   * 「ファイルまたはフォルダの選択」画面（WinMerge の同名画面に相当）。
   * 左右のパスを入力・参照・ドロップで指定し、［比較］で開始する。
   * 2 ファイル＝比較 / 2 フォルダ＝フォルダ比較 / 1 ファイルのみ＝プレビュー。
   */
  import { onMount } from 'svelte';
  import { api } from '../lib/api';
  import { app, type CompareView, type SelectTab } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import ComboInput from './ComboInput.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { tab, onHelp, onSettings }: { tab: SelectTab; onHelp: () => void; onSettings: () => void } = $props();

  let leftInput = $state<HTMLInputElement | null>(null);
  const browseBtn: Record<'left' | 'right', HTMLButtonElement | null> = $state({ left: null, right: null });
  let kinds = $state<{ left: 'dir' | 'file' | 'none' | ''; right: 'dir' | 'file' | 'none' | '' }>({ left: '', right: '' });
  let message = $state('');
  let busy = $state(false);
  let view = $state<CompareView>(app.settings.defaultCompareView);

  /** 入力履歴（最近使ったパス） */
  const history = $derived.by(() => {
    const l = new Set<string>();
    const r = new Set<string>();
    for (const it of app.settings.recent) {
      if (it.paths[0]) l.add(it.paths[0]);
      if (it.paths[1]) r.add(it.paths[1]);
      else if (it.paths[0]) r.add(it.paths[0]);
    }
    return { left: [...l], right: [...r] };
  });

  const bothDirs = $derived(kinds.left === 'dir' && kinds.right === 'dir');
  const canCompare = $derived(!busy && kinds.left !== 'none' && kinds.left !== '' && kinds.right !== 'none' && (kinds.right === '' || kinds.right === kinds.left) && !(kinds.left === 'dir' && kinds.right === ''));

  let timer: ReturnType<typeof setTimeout> | undefined;
  async function validate() {
    const l = tab.left.trim().replace(/^"|"$/g, '');
    const r = tab.right.trim().replace(/^"|"$/g, '');
    const [kl, kr] = await Promise.all([l ? api.pathKind(l) : Promise.resolve('' as const), r ? api.pathKind(r) : Promise.resolve('' as const)]);
    kinds = { left: kl, right: kr };
    if (!l) message = tl('比較するファイルまたはフォルダを指定してください（ドラッグ＆ドロップもできます）');
    else if (kl === 'none') message = tl('左側（1 番目）のパスが無効です');
    else if (kr === 'none') message = tl('右側（2 番目）のパスが無効です');
    else if (kr && kl !== kr) message = tl('ファイルとフォルダは比較できません');
    else if (kl === 'dir' && !kr) message = tl('右側（2 番目）のフォルダを指定してください');
    else if (kl === 'dir') message = tl('2 つのフォルダを比較します');
    else if (!kr) message = tl('1 つのファイルをプレビュー（閲覧モード）で開きます。比較するには右側も指定してください');
    else message = tl('2 つのファイルを比較します');
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(validate, 200);
  }

  $effect(() => {
    void tab.left;
    void tab.right;
    void tab.version;
    schedule();
  });

  onMount(() => {
    leftInput?.focus();
    leftInput?.select();
    return () => clearTimeout(timer);
  });

  async function browse(side: 'left' | 'right') {
    const btn = browseBtn[side];
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const pick = async (folder: boolean) => {
      const label = side === 'left' ? tl('左側（1 番目）') : tl('右側（2 番目）');
      const p = await api.pickPaths(folder, false, tl('{label}の{p}を選択', { label, p: folder ? tl('フォルダ') : tl('ファイル') }));
      if (p[0]) tab[side] = p[0];
    };
    app.openMenu(r.left, r.bottom + 2, [
      { label: tl('ファイルを選択…'), icon: 'fileMd', action: () => pick(false) },
      { label: tl('フォルダを選択…'), icon: 'folderOpen', action: () => pick(true) },
    ], btn);
  }

  function swap() {
    [tab.left, tab.right] = [tab.right, tab.left];
    [tab.leftReadonly, tab.rightReadonly] = [tab.rightReadonly, tab.leftReadonly];
  }

  async function compare(v: CompareView = view) {
    if (busy) return;
    busy = true;
    try {
      const err = await app.runSelect(tab, v);
      if (err) message = err;
    } finally {
      busy = false;
    }
  }

  function compareMenu(e: MouseEvent) {
    const btn = e.currentTarget as HTMLElement;
    const r = btn.getBoundingClientRect();
    app.openMenu(r.left, r.bottom + 2, [
      { label: tl('テキスト比較で開く'), icon: 'code', action: () => ((view = 'text'), compare('text')) },
      { label: tl('プレビューを並べて開く'), icon: 'columns', action: () => ((view = 'side'), compare('side')) },
      { label: tl('見え消しで開く'), icon: 'strike', action: () => ((view = 'inline'), compare('inline')) },
    ], btn);
  }

  /** WinMerge と同じ Alt+英字のアクセスキー */
  function accessKey(e: KeyboardEvent): boolean {
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.key.length !== 1) return false;
    switch (e.key.toLowerCase()) {
      case 'b': browse('left'); return true;
      case 'r': browse('right'); return true;
      case 'a': tab.leftReadonly = !tab.leftReadonly; return true;
      case 'd': tab.rightReadonly = !tab.rightReadonly; return true;
      case 'i': tab.recursive = !tab.recursive; return true;
      case 'm': if (canCompare) compare(); return true;
      case 'o': onSettings(); return true;
    }
    return false;
  }

  function onKey(e: KeyboardEvent) {
    if (accessKey(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key === 'Enter' && !e.altKey && (e.target as HTMLElement).tagName !== 'BUTTON') {
      e.preventDefault();
      if (canCompare) compare();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      app.closeTab(tab.id);
    }
  }

  const kindIcon = (k: string) => (k === 'dir' ? 'folder' : k === 'file' ? 'fileMd' : 'file');
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="select-view" onkeydown={onKey}>
  <div class="dlg card" role="form" aria-label={tl('ファイルまたはフォルダの選択')}>
    <header>
      <div class="brand">
        <img src="/app-icon.svg" alt="" width="40" height="40" />
        <div>
          <div class="name">EasyMarkdownReview</div>
          <div class="sub">{tl('ファイルまたはフォルダの選択')}</div>
        </div>
      </div>
      <div class="hbtns">
        <button class="btn small" onclick={onHelp}><Icon name="help" size={16} />{tl('ヘルプ')}</button>
        <button class="btn small" title="Alt+O" onclick={onSettings}><Icon name="settings" size={16} />{tl('設定…')}</button>
      </div>
    </header>

    {#each [{ side: 'left', n: 1, label: tl('左・旧'), key: 'a', bkey: 'b' }, { side: 'right', n: 2, label: tl('右・新'), key: 'd', bkey: 'r' }] as const as row}
      <fieldset class="path" data-drop-side={row.side}>
        <legend>{tl('{n} 番目のファイルまたはフォルダ（{label}）', { n: row.n, label: row.label })}</legend>
        <div class="line">
          <span class="kind" class:bad={kinds[row.side] === 'none'}><Icon name={kindIcon(kinds[row.side])} size={16} /></span>
          {#if row.side === 'left'}
            <ComboInput kind="path" items={history.left} bind:input={leftInput} bind:value={tab.left} placeholder={tl('パスを入力、参照、またはここへドラッグ＆ドロップ')} />
          {:else}
            <ComboInput kind="path" items={history.right} bind:value={tab.right} placeholder={tl('パスを入力、参照、またはここへドラッグ＆ドロップ（省略するとプレビュー）')} />
          {/if}
          <button class="btn small" bind:this={browseBtn[row.side]} title="Alt+{row.bkey.toUpperCase()}" onclick={() => browse(row.side)}>{tl('参照…')}</button>
        </div>
        <div class="line opts">
          {#if row.side === 'left'}
            <label class="ck" title="Alt+A"><input type="checkbox" bind:checked={tab.leftReadonly} />{tl('読み取り専用')}</label>
          {:else}
            <label class="ck" title="Alt+D"><input type="checkbox" bind:checked={tab.rightReadonly} />{tl('読み取り専用')}</label>
          {/if}
          {#if row.side === 'left'}
            <button class="btn subtle small" onclick={swap} title={tl('1 番目と 2 番目を入れ替えます')}><Icon name="swap" size={16} />{tl('1 番目と 2 番目を交換')}</button>
          {/if}
        </div>
      </fieldset>
    {/each}

    <div class="groups">
      <fieldset class:dim={!bothDirs}>
        <legend>{tl('フォルダ：フィルター')}</legend>
        <div class="line">
          <select class="select" bind:value={tab.filter}>
            <option value="md">{tl('*.md;*.markdown（Markdown のみ）')}</option>
            <option value="all">{tl('*.*（すべてのファイル）')}</option>
          </select>
        </div>
        <label class="ck" title="Alt+I"><input type="checkbox" bind:checked={tab.recursive} />{tl('サブフォルダを含める')}</label>
      </fieldset>
      <fieldset class:dim={bothDirs}>
        <legend>{tl('ファイル：比較方法')}</legend>
        <div class="line">
          <select class="select" bind:value={view}>
            <option value="text">{tl('テキスト比較')}</option>
            <option value="side">{tl('プレビューを並べて比較')}</option>
            <option value="inline">{tl('見え消し（1 枚に表示）')}</option>
          </select>
        </div>
        <span class="muted hint">{tl('比較を開いた後も Ctrl+1 / 2 / 3 で切り替えられます')}</span>
      </fieldset>
    </div>

    <footer>
      <div class="msg" class:bad={/無効|できません/.test(message)} role="status">{message}</div>
      <div class="split">
        <button class="btn primary" title="Alt+M / Enter" disabled={!canCompare} onclick={() => compare()}>{tl('比較')}</button>
        <button class="btn primary icon drop" disabled={!canCompare} title={tl('比較方法を選んで開く')} aria-label={tl('比較方法を選んで開く')} onclick={compareMenu}><Icon name="chevronDown" size={14} /></button>
      </div>
      <button class="btn" onclick={() => app.closeTab(tab.id)}>{tl('キャンセル')}</button>
    </footer>
  </div>
</div>

<style>
  .select-view {
    position: absolute;
    inset: 0;
    overflow: auto;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--bg3);
  }
  .dlg {
    width: min(1100px, 100%);
    padding: 0;
    box-shadow: var(--shadow16);
    border-radius: var(--radius-l);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 18px;
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg1);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .name {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.2px;
  }
  .sub {
    color: var(--fg2);
  }
  .hbtns {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  fieldset {
    margin: 0;
    padding: 10px 18px 12px;
    border: 0;
    border-bottom: 1px solid var(--stroke3);
    min-width: 0;
  }
  legend {
    float: left;
    width: 100%;
    padding: 0;
    margin-bottom: 6px;
    font-size: 13px;
    color: var(--fg2);
  }
  .line {
    clear: both;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .line :global(.input) {
    flex: 1;
    min-width: 0;
    font-family: var(--code-font);
  }
  .opts {
    margin-top: 6px;
    gap: 16px;
  }
  .kind {
    display: grid;
    place-items: center;
    width: 24px;
    color: var(--fg2);
  }
  .kind.bad {
    color: var(--danger);
  }
  .ck {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    user-select: none;
  }
  .groups {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .groups fieldset + fieldset {
    border-left: 1px solid var(--stroke3);
  }
  .groups .line {
    margin-bottom: 8px;
  }
  .groups .select {
    flex: 1;
  }
  .dim {
    opacity: 0.6;
  }
  .hint {
    font-size: 12px;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 18px;
    background: var(--bg2);
  }
  .msg {
    flex: 1;
    color: var(--fg2);
  }
  .msg.bad {
    color: var(--danger);
    font-weight: 600;
  }
  .split {
    display: inline-flex;
  }
  .split .btn:first-child {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
    min-width: 96px;
  }
  /* ∨ はアイコンだけのボタン（icon）なので、文字のボタンの最小幅 96px は付かない */
  .split .drop {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
    border-left: 1px solid rgba(255, 255, 255, 0.35);
    padding: 0 8px;
  }
</style>
