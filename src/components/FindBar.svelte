<script lang="ts">
  /** 検索（Ctrl+F）・置換（Ctrl+R / Ctrl+H、編集モードのみ）バー */
  import { app, type FindQuery } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';

  let { replaceMode, canReplace, onClose }: { replaceMode: boolean; canReplace: boolean; onClose: () => void } = $props();
  let text = $state('');
  let replacement = $state('');
  let caseSensitive = $state(false);
  let regexp = $state(false);
  let wholeWord = $state(false);
  let result = $state<{ index: number; total: number } | null>(null);
  let input: HTMLInputElement;

  const q = (): FindQuery => ({ text, caseSensitive, regexp, wholeWord });

  export function focus() {
    input?.focus();
    input?.select();
  }

  export function find(dir: 1 | -1) {
    const c = app.controller();
    if (!c?.find || !text) {
      result = null;
      c?.clearFind?.();
      return;
    }
    result = c.find(q(), dir);
  }

  function doReplace(all: boolean) {
    const c = app.controller();
    if (!c?.replace || !text) return;
    const n = c.replace(q(), replacement, all);
    if (all) app.toast(`${n} 件置換しました`, 'success', 2000);
    find(1);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      find(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  function close() {
    app.controller()?.clearFind?.();
    onClose();
  }

  $effect(() => {
    focus();
  });
</script>

<div class="findbar card" role="search">
  <div class="row">
    <Icon name="search" size={16} />
    <input class="input" placeholder="検索（Enter: 次 / Shift+Enter: 前）" bind:value={text} bind:this={input} onkeydown={onKey} oninput={() => find(1)} />
    <span class="count">{result ? (result.total ? `${result.index} / ${result.total}` : '0 件') : ''}</span>
    <button class="btn subtle small" class:on={caseSensitive} title="大文字と小文字を区別" onclick={() => ((caseSensitive = !caseSensitive), find(1))}>Aa</button>
    <button class="btn subtle small" class:on={wholeWord} title="単語単位" onclick={() => ((wholeWord = !wholeWord), find(1))}>ab|</button>
    <button class="btn subtle small" class:on={regexp} title="正規表現" onclick={() => ((regexp = !regexp), find(1))}>.*</button>
    <button class="btn subtle small icon" title="前を検索 (Shift+F3)" onclick={() => find(-1)}><Icon name="up" size={16} /></button>
    <button class="btn subtle small icon" title="次を検索 (F3)" onclick={() => find(1)}><Icon name="down" size={16} /></button>
    <button class="btn subtle small icon" title="閉じる (Esc)" onclick={close}><Icon name="close" size={16} /></button>
  </div>
  {#if replaceMode}
    <div class="row">
      <Icon name="replace" size={16} />
      {#if canReplace}
        <input class="input" placeholder="置換後の文字列" bind:value={replacement} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), doReplace(false))} />
        <button class="btn small" onclick={() => doReplace(false)}>置換</button>
        <button class="btn small" onclick={() => doReplace(true)}>すべて置換</button>
      {:else}
        <span class="muted note">置換はテキスト比較ビューの編集モードで使えます（設定 → 一般 → 編集モード）</span>
      {/if}
    </div>
  {/if}
</div>

<style>
  .findbar {
    position: absolute;
    top: 8px;
    right: 24px;
    z-index: 50;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    box-shadow: var(--shadow16);
    width: min(560px, calc(100% - 48px));
  }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--fg2);
  }
  .input {
    flex: 1;
    min-width: 120px;
    min-height: 28px;
    padding: 3px 8px;
  }
  .count {
    min-width: 64px;
    text-align: right;
    font-size: 12px;
    color: var(--fg3);
  }
  .note {
    font-size: 12px;
    padding-left: 4px;
  }
</style>
