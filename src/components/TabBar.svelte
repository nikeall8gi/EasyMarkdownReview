<script lang="ts">
  import { app, tabDirty, type Tab } from '../lib/state/app.svelte';
  import type { IconName } from '../lib/icons';
  import Icon from './Icon.svelte';

  const icon = (t: Tab): IconName => (t.kind === 'compare' ? 'compare' : t.kind === 'folder' ? 'folderCompare' : t.kind === 'select' ? 'folderOpen' : t.kind === 'gitlab' ? 'branch' : 'book');

  function menu(e: MouseEvent, t: Tab) {
    e.preventDefault();
    app.openMenu(e.clientX, e.clientY, [
      { label: '閉じる', icon: 'close', shortcut: 'Ctrl+W', action: () => app.closeTab(t.id) },
      { label: '他のタブをすべて閉じる', disabled: app.tabs.length < 2, action: () => closeOthers(t.id) },
      { label: 'すべて閉じる', action: () => closeOthers(null) },
    ]);
  }

  async function closeOthers(keep: string | null) {
    for (const x of [...app.tabs]) if (x.id !== keep) await app.closeTab(x.id);
  }
</script>

{#if app.tabs.length}
  <div class="tabbar" role="tablist" aria-label="開いているタブ">
    {#each app.tabs as t (t.id)}
      <div
        class="tab"
        class:on={t.id === app.activeId}
        role="tab"
        tabindex="0"
        aria-selected={t.id === app.activeId}
        title={t.title}
        onclick={() => app.activate(t.id)}
        onkeydown={(e) => e.key === 'Enter' && app.activate(t.id)}
        onauxclick={(e) => e.button === 1 && app.closeTab(t.id)}
        oncontextmenu={(e) => menu(e, t)}
      >
        <Icon name={icon(t)} size={16} />
        <span class="ttl">{t.title}</span>
        {#if 'comments' in t && t.comments.length}<span class="cnt" title="コメント数">{t.comments.length}</span>{/if}
        {#if tabDirty(t)}<span class="dirty" title="未保存の変更あり">●</span>{/if}
        <button class="close" title="閉じる (Ctrl+W)" onclick={(e) => (e.stopPropagation(), app.closeTab(t.id))}><Icon name="close" size={12} /></button>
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
