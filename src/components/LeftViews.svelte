<script lang="ts">
  /** 左の欄の見出し：［フォルダ］［検索］の切り替え（フォルダツリーと検索で共通） */
  import { app } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';
</script>

<div class="views" role="tablist" aria-label={tl('左の欄の表示')}>
  <button class="vt" class:on={app.leftView === 'tree'} role="tab" aria-selected={app.leftView === 'tree'} title={tl('フォルダ')} onclick={() => (app.leftView = 'tree')}>
    <Icon name="folder" size={16} /><span class="lbl">{tl('フォルダ')}</span>
  </button>
  <button class="vt" class:on={app.leftView === 'search'} role="tab" aria-selected={app.leftView === 'search'} title={tl('フォルダの中のファイルを文字で探す (Ctrl+Shift+F)')} data-tour="search-tab" onclick={() => app.openSearch()}>
    <Icon name="search" size={16} /><span class="lbl">{tl('検索')}</span>
  </button>
</div>

<style>
  .views {
    display: inline-flex;
    gap: 2px;
    min-width: 0;
  }
  .vt {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font: inherit;
    font-size: 13px;
    color: var(--fg2);
    white-space: nowrap;
    cursor: pointer;
    position: relative;
  }
  .vt:hover {
    background: var(--bg-hover, var(--bg1));
  }
  .vt.on {
    color: var(--fg1);
    font-weight: 600;
  }
  /* 欄が狭いときは文字を隠してアイコンだけにし、右のボタンと重ならないようにする（幅は見出し行で測る） */
  @container lhead-tree (max-width: 232px) {
    .lbl {
      display: none;
    }
    .vt {
      padding: 0 6px;
    }
  }
  @container lhead-search (max-width: 176px) {
    .lbl {
      display: none;
    }
    .vt {
      padding: 0 6px;
    }
  }
  .vt.on::after {
    content: '';
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: -9px;
    height: 2px;
    border-radius: 1px;
    background: var(--brand);
  }
</style>
