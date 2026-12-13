<script lang="ts">
  import { app, tabDirty, type Tab } from '../lib/state/app.svelte';
  import type { IconName } from '../lib/icons';
  import Icon from './Icon.svelte';
  import { dropSlot } from '../lib/tabOrder';
  import { tl } from '../lib/i18n.svelte';

  const icon = (t: Tab): IconName => (t.kind === 'compare' ? 'compare' : t.kind === 'folder' ? 'folderCompare' : t.kind === 'select' ? 'folderOpen' : t.kind === 'gitlab' ? 'branch' : t.kind === 'reviews' ? 'table' : t.kind === 'merge3' ? 'merge' : 'book');

  function menu(e: MouseEvent, t: Tab) {
    e.preventDefault();
    const i = app.tabs.indexOf(t);
    app.openMenu(e.clientX, e.clientY, [
      { label: tl('閉じる'), icon: 'close', shortcut: 'Ctrl+W', action: () => app.closeTab(t.id) },
      { separator: true },
      { label: tl('左へ移動'), disabled: i <= 0, action: () => app.moveTab(t.id, i - 1) },
      { label: tl('右へ移動'), disabled: i >= app.tabs.length - 1, action: () => app.moveTab(t.id, i + 1) },
      { separator: true },
      { label: tl('他のタブをすべて閉じる'), disabled: app.tabs.length < 2, action: () => closeOthers(t.id) },
      { label: tl('すべて閉じる'), action: () => closeOthers(null) },
    ]);
  }

  // ---- ドラッグで並べ替え（WebView2 ではファイルのドロップを受けるため HTML のドラッグは使わず、ポインターで動かす）
  let bar = $state<HTMLDivElement>();
  // 開いたタブが横スクロールの外にあれば、見えるところまで動かす
  $effect(() => {
    const id = app.activeId;
    if (id) bar?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  /** ドラッグ中のタブ・動かした量・入れる位置（ドラッグ中のタブを除いた並びでの番号） */
  let drag = $state<{ id: string; x0: number; dx: number; slot: number; moved: boolean } | null>(null);

  function down(e: PointerEvent, t: Tab) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.close')) return;
    drag = { id: t.id, x0: e.clientX, dx: 0, slot: app.tabs.indexOf(t), moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!drag || !bar) return;
    const dx = e.clientX - drag.x0;
    // 少し動かすまではクリックとして扱う
    if (!drag.moved && Math.abs(dx) < 6) return;
    const others = [...bar.querySelectorAll<HTMLElement>('.tab')].filter((el) => el.dataset.id !== drag!.id);
    const slot = dropSlot(
      others.map((el) => {
        const r = el.getBoundingClientRect();
        return r.left + r.width / 2;
      }),
      e.clientX,
    );
    drag = { ...drag, dx, slot, moved: true };
  }
  function up() {
    if (drag?.moved) app.moveTab(drag.id, drag.slot);
    drag = null;
  }
  /** 入れる位置の印：その位置の前に入るタブ（末尾なら最後のタブの後ろ） */
  const others = $derived(drag?.moved ? app.tabs.filter((x) => x.id !== drag!.id) : []);
  const markBefore = $derived(others[drag?.slot ?? -1]?.id ?? null);
  const markAfter = $derived(drag?.moved && drag.slot >= others.length ? (others[others.length - 1]?.id ?? null) : null);

  async function closeOthers(keep: string | null) {
    for (const x of [...app.tabs]) if (x.id !== keep) await app.closeTab(x.id);
  }
</script>

{#if app.tabs.length}
  <div class="tabbar" class:dragging={drag?.moved} role="tablist" aria-label={tl('開いているタブ')} data-tour="tabs" bind:this={bar}>
    {#each app.tabs as t (t.id)}
      <div
        class="tab"
        class:on={t.id === app.activeId}
        class:lift={drag?.moved && drag.id === t.id}
        class:ins-before={markBefore === t.id}
        class:ins-after={markAfter === t.id}
        style:transform={drag?.moved && drag.id === t.id ? `translateX(${drag.dx}px)` : null}
        data-id={t.id}
        role="tab"
        tabindex="0"
        aria-selected={t.id === app.activeId}
        title={t.title}
        onpointerdown={(e) => down(e, t)}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={() => (drag = null)}
        onclick={() => app.activate(t.id)}
        onkeydown={(e) => e.key === 'Enter' && app.activate(t.id)}
        onauxclick={(e) => e.button === 1 && app.closeTab(t.id)}
        oncontextmenu={(e) => menu(e, t)}
      >
        <Icon name={icon(t)} size={16} />
        <span class="ttl">{t.title}</span>
        {#if 'comments' in t && t.comments.length}<span class="cnt" title={tl('コメント数')}>{t.comments.length}</span>{/if}
        {#if tabDirty(t)}<span class="dirty" title={tl('未保存の変更あり')}>●</span>{/if}
        <button class="close" title={tl('閉じる (Ctrl+W)')} onclick={(e) => (e.stopPropagation(), app.closeTab(t.id))}><Icon name="close" size={12} /></button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .tabbar {
    display: flex;
    gap: 0;
    padding: 4px 6px 0;
    background: var(--canvas);
    /* 下の線は影で描く（選択中のタブがこの線を隠して本文とつながる。overflow で枠線がはみ出せないため） */
    box-shadow: inset 0 -1px 0 var(--stroke1);
    overflow-x: auto;
    scrollbar-width: thin;
    flex: none;
  }
  .tab {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 280px;
    height: 32px;
    padding: 0 4px 0 10px;
    /* タブどうしの境目が分かるよう、どのタブにも枠線を付ける */
    border: 1px solid var(--stroke1);
    border-bottom: 0;
    border-radius: var(--radius-l) var(--radius-l) 0 0;
    background: var(--bg2);
    box-shadow: inset 0 -1px 0 var(--stroke1);
    color: var(--fg2);
    cursor: default;
    flex: none;
    position: relative;
  }
  /* タブどうしは隙間なしで並べ、隣り合う枠線は 1 本に重ねる */
  .tab + .tab {
    margin-left: -1px;
  }
  .tab:hover {
    background: var(--bg-hover);
  }
  .tab.on {
    z-index: 1;
    background: var(--bg1);
    color: var(--fg1);
    /* 選択中のタブは下の線を消して本文とつなげる */
    box-shadow: none;
  }
  .tab.on::after {
    content: '';
    position: absolute;
    left: 10px;
    right: 10px;
    top: 0;
    height: 2px;
    border-radius: 0 0 2px 2px;
    background: var(--brand);
  }
  /* ドラッグ中のタブはマウスについてくる。入れる位置は青い縦線で示す */
  .tab.lift {
    z-index: 2;
    opacity: 0.85;
    box-shadow: var(--shadow4, 0 2px 8px rgb(0 0 0 / 0.2));
  }
  .dragging .tab {
    cursor: grabbing;
  }
  .tab.ins-before::before,
  .tab.ins-after::before {
    content: '';
    position: absolute;
    top: 4px;
    bottom: 4px;
    width: 3px;
    border-radius: 2px;
    background: var(--brand);
    z-index: 3;
  }
  .tab.ins-before::before {
    left: -2px;
  }
  .tab.ins-after::before {
    right: -2px;
  }
  .ttl {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .cnt {
    font-size: 10px;
    font-weight: 700;
    padding: 0 5px;
    border-radius: 8px;
    background: #f2610c;
    color: #fff;
  }
  .dirty {
    color: var(--warning);
    font-size: 10px;
  }
  .close {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg3);
    opacity: 0;
  }
  .tab:hover .close,
  .tab.on .close {
    opacity: 1;
  }
  .close:hover {
    background: var(--bg-pressed);
    color: var(--fg1);
  }
</style>
