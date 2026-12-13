<script lang="ts">
  /**
   * フォントの選択。一覧はそれぞれのフォントで名前と見本を表示する（<select> ではフォントの違いが見えないため）。
   * この PC に入っていないフォントは選べない。
   */
  import type { FontChoice } from '../lib/settings';
  import { fontAvailable } from '../lib/fonts';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { value = $bindable(), choices, onchange, label }: { value: string; choices: FontChoice[]; onchange?: () => void; label: string } = $props();

  let open = $state(false);
  let hi = $state(-1);
  let btn = $state<HTMLButtonElement | null>(null);
  let pop = $state<HTMLDivElement | null>(null);
  let pos = $state({ top: 0, left: 0, width: 300, maxHeight: 400 });

  const items = $derived.by(() => {
    const list = choices.map((c) => ({ ...c, ok: fontAvailable(c.value) }));
    if (!choices.some((c) => c.value === value)) list.unshift({ label: tl('カスタム'), value, ok: true });
    return list;
  });
  const cur = $derived(items.find((c) => c.value === value) ?? items[0]);

  function show() {
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const h = Math.min(440, Math.max(below, above));
    pos = { top: below >= Math.min(300, h) ? r.bottom + 2 : Math.max(8, r.top - 2 - h), left: r.left, width: Math.max(r.width, 300), maxHeight: h };
    hi = items.findIndex((c) => c.value === value);
    open = true;
  }
  function hide() {
    open = false;
  }
  function pick(i: number) {
    const c = items[i];
    if (!c?.ok) return;
    value = c.value;
    hide();
    btn?.focus();
    onchange?.();
  }
  $effect(() => {
    if (!pop) return;
    if (open) {
      if (!pop.matches(':popover-open')) pop.showPopover?.();
      pop.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    } else if (pop.matches(':popover-open')) pop.hidePopover?.();
  });
  $effect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (e.target instanceof Node && (pop?.contains(e.target) || btn?.contains(e.target))) return;
      hide();
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && pop?.contains(e.target)) return;
      hide();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', hide);
    };
  });

  function step(d: 1 | -1) {
    const n = items.length;
    for (let k = 1; k <= n; k++) {
      const j = (hi + d * k + n * 2) % n;
      if (items[j].ok) return (hi = j);
    }
  }
  function onKey(e: KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') step(e.key === 'ArrowDown' ? 1 : -1);
    else if (e.key === 'Enter' || e.key === ' ') pick(hi);
    else if (e.key === 'Escape') hide();
    else if (e.key === 'Tab') return hide();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<button
  class="fp"
  type="button"
  bind:this={btn}
  aria-haspopup="listbox"
  aria-expanded={open}
  aria-label={tl('{label}のフォント：{label2}', { label, label2: cur?.label })}
  onclick={() => (open ? hide() : show())}
  onkeydown={onKey}
>
  <span class="cur" style="font-family:{value}">{tl(cur?.label ?? '')}</span>
  <Icon name="chevronDown" size={14} />
</button>
<div class="fp-pop" popover="manual" role="listbox" tabindex="-1" aria-label={tl('{label}のフォント', { label })} bind:this={pop} style="top:{pos.top}px;left:{pos.left}px;width:{pos.width}px;max-height:{pos.maxHeight}px">
  {#each items as c, i (c.value + i)}
    <div
      class="it"
      class:on={i === hi}
      class:sel={c.value === value}
      class:na={!c.ok}
      role="option"
      aria-selected={c.value === value}
      aria-disabled={!c.ok}
      tabindex="-1"
      onmouseenter={() => c.ok && (hi = i)}
      onclick={() => pick(i)}
      onkeydown={() => {}}
    >
      <span class="ck">{#if c.value === value}<Icon name="check" size={14} />{/if}</span>
      <span class="txt">
        <span class="nm" style="font-family:{c.ok ? c.value : 'inherit'}">{tl(c.label)}</span>
        {#if c.ok}<span class="smp" style="font-family:{c.value}">{tl('あア亜 Aa 0123 -> =>')}</span>{:else}<span class="smp">{tl('この PC にありません')}</span>{/if}
      </span>
    </div>
  {/each}
</div>

<style>
  .fp {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 260px;
    height: 34px;
    padding: 0 10px 0 12px;
    border: 1px solid var(--stroke1);
    border-bottom-color: var(--stroke-accessible, var(--stroke1));
    border-radius: var(--radius-m);
    background: var(--bg1);
    color: var(--fg1);
    font-size: 14px;
    text-align: left;
  }
  .fp:hover {
    background: var(--bg1-hover, var(--bg-hover));
  }
  .fp[aria-expanded='true'] {
    border-color: var(--brand);
  }
  .cur {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 15px;
  }
  .fp-pop {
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
  }
  .it {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px 6px 6px;
    border-radius: var(--radius-m);
  }
  .it.on {
    background: var(--bg-hover);
  }
  .it.na {
    opacity: 0.45;
  }
  .ck {
    width: 16px;
    flex: none;
    color: var(--brand);
    display: grid;
    place-items: center;
  }
  .txt {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .nm {
    font-size: 15px;
    white-space: nowrap;
  }
  .smp {
    font-size: 12.5px;
    color: var(--fg3);
    white-space: nowrap;
  }
</style>
