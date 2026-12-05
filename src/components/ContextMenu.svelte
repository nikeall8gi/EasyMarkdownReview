<script lang="ts">
  import type { MenuItem } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';

  let { x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void } = $props();
  let menu: HTMLDivElement;
  let pos = $state({ left: 0, top: 0 });
  let focusIdx = $state(-1);

  $effect(() => {
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    pos = { left: Math.min(x, window.innerWidth - w - 6), top: Math.min(y, window.innerHeight - h - 6) };
    menu.focus();
  });

  function run(it: MenuItem) {
    if (it.disabled || it.separator) return;
    onClose();
    it.action?.();
  }

  function onKey(e: KeyboardEvent) {
    const enabled = items.map((it, i) => (!it.separator && !it.disabled ? i : -1)).filter((i) => i >= 0);
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const p = enabled.indexOf(focusIdx);
      const n = e.key === 'ArrowDown' ? (p + 1) % enabled.length : (p - 1 + enabled.length) % enabled.length;
      focusIdx = enabled[n] ?? -1;
    } else if (e.key === 'Enter' && focusIdx >= 0) {
      e.preventDefault();
      run(items[focusIdx]);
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
      <button class="item" class:danger={it.danger} class:focus={i === focusIdx} role="menuitem" disabled={it.disabled} onclick={() => run(it)} onmouseenter={() => (focusIdx = i)}>
        <span class="ic">{#if it.icon}<Icon name={it.icon} size={16} />{/if}</span>
        <span class="lbl">{it.label}</span>
        {#if it.shortcut}<span class="sc">{it.shortcut}</span>{/if}
      </button>
    {/if}
  {/each}
</div>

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
  .sep {
    height: 1px;
    margin: 4px 0;
    background: var(--stroke2);
  }
</style>
