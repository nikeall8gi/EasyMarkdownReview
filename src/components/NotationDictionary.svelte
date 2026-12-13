<script lang="ts">
  /**
   * 表記チェックの辞書の一覧（右の欄）。上の欄に「誤」「正」「説明」を入れて追加し、行を押すと直せる。
   * 設定の［表記チェック］の辞書と同じものを直す（設定にすぐ保存する）。文書を開いていなくても見られる
   */
  import { tick } from 'svelte';
  import { basename } from '../lib/api';
  import { app } from '../lib/state/app.svelte';
  import { dictionaryEntries, type DictionaryEntry } from '../lib/notation';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  /** 今の文書で当たった数（「誤」ごと） */
  let { counts = new Map<string, number>() }: { counts?: Map<string, number> } = $props();

  const entries = $derived(dictionaryEntries(app.settings.notation.dictionary));
  let from = $state('');
  let to = $state('');
  let note = $state('');
  let editing = $state<DictionaryEntry | null>(null);
  let query = $state('');
  /** 外した直後だけ出す［元に戻す］（外す前の辞書） */
  let undo = $state<{ src: string; from: string } | null>(null);
  let fromEl = $state<HTMLInputElement>();
  let toEl = $state<HTMLInputElement>();

  const f = $derived(from.trim());
  const t = $derived(to.trim());
  const same = $derived(!!f && f === t);
  /** 同じ「誤」の組（直している行は除く） */
  const dup = $derived(f ? entries.find((e) => e.from === f && e.line !== editing?.line) : undefined);
  const q = $derived(query.trim().toLowerCase());
  const shown = $derived(q ? entries.filter((e) => [e.from, e.to, e.note ?? ''].some((v) => v.toLowerCase().includes(q))) : entries);

  // 右クリックの［辞書に追加…］や結果の［辞書に登録］から来た組を受け取る
  $effect(() => {
    const d = app.dictDraft;
    if (!d) return;
    app.dictDraft = null;
    const ex = dictionaryEntries(app.settings.notation.dictionary).find((e) => e.from === d.from);
    if (ex && (!d.to || d.to === ex.to)) return edit(ex);
    editing = null;
    from = d.from;
    to = d.to;
    note = d.note ?? '';
    void tick().then(() => (d.from ? toEl : fromEl)?.focus());
  });

  function clear() {
    editing = null;
    from = to = note = '';
  }

  function edit(e: DictionaryEntry) {
    editing = e;
    from = e.from;
    to = e.to;
    note = e.note ?? '';
    undo = null;
    void tick().then(() => toEl?.select());
  }

  function save(e: Event) {
    e.preventDefault();
    if (!f || !t || same || (editing && dup)) return;
    const line = editing?.line ?? dup?.line;
    app.putDictionary({ from: f, to: t, ...(note.trim() ? { note: note.trim() } : {}) }, line);
    app.toast(line === undefined ? tl('辞書に「{from}」を追加しました', { from: f }) : tl('辞書の「{from}」を直しました', { from: f }), 'success', 1800);
    undo = null;
    clear();
    fromEl?.focus();
  }

  function remove(e: DictionaryEntry) {
    undo = { src: app.settings.notation.dictionary, from: e.from };
    app.putDictionary(null, e.line);
    if (editing?.line === e.line) clear();
    else if (editing && editing.line > e.line) editing = { ...editing, line: editing.line - 1 };
  }

  function restore() {
    if (!undo) return;
    app.settings.notation.dictionary = undo.src;
    app.saveSettingsSoon();
    undo = null;
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && (editing || f || t)) {
      e.stopPropagation();
      clear();
    }
  }

  const g = $derived(app.glossary);
  const gpath = $derived(app.settings.notation.glossaryPath);
</script>

<div class="dv" data-tour="notation-dict">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <form class="add" onsubmit={save} onkeydown={onKey}>
    <div class="r">
      <input class="input" bind:this={fromEl} bind:value={from} maxlength="100" placeholder={tl('使わない書き方')} aria-label={tl('誤（使わない書き方）')} />
      <Icon name="arrowRight" size={14} />
      <input class="input" bind:this={toEl} bind:value={to} maxlength="100" placeholder={tl('正しい書き方')} aria-label={tl('正（正しい書き方）')} />
    </div>
    <div class="r">
      <input class="input" bind:value={note} maxlength="200" placeholder={tl('説明（なくても可）')} aria-label={tl('説明（コメントに添える・なくても可）')} />
      {#if editing}<button type="button" class="btn subtle" onclick={clear}>{tl('やめる')}</button>{/if}
      <button type="submit" class="btn primary" disabled={!f || !t || same || !!(editing && dup)}>{editing ? tl('辞書を更新') : dup ? tl('置き換え') : tl('辞書に追加')}</button>
    </div>
    {#if same}<span class="msg err">{tl('誤と正が同じです')}</span>
    {:else if dup && editing}<span class="msg err">{tl('同じ「誤」が辞書にあります')}</span>
    {:else if dup}<span class="msg">{tl('「{from}」は登録済み（→ {to}）［置き換え］で直す', { from: dup.from, to: dup.to })}</span>
    {:else if editing}<span class="msg">{tl('「{from}」を直しています', { from: editing.from })}</span>{/if}
  </form>

  <div class="tools">
    <span class="cnt">{tl('{n} 組', { n: entries.length })}</span>
    {#if entries.length > 5}<input class="input q" type="search" bind:value={query} placeholder={tl('絞り込み')} aria-label={tl('辞書を絞り込み')} />{/if}
    <span class="sp"></span>
    <button class="btn subtle small" title={tl('設定で、辞書を文字でまとめて書き換える')} onclick={() => app.openSettings('notation')}><Icon name="edit" size={14} />{tl('まとめて編集…')}</button>
  </div>

  {#if undo}
    <div class="undo" role="status"><span>{tl('「{from}」を外しました', { from: undo.from })}</span><button class="btn subtle small" onclick={restore}>{tl('元に戻す')}</button></div>
  {/if}

  <div class="list" role="list" aria-label={tl('表記の辞書')}>
    {#each shown as e (e.line)}
      {@const n = counts.get(e.from) ?? 0}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div class="de" class:on={editing?.line === e.line} role="listitem" onclick={() => edit(e)} title={tl('押すと直せる')}>
        <span class="pair"><s>{e.from}</s><Icon name="arrowRight" size={12} /><b>{e.to}</b></span>
        {#if e.note}<span class="nt" title={e.note}>{e.note}</span>{/if}
        {#if n}<span class="hits" title={tl('この文書に {n} か所', { n })}>{n}</span>{/if}
        <button class="btn subtle icon small del" title={tl('辞書から外す')} aria-label={tl('「{from}」を辞書から外す', { from: e.from })} onclick={(ev) => (ev.stopPropagation(), remove(e))}><Icon name="close" size={14} /></button>
      </div>
    {:else}
      <div class="empty muted">{entries.length ? tl('当てはまる組はありません') : tl('辞書はまだ空です 上の欄に「誤」と「正」を入れて［辞書に追加］')}</div>
    {/each}
  </div>

  <footer>
    <Icon name="file" size={14} />
    <span class="gn">{tl('用語集')}</span>
    {#if gpath}
      <span class="gf" title={gpath}>{basename(gpath)}</span>
      <span class="muted">{g.loading ? tl('読み込み中…') : g.error && g.path === gpath ? tl('読めません') : g.path === gpath ? tl('{n} 組', { n: g.pairs.length }) : ''}</span>
      <span class="sp"></span>
      <button class="btn subtle small" onclick={() => app.loadGlossary(true)}>{tl('読み直す')}</button>
    {:else}
      <span class="muted">{tl('なし')}</span>
      <span class="sp"></span>
    {/if}
    <button class="btn subtle small" onclick={() => app.pickGlossary()}>{tl('選択…')}</button>
  </footer>
</div>

<style>
  .dv {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .add {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--stroke2);
  }
  .r {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .r .input {
    flex: 1;
    min-width: 0;
  }
  .r :global(svg) {
    flex: none;
    color: var(--fg3);
  }
  .r .btn {
    flex: none;
  }
  .msg {
    font-size: 11.5px;
    color: var(--fg2);
  }
  .msg.err {
    color: var(--danger);
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--stroke2);
  }
  .cnt {
    flex: none;
    font-size: 12px;
    color: var(--fg2);
  }
  .q {
    flex: 1;
    min-width: 0;
    max-width: 180px;
    min-height: 26px;
    padding: 2px 8px;
    font-size: 12px;
  }
  .q:focus {
    padding-bottom: 1px;
  }
  .sp {
    flex: 1;
  }
  .tools .btn,
  footer .btn {
    flex: none;
  }
  .undo {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    font-size: 12px;
    background: var(--bg2);
    border-bottom: 1px solid var(--stroke2);
  }
  .undo span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .de {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 30px;
    padding: 0 4px 0 8px;
    border-radius: 6px;
    font-size: 12.5px;
    cursor: pointer;
  }
  .de:hover {
    background: var(--bg-hover, var(--bg2));
  }
  .de.on {
    background: var(--brand-bg-subtle, color-mix(in srgb, #0f6cbd 12%, transparent));
  }
  .pair {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    white-space: nowrap;
  }
  .pair s {
    color: var(--fg2);
    text-decoration-color: var(--danger);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pair b {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pair :global(svg) {
    flex: none;
    color: var(--fg3);
  }
  .nt {
    flex: 1 1 0;
    min-width: 0;
    font-size: 11px;
    color: var(--fg3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hits {
    flex: none;
    margin-left: auto;
    min-width: 18px;
    padding: 0 6px;
    border-radius: 9px;
    font-size: 11px;
    text-align: center;
    background: color-mix(in srgb, #ffb900 40%, transparent);
    font-variant-numeric: tabular-nums;
  }
  .del {
    flex: none;
    margin-left: auto;
    opacity: 0;
  }
  .hits + .del {
    margin-left: 0;
  }
  .de:hover .del,
  .de.on .del,
  .del:focus-visible {
    opacity: 1;
  }
  .empty {
    padding: 20px 12px;
    text-align: center;
    font-size: 12px;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-top: 1px solid var(--stroke2);
    font-size: 12px;
    min-width: 0;
  }
  footer :global(svg) {
    flex: none;
    color: var(--fg3);
  }
  .gn {
    flex: none;
    color: var(--fg2);
  }
  .gf {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  footer .muted {
    flex: none;
  }
</style>
