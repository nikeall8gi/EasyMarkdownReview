<script lang="ts">
  /**
   * スタート画面。ウィンドウの大きさに合わせて、スクロールしなくても全体が見えるように並べる。
   * - 横に広いとき：左に「はじめる」カード、右に最近使った項目
   * - 狭いとき：縦に並べ、最近使った項目は残りの高さに入る件数だけを表示（入りきらない分は「ほか N 件」）
   */
  import { onMount } from 'svelte';
  import { api, displayPath, shortName } from '../lib/api';
  import { app } from '../lib/state/app.svelte';
  import type { RecentItem } from '../lib/settings';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { onOpenFiles, onCompareFiles }: { onOpenFiles: () => void; onCompareFiles: () => void } = $props();

  function openRecent(r: RecentItem) {
    if (r.kind === 'compare') app.openCompare(r.paths[0], r.paths[1]);
    else if (r.kind === 'folder') app.openFolderCompare(r.paths[0], r.paths[1]);
    else app.openPreview(r.paths[0]);
  }
  const ago = (at: number) => {
    const m = Math.round((Date.now() - at) / 60000);
    if (m < 60) return tl('{max} 分前', { max: Math.max(1, m) });
    const h = Math.round(m / 60);
    if (h < 24) return tl('{h} 時間前', { h });
    return tl('{round} 日前', { round: Math.round(h / 24) });
  };

  async function compareFolders() {
    const a = await api.pickPaths(true, false, tl('左側（旧）のフォルダを選択'));
    if (!a[0]) return;
    const b = await api.pickPaths(true, false, tl('右側（新）のフォルダを選択'));
    if (b[0]) app.openFolderCompare(a[0], b[0]);
  }

  // ---- 最近使った項目：入る件数だけ表示
  const ROW = 44;
  let box = $state<HTMLDivElement | null>(null);
  let fit = $state(8);
  let showAll = $state(false);
  const recent = $derived(app.settings.recent);
  const shown = $derived(showAll ? recent : recent.slice(0, Math.max(1, recent.length > fit ? fit - 1 : fit)));
  const hidden = $derived(recent.length - shown.length);

  onMount(() => {
    if (!box) return;
    const ro = new ResizeObserver(() => {
      if (box) fit = Math.max(2, Math.floor(box.clientHeight / ROW));
    });
    ro.observe(box);
    return () => ro.disconnect();
  });
</script>

<div class="start">
  <div class="grid">
    <section class="begin">
      <div class="hero">
        <img src="/app-icon.svg" alt="" width="56" height="56" />
        <div>
          <h1>EasyMarkdownReview</h1>
          <p class="muted">{tl('Markdown を見た目のまま比較して、レビューコメントを付ける')}</p>
        </div>
      </div>

      <div class="cards">
        <button class="act" onclick={onOpenFiles}>
          <Icon name="book" size={26} />
          <strong>{tl('読む')}</strong>
          <span class="muted">{tl('1 つの Markdown をプレビュー')}</span>
        </button>
        <button class="act" onclick={onCompareFiles}>
          <Icon name="compare" size={26} />
          <strong>{tl('2 つのファイルを比較')}</strong>
          <span class="muted">{tl('違いを赤字・取消線で表示')}</span>
        </button>
        <button class="act" onclick={compareFolders}>
          <Icon name="folderCompare" size={26} />
          <strong>{tl('2 つのフォルダを比較')}</strong>
          <span class="muted">{tl('変わったファイルを一覧に')}</span>
        </button>
        <button class="act" onclick={() => app.openGitLab()}>
          <Icon name="branch" size={26} />
          <strong>{tl('GitLab の資料を比較')}</strong>
          <span class="muted">{tl('コミットどうし・マージリクエスト')}</span>
        </button>
      </div>

      <div class="drop">
        <Icon name="fileMd" size={20} />
        <span>{tl('ここへドラッグ＆ドロップ：1 つならプレビュー、2 つなら比較')}</span>
      </div>

      <button class="first" onclick={() => (app.overlay = 'help')}>
        <Icon name="help" size={18} />{tl('はじめての方へ：使い方と画面ツアー')}<Icon name="chevronRight" size={14} />
      </button>
    </section>

    <section class="recentcol">
      <h2>{tl('最近使った項目')}</h2>
      <div class="box" bind:this={box} class:all={showAll}>
        {#if recent.length}
          <ul class="recent">
            {#each shown as r (r.at + r.paths.join('|'))}
              <li>
                <button onclick={() => openRecent(r)} title={r.paths.join('\n')}>
                  <Icon name={r.kind === 'compare' ? 'compare' : r.kind === 'folder' ? 'folderCompare' : 'book'} size={16} />
                  <span class="txt">
                    <span class="nm">{r.paths.map(shortName).join(' ⇔ ')}</span>
                    <span class="pth muted">{displayPath(r.paths[0])}</span>
                  </span>
                  <span class="ago muted">{ago(r.at)}</span>
                </button>
              </li>
            {/each}
            {#if hidden > 0}
              <li><button class="more" onclick={() => (showAll = true)}>{tl('ほか {hidden} 件を表示', { hidden })}</button></li>
            {:else if showAll && recent.length > fit}
              <li><button class="more" onclick={() => (showAll = false)}>{tl('たたむ')}</button></li>
            {/if}
          </ul>
        {:else}
          <div class="empty muted">{tl('開いたファイルがここに並びます')}</div>
        {/if}
      </div>
    </section>
  </div>

  <p class="keys muted">
    <kbd>Alt</kbd>+<kbd>↓</kbd> {tl('次の差分')}　<kbd>Ctrl</kbd>+<kbd>M</kbd> {tl('コメント')}　<kbd>Ctrl</kbd>+<kbd>F</kbd> {tl('検索')}　<kbd>Ctrl</kbd>{tl('+ホイール 文字サイズ')}　<kbd>F1</kbd> {tl('使い方')}
  </p>
</div>

<style>
  .start {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--canvas);
    container-type: inline-size;
  }
  .grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 20px 32px;
    width: 100%;
    max-width: 1320px;
    margin: 0 auto;
    padding: 28px 32px 8px;
    /* どうしても入りきらない小さなウィンドウだけスクロール */
    overflow-y: auto;
  }
  /* 横に広いときは 2 列（左：はじめる／右：最近使った項目） */
  @container (min-width: 960px) {
    .grid {
      grid-template-columns: minmax(440px, 1fr) minmax(400px, 1.1fr);
      grid-template-rows: minmax(0, 1fr);
      padding-top: 40px;
    }
  }
  .begin {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .hero {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 6px;
  }
  h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
  }
  .hero p {
    margin: 2px 0 0;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .act {
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-rows: auto auto;
    column-gap: 12px;
    align-items: center;
    padding: 14px 16px;
    text-align: left;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-l);
    background: var(--bg1);
    color: var(--brand-fg);
    transition: box-shadow 0.15s var(--ease), border-color 0.15s var(--ease);
  }
  .act :global(svg) {
    grid-row: span 2;
  }
  .act strong {
    color: var(--fg1);
    font-size: 14.5px;
    font-weight: 600;
  }
  .act span {
    font-size: 12.5px;
  }
  .act:hover {
    border-color: var(--brand-stroke);
    box-shadow: var(--shadow8);
  }
  .drop {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 14px;
    border: 2px dashed var(--stroke1);
    border-radius: var(--radius-l);
    color: var(--fg2);
    font-size: 13px;
  }
  .first {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 8px;
    padding: 6px 4px;
    border: 0;
    background: none;
    color: #c2500a;
    font-size: 13.5px;
  }
  .first:hover {
    text-decoration: underline;
  }
  .recentcol {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }
  h2 {
    font-size: 14px;
    font-weight: 600;
    margin: 0 0 8px;
  }
  .box {
    flex: 1;
    min-height: 88px;
    overflow: hidden;
  }
  .box.all {
    overflow-y: auto;
  }
  .recent {
    list-style: none;
    padding: 0;
    margin: 0;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-l);
    overflow: hidden;
  }
  .recent li + li {
    border-top: 1px solid var(--stroke3);
  }
  .recent button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 43px;
    padding: 0 14px;
    border: 0;
    background: transparent;
    text-align: left;
    color: var(--fg1);
  }
  .recent button:hover {
    background: var(--bg-hover);
  }
  .recent button :global(svg) {
    flex: none;
    color: var(--fg2);
  }
  .txt {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .nm,
  .pth {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nm {
    font-size: 13.5px;
  }
  .pth {
    font-size: 11.5px;
  }
  .ago {
    flex: none;
    font-size: 12px;
  }
  .recent .more {
    justify-content: center;
    height: 36px;
    color: var(--brand-fg);
    font-size: 13px;
  }
  .empty {
    padding: 18px;
    border: 1px dashed var(--stroke1);
    border-radius: var(--radius-l);
    text-align: center;
  }
  .keys {
    flex: none;
    margin: 0;
    padding: 8px 32px 14px;
    text-align: center;
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* 狭いとき・低いときは、カードを 1 行にして説明を省く */
  @container (max-width: 760px) {
    .grid {
      padding: 18px 18px 6px;
    }
    .cards {
      grid-template-columns: 1fr;
      gap: 6px;
    }
    .act span,
    .hero p {
      display: none;
    }
    .act {
      padding: 7px 14px;
    }
    .hero img {
      width: 40px;
      height: 40px;
    }
    h1 {
      font-size: 20px;
    }
    .keys {
      display: none;
    }
  }
  @media (max-height: 720px) {
    .grid {
      padding-top: 16px;
      gap: 12px 32px;
    }
    .begin {
      gap: 8px;
    }
    .act span,
    .hero p {
      display: none;
    }
    .act {
      padding: 10px 14px;
    }
    .hero img {
      width: 40px;
      height: 40px;
    }
    /* 低いときは案内を省く（ドロップは画面のどこでもできる） */
    .drop {
      display: none;
    }
  }
</style>
