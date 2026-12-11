<script lang="ts">
  import { closeOnLeave } from '../lib/closeOnLeave';
  import type { MenuItem } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';

  let { x, y, items: source, anchor, onClose }: { x: number; y: number; items: MenuItem[] | (() => MenuItem[]); anchor?: Element; onClose: () => void } = $props();
  const items = $derived(typeof source === 'function' ? source() : source);
  let menu: HTMLDivElement;
  let subEl = $state<HTMLDivElement | null>(null);
  let pos = $state({ left: 0, top: 0 });
  let focusIdx = $state(-1);
  /** 開いているサブメニュー（items の添字）と、その中のフォーカス */
  let subOpen = $state(-1);
  let subFocus = $state(-1);
  let subAt = $state({ x: 0, y: 0, left: 0 });
  let subPos = $state({ left: 0, top: 0 });
  const btns: HTMLButtonElement[] = [];

  // ボタンから開いたメニューは、カーソルが離れたら閉じる
  $effect(() => {
    if (anchor) return closeOnLeave(() => [anchor, menu, subEl], onClose);
  });

  $effect(() => {
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    pos = { left: Math.min(x, window.innerWidth - w - 6), top: Math.min(y, window.innerHeight - h - 6) };
    menu.focus();
  });

  // サブメニューは右に出す。はみ出すときは左へ
  $effect(() => {
    if (!subEl) return;
    const w = subEl.offsetWidth;
    const h = subEl.offsetHeight;
    const left = subAt.x + w + 6 > window.innerWidth ? Math.max(6, subAt.left - w - 2) : subAt.x;
    subPos = { left, top: Math.max(6, Math.min(subAt.y - 5, window.innerHeight - h - 6)) };
  });

  const enabledOf = (list: MenuItem[]) => list.map((it, i) => (!it.separator && !it.disabled ? i : -1)).filter((i) => i >= 0);

  function openSub(i: number, focusFirst = false) {
    const it = items[i];
    if (!it?.children || it.disabled) {
      subOpen = -1;
      return;
    }
    const r = btns[i]?.getBoundingClientRect();
    if (r) subAt = { x: r.right + 2, y: r.top, left: r.left };
    subOpen = i;
    subFocus = focusFirst ? (enabledOf(it.children)[0] ?? -1) : -1;
  }

  function run(it: MenuItem, i = -1) {
    if (it.disabled || it.separator) return;
    if (it.children) {
      if (i >= 0) openSub(i, true);
      return;
    }
    // チェックの項目は、続けて選べるよう閉じない
    if (it.checked === undefined) onClose();
    it.action?.();
  }

  function onKey(e: KeyboardEvent) {
    const inSub = subOpen >= 0;
    const list = inSub ? (items[subOpen].children ?? []) : items;
    const enabled = enabledOf(list);
    const cur = inSub ? subFocus : focusIdx;
    const setCur = (v: number) => (inSub ? (subFocus = v) : (focusIdx = v));
    if (e.key === 'Escape') {
      e.preventDefault();
      if (inSub) subOpen = -1;
      else onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const p = enabled.indexOf(cur);
      const n = e.key === 'ArrowDown' ? (p + 1) % enabled.length : (p - 1 + enabled.length) % enabled.length;
      setCur(enabled[n] ?? -1);
    } else if (e.key === 'ArrowRight' && !inSub && focusIdx >= 0 && items[focusIdx].children) {
      e.preventDefault();
      openSub(focusIdx, true);
    } else if (e.key === 'ArrowLeft' && inSub) {
      e.preventDefault();
      subOpen = -1;
    } else if (e.key === 'Enter' && cur >= 0) {
      e.preventDefault();
      run(list[cur], inSub ? -1 : cur);
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="backdrop" onmousedown={onClose} oncontextmenu={(e) => { e.preventDefault(); onClose(); }}></div>
<div class="menu" role="menu" tabindex="-1" bind:this={menu} style="left:{pos.left}px;top:{pos.top}px" onkeydown={onKey}>
  {#each items as it, i}
    {#if it.separator}
      <div class="sep"></div>
    {:else}
      <button
        class="item"
        class:danger={it.danger}
        class:focus={i === focusIdx || i === subOpen}
        role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={it.checked}
        aria-haspopup={it.children ? 'menu' : undefined}
        aria-expanded={it.children ? i === subOpen : undefined}
        disabled={it.disabled}
        bind:this={btns[i]}
        onclick={() => run(it, i)}
        onmouseenter={() => {
          focusIdx = i;
          if (it.children) openSub(i);
          else subOpen = -1;
        }}
      >
        <span class="ic">{#if it.checked}<Icon name="check" size={16} />{:else if it.icon}<Icon name={it.icon} size={16} />{/if}</span>
        <span class="lbl">{it.label}</span>
        {#if it.shortcut}<span class="sc">{it.shortcut}</span>{/if}
        {#if it.children}<span class="arrow"><Icon name="chevronRight" size={12} /></span>{/if}
      </button>
    {/if}
  {/each}
</div>
{#if subOpen >= 0 && items[subOpen]?.children}
  <div class="menu sub" role="menu" tabindex="-1" bind:this={subEl} style="left:{subPos.left}px;top:{subPos.top}px">
    {#each items[subOpen].children ?? [] as ch, k}
      {#if ch.separator}
        <div class="sep"></div>
      {:else}
        <button class="item" class:danger={ch.danger} class:focus={k === subFocus} role={ch.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={ch.checked} disabled={ch.disabled} onclick={() => run(ch)} onmouseenter={() => (subFocus = k)}>
          <span class="ic">{#if ch.checked}<Icon name="check" size={16} />{:else if ch.icon}<Icon name={ch.icon} size={16} />{/if}</span>
          <span class="lbl">{ch.label}</span>
          {#if ch.shortcut}<span class="sc">{ch.shortcut}</span>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 900;
  }
  .menu {
    position: fixed;
    z-index: 901;
    min-width: 220px;
    max-width: 420px;
    padding: 4px;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-l);
    box-shadow: var(--shadow16);
    outline: none;
    animation: pop 0.12s var(--ease);
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
  }
  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 32px;
    padding: 4px 10px 4px 8px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg1);
    text-align: left;
  }
  .item.focus:not(:disabled) {
    background: var(--bg-hover);
  }
  .item:disabled {
    color: var(--fg-disabled);
  }
  .item.danger {
    color: var(--danger);
  }
  .ic {
    width: 16px;
    color: var(--fg2);
  }
  .lbl {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sc {
    color: var(--fg3);
    font-size: 12px;
    padding-left: 16px;
  }
  .arrow {
    display: flex;
    color: var(--fg3);
    padding-left: 8px;
  }
  .sub {
    z-index: 902;
  }
  .sep {
    height: 1px;
    margin: 4px 0;
    background: var(--stroke2);
  }
</style>
