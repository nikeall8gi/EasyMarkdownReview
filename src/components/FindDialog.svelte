<script lang="ts" module>
  /** 検索する文字列の履歴（アプリ起動中のみ保持。ファイルには保存しない） */
  const findHistory: string[] = [];
  const replaceHistory: string[] = [];
  function remember(list: string[], v: string) {
    if (!v) return;
    const i = list.indexOf(v);
    if (i >= 0) list.splice(i, 1);
    list.unshift(v);
    list.length = Math.min(list.length, 20);
  }
  /** ダイアログを閉じても位置とオプションを覚えておく */
  const saved = { x: -1, y: 72, wholeWord: false, caseSensitive: false, regexp: false, noWrap: false, keepOpen: true };
</script>

<script lang="ts">
  /**
   * 検索（Ctrl+F）・置換（Ctrl+H / Ctrl+R）ダイアログ。WinMerge の検索・置換ダイアログに相当する。
   * モードレス（開いたまま本文を操作できる）で、タイトルバーをドラッグして移動できる。
   */
  import { onMount } from 'svelte';
  import { app, type FindQuery } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import ComboInput from './ComboInput.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { replaceMode, canReplace, onClose }: { replaceMode: boolean; canReplace: boolean; onClose: () => void } = $props();

  let text = $state(app.lastFind?.text ?? findHistory[0] ?? '');
  let replacement = $state(replaceHistory[0] ?? '');
  let wholeWord = $state(saved.wholeWord);
  let caseSensitive = $state(saved.caseSensitive);
  let regexp = $state(saved.regexp);
  let noWrap = $state(saved.noWrap);
  let keepOpen = $state(saved.keepOpen);
  let result = $state<{ index: number; total: number } | null>(null);
  let message = $state('');
  let pos = $state({ x: saved.x, y: saved.y });
  let input = $state<HTMLInputElement | null>(null);
  let replaceInput = $state<HTMLInputElement | null>(null);
  let dlg = $state<HTMLDivElement | null>(null);

  const q = (): FindQuery => ({ text, caseSensitive, regexp, wholeWord });
  const regexError = $derived.by(() => {
    if (!regexp || !text) return '';
    try {
      new RegExp(text);
      return '';
    } catch {
      return tl('正規表現が正しくありません');
    }
  });

  $effect(() => {
    Object.assign(saved, { wholeWord, caseSensitive, regexp, noWrap, keepOpen });
  });

  export function focus() {
    input?.focus();
    input?.select();
  }

  /** 次（1）／前（-1）を検索する。戻り値：見つかったか */
  export function find(dir: 1 | -1): boolean {
    const c = app.controller();
    message = '';
    if (!c?.find || !text || regexError) {
      result = null;
      c?.clearFind?.();
      return false;
    }
    const before = result?.index ?? 0;
    const r = c.find(q(), dir);
    app.lastFind = { ...q(), noWrap };
    remember(findHistory, text);
    if (r.total === 0) {
      result = r;
      message = tl('「{text}」は見つかりません', { text });
      return false;
    }
    // 「最後まで検索した後ループしない」：折り返したら元に戻して知らせる
    const wrapped = before > 0 && ((dir > 0 && r.index <= before) || (dir < 0 && r.index >= before));
    if (noWrap && wrapped) {
      result = c.find(q(), dir > 0 ? -1 : 1);
      message = dir > 0 ? tl('文書の末尾まで検索しました') : tl('文書の先頭まで検索しました');
      return false;
    }
    result = r;
    if (wrapped) message = dir > 0 ? tl('末尾まで検索したので先頭から検索しました') : tl('先頭まで検索したので末尾から検索しました');
    return true;
  }

  function findAndMaybeClose(dir: 1 | -1) {
    const ok = find(dir);
    if (ok && !keepOpen && !replaceMode) close(false);
  }

  function doReplace(all: boolean) {
    const c = app.controller();
    if (!c?.replace || !text || regexError) return;
    remember(findHistory, text);
    remember(replaceHistory, replacement);
    const n = c.replace(q(), replacement, all);
    if (all) {
      message = tl('{n} 件置換しました', { n });
      app.toast(message, 'success', 2000);
    }
    find(1);
  }

  function close(clear = true) {
    if (clear) app.controller()?.clearFind?.();
    onClose();
  }

  /** WinMerge と同じ Alt+英字のアクセスキー */
  function accessKey(e: KeyboardEvent): boolean {
    if (!e.altKey || e.ctrlKey || e.key.length !== 1) return false;
    switch (e.key.toLowerCase()) {
      case 'n': focus(); return true;
      case 'w': wholeWord = !wholeWord; return true;
      case 'c': caseSensitive = !caseSensitive; return true;
      case 'e': regexp = !regexp; return true;
      case 'o': noWrap = !noWrap; return true;
      case 'd': if (!replaceMode) keepOpen = !keepOpen; return true;
      case 'f': findAndMaybeClose(1); return true;
      case 'p':
        if (replaceMode) replaceInput?.focus();
        else findAndMaybeClose(-1);
        return true;
      case 'r': if (replaceMode && canReplace) doReplace(false); return true;
      case 'a': if (replaceMode && canReplace) doReplace(true); return true;
    }
    return false;
  }

  function onKey(e: KeyboardEvent) {
    if (accessKey(e)) {
      e.preventDefault();
      e.stopPropagation();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (replaceMode && e.target === replaceInput && canReplace) doReplace(false);
      else findAndMaybeClose(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  // ---- タイトルバーのドラッグで移動
  function startDrag(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('button') || !dlg) return;
    const r = dlg.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    const move = (ev: PointerEvent) => {
      pos = {
        x: Math.max(0, Math.min(window.innerWidth - r.width, ev.clientX - dx)),
        y: Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy)),
      };
      saved.x = pos.x;
      saved.y = pos.y;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  onMount(() => {
    if (pos.x < 0 && dlg) pos = { x: window.innerWidth - dlg.offsetWidth - 340, y: pos.y };
    focus();
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="find-dlg card"
  role="dialog"
  aria-label={replaceMode ? tl('置換') : tl('検索')}
  tabindex="-1"
  bind:this={dlg}
  style="left:{Math.max(0, pos.x)}px;top:{pos.y}px"
  onkeydown={onKey}
>
  <div class="title" onpointerdown={startDrag}>
    <span>{replaceMode ? tl('置換') : tl('検索')}</span>
    <button class="btn subtle small icon" title={tl('閉じる (Esc)')} onclick={() => close()}><Icon name="close" size={14} /></button>
  </div>
  <div class="body">
    <div class="fields">
      <label class="field">
        <span title="Alt+N">{tl('検索する文字列')}</span>
        <ComboInput items={findHistory} bind:input bind:value={text} oninput={() => ((result = null), (message = ''))} />
      </label>
      {#if replaceMode}
        <label class="field">
          <span title="Alt+P">{tl('置換後の文字列')}</span>
          <ComboInput items={replaceHistory} bind:input={replaceInput} bind:value={replacement} disabled={!canReplace} />
        </label>
      {/if}

      <div class="checks">
        <label title="Alt+W"><input type="checkbox" bind:checked={wholeWord} />{tl('単語単位で探す')}</label>
        <label title="Alt+C"><input type="checkbox" bind:checked={caseSensitive} />{tl('大文字と小文字を区別する')}</label>
        <label title="Alt+E"><input type="checkbox" bind:checked={regexp} />{tl('正規表現')}</label>
        <label title="Alt+O"><input type="checkbox" bind:checked={noWrap} />{tl('最後まで検索したら止める')}</label>
        {#if !replaceMode}
          <label title="Alt+D"><input type="checkbox" bind:checked={keepOpen} />{tl('検索後もこの画面を閉じない')}</label>
        {/if}
      </div>
      {#if replaceMode && !canReplace}
        <p class="note">{tl('置換は 設定 → 一般 →「編集モード」をオンにすると使えます')}</p>
      {/if}
    </div>
    <div class="buttons">
      <button class="btn primary" disabled={!text || !!regexError} title="Enter / Alt+F" onclick={() => findAndMaybeClose(1)}>{tl('次を検索')}</button>
      {#if replaceMode}
        <button class="btn" disabled={!text || !canReplace || !!regexError} title="Alt+R" onclick={() => doReplace(false)}>{tl('置換')}</button>
        <button class="btn" disabled={!text || !canReplace || !!regexError} title="Alt+A" onclick={() => doReplace(true)}>{tl('すべて置換')}</button>
      {:else}
        <button class="btn" disabled={!text || !!regexError} title="Alt+P" onclick={() => findAndMaybeClose(-1)}>{tl('前を検索')}</button>
      {/if}
      <button class="btn" onclick={() => close()}>{tl('キャンセル')}</button>
    </div>
  </div>
  <div class="status" class:bad={!!regexError || /見つかりません/.test(message)} role="status">
    {#if regexError}
      {regexError}
    {:else if message}
      {message}{result && result.total ? tl('（{index} / {total} 件）', { index: result.index, total: result.total }) : ''}
    {:else if result}
      {result.total ? tl('{index} / {total} 件', { index: result.index, total: result.total }) : tl('見つかりません')}
    {:else}
      {tl('Enter：次を検索 Shift+Enter：前を検索 F3 / Shift+F3：閉じた後も続けて検索')}
    {/if}
  </div>
</div>

<style>
  .find-dlg {
    position: fixed;
    z-index: 600;
    width: 520px;
    padding: 0;
    box-shadow: var(--shadow28);
    border-radius: var(--radius-l);
    overflow: hidden;
  }
  .title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 6px 6px 14px;
    font-weight: 600;
    cursor: move;
    user-select: none;
    background: var(--bg2);
    border-bottom: 1px solid var(--stroke2);
  }
  .body {
    display: flex;
    gap: 14px;
    padding: 12px 14px;
  }
  .fields {
    flex: 1;
    min-width: 0;
  }
  .field {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  .field span {
    white-space: nowrap;
  }
  .field :global(.input) {
    min-width: 0;
  }
  .checks {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .checks label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    user-select: none;
  }
  .buttons {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 124px;
  }
  .buttons .btn {
    justify-content: center;
  }
  .note {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--fg3);
  }
  .status {
    padding: 6px 14px;
    font-size: 12px;
    color: var(--fg3);
    border-top: 1px solid var(--stroke3);
    background: var(--bg2);
  }
  .status.bad {
    color: var(--danger);
    font-weight: 600;
  }
</style>
