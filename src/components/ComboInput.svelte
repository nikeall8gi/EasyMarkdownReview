<script lang="ts">
  /**
   * 履歴から選べる入力欄（<datalist> の代わり）。
   * WebView2 の <datalist> は幅・配色を変えられず、長いパスの末尾（ファイル名）が切れて見えないため自前で描く。
   * - ▼ ボタン、または ↓ / Alt+↓ で一覧を開く。入力中は、入力した文字を含む候補だけを出す
   * - ↑↓ で選び、Enter で決定、Esc で閉じる
   * - kind="path" のときは、ファイル名を大きく、フォルダを下に小さく（長いときは先頭を省略）表示する
   * 一覧は popover（最前面）に出すので、ダイアログの枠に切られない。
   */
  import type { HTMLInputAttributes } from 'svelte/elements';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let {
    value = $bindable(''),
    input = $bindable(null),
    items,
    kind = 'text',
    class: cls = '',
    ...rest
  }: Omit<HTMLInputAttributes, 'value' | 'list'> & {
    value?: string;
    input?: HTMLInputElement | null;
    items: readonly string[];
    kind?: 'text' | 'path';
    class?: string;
  } = $props();

  let open = $state(false);
  let typed = $state(false); // 入力中に開いた（＝入力した文字で絞り込む）
  let hi = $state(-1);
  let pop = $state<HTMLDivElement | null>(null);
  let pos = $state({ top: 0, left: 0, width: 0, maxHeight: 300 });

  const shown = $derived.by(() => {
    const uniq = [...new Set(items.filter((s) => s))];
    if (!typed) return uniq;
    const q = value.trim().toLowerCase();
    if (!q) return uniq;
    return uniq.filter((s) => s.toLowerCase().includes(q) && s !== value);
  });

  function place() {
    if (!input) return;
    const r = input.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    pos = { top: r.bottom + 2, left: r.left, width: Math.max(r.width, kind === 'path' ? 360 : 200), maxHeight: Math.max(120, Math.min(360, below)) };
    if (pos.left + pos.width > window.innerWidth - 8) pos.left = Math.max(8, window.innerWidth - 8 - pos.width);
  }
  function show(byTyping: boolean) {
    typed = byTyping;
    if (!shown.length) return hide();
    place();
    hi = byTyping ? -1 : Math.max(0, shown.indexOf(value));
    open = true;
  }
  function hide() {
    open = false;
    hi = -1;
  }
  $effect(() => {
    if (!pop) return;
    if (open && shown.length) {
      if (!pop.matches(':popover-open')) pop.showPopover?.();
      pop.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    } else if (pop.matches(':popover-open')) pop.hidePopover?.();
  });
  // 一覧の外をスクロール・ウィンドウの大きさを変えたら閉じる（位置がずれるため）
  $effect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (pop && e.target instanceof Node && pop.contains(e.target)) return;
      hide();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', hide);
    };
  });

  /** 候補を入力欄に入れる（input イベントを出して、bind:value と呼び出し元の oninput に伝える） */
  function pick(s: string) {
    hide();
    if (!input) return;
    input.value = s;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const n = shown.length;
        hi = e.key === 'ArrowDown' ? (hi + 1) % n : hi <= 0 ? n - 1 : hi - 1;
        return;
      }
      if (e.key === 'Enter' && hi >= 0) {
        e.preventDefault();
        e.stopPropagation();
        pick(shown[hi]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        hide();
        return;
      }
      if (e.key === 'Tab') hide();
    } else if (e.key === 'ArrowDown' && !e.ctrlKey && !e.shiftKey && items.length) {
      e.preventDefault();
      e.stopPropagation();
      show(false);
      return;
    }
    (rest.onkeydown as ((e: KeyboardEvent) => void) | undefined)?.(e);
  }
  function onInput(e: Event) {
    (rest.oninput as ((e: Event) => void) | undefined)?.(e);
    if (document.activeElement === input) show(true);
  }

  const split = (p: string) => {
    const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
    return i < 0 || i === p.length - 1 ? { name: p, dir: '' } : { name: p.slice(i + 1), dir: p.slice(0, i) };
  };
  const looksFile = (p: string) => /\.[A-Za-z0-9]{1,8}$/.test(p);
</script>

<span class="cb">
  <input
    {...rest}
    class="input {cls}"
    spellcheck="false"
    autocomplete="off"
    role="combobox"
    aria-expanded={open}
    aria-autocomplete="list"
    bind:this={input}
    bind:value
    onkeydown={onKeyDown}
    oninput={onInput}
    onblur={(e) => {
      hide();
      (rest.onblur as ((e: FocusEvent) => void) | undefined)?.(e);
    }}
  />
  {#if items.length}
    <button
      class="cb-btn"
      type="button"
      tabindex="-1"
      title={tl('履歴から選ぶ (↓)')}
      aria-label={tl('履歴から選ぶ')}
      disabled={rest.disabled}
      onmousedown={(e) => e.preventDefault()}
      onclick={() => {
        if (open) hide();
        else {
          input?.focus();
          show(false);
        }
      }}><Icon name="chevronDown" size={14} /></button
    >
  {/if}
  <div
    class="cb-pop"
    class:path={kind === 'path'}
    popover="manual"
    role="listbox"
    tabindex="-1"
    bind:this={pop}
    style="top:{pos.top}px;left:{pos.left}px;width:{pos.width}px;max-height:{pos.maxHeight}px"
    onmousedown={(e) => e.preventDefault()}
  >
    {#each shown as s, i (s)}
      <div class="cb-item" class:on={i === hi} role="option" aria-selected={i === hi} title={s} tabindex="-1" onmouseenter={() => (hi = i)} onclick={() => pick(s)} onkeydown={() => {}}>
        {#if kind === 'path'}
          {@const p = split(s)}
          <Icon name={looksFile(s) ? 'fileMd' : 'folder'} size={16} />
          <span class="txt">
            <span class="nm">{p.name}</span>
            {#if p.dir}<span class="dir"><bdi>{p.dir}</bdi></span>{/if}
          </span>
        {:else}
          <span class="txt"><span class="one">{s}</span></span>
        {/if}
      </div>
    {/each}
  </div>
</span>

<style>
  .cb {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
  }
  .cb .input {
    flex: 1;
    min-width: 0;
    padding-right: 28px;
  }
  .cb-btn {
    position: absolute;
    right: 3px;
    top: 50%;
    transform: translateY(-50%);
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: var(--radius-m, 4px);
    background: transparent;
    color: var(--fg2);
    cursor: default;
  }
  .cb-btn:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .cb-btn:disabled {
    opacity: 0.4;
  }
  .cb-pop {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 4px;
    overflow-y: auto;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-l, 8px);
    background: var(--bg1);
    color: var(--fg1);
    box-shadow: var(--shadow16, 0 8px 16px rgba(0, 0, 0, 0.14));
    font-size: 13px;
  }
  .cb-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    border-radius: var(--radius-m, 4px);
    color: var(--fg2);
  }
  .cb-item.on {
    background: var(--bg-hover);
    color: var(--fg1);
  }
  .cb-pop.path .cb-item {
    padding: 6px 8px;
  }
  .txt {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .nm,
  .one {
    color: var(--fg1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nm {
    font-weight: 600;
  }
  /* フォルダは長いとき先頭を「…」にして、ファイル名に近い側を見せる */
  .dir {
    font-size: 11.5px;
    color: var(--fg3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    direction: rtl;
    text-align: left;
  }
  .dir bdi {
    direction: ltr;
    unicode-bidi: isolate;
  }
</style>
