<script lang="ts">
  import { api, displayPath, shortName } from '../lib/api';
  import { app } from '../lib/state/app.svelte';
  import type { RecentItem } from '../lib/settings';
  import Icon from './Icon.svelte';

  let { onOpenFiles, onCompareFiles }: { onOpenFiles: () => void; onCompareFiles: () => void } = $props();

  function openRecent(r: RecentItem) {
    if (r.kind === 'compare') app.openCompare(r.paths[0], r.paths[1]);
    else if (r.kind === 'folder') app.openFolderCompare(r.paths[0], r.paths[1]);
    else app.openPreview(r.paths[0]);
  }
  const ago = (at: number) => {
    const m = Math.round((Date.now() - at) / 60000);
    if (m < 60) return `${Math.max(1, m)} 分前`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} 時間前`;
    return `${Math.round(h / 24)} 日前`;
  };
</script>

<div class="start">
  <div class="inner">
    <div class="hero">
      <img src="/app-icon.svg" alt="" width="64" height="64" />
      <div>
        <h1>EasyMarkdownReview</h1>
        <p class="muted">Markdown 資料を「見た目のまま」比較して、右クリックでレビューコメントを付けるアプリです。</p>
      </div>
    </div>

    <div class="cards">
      <button class="card act" onclick={onOpenFiles}>
        <Icon name="book" size={28} />
        <strong>読む（プレビュー）</strong>
        <span class="muted">1 つの Markdown を整形表示で読み、コメントします</span>
      </button>
      <button class="card act" onclick={onCompareFiles}>
        <Icon name="compare" size={28} />
        <strong>2 つのファイルを比較</strong>
        <span class="muted">旧版と新版の違いを、赤字・取消線・点滅で表示します</span>
      </button>
      <button
        class="card act"
        onclick={async () => {
          const a = await api.pickPaths(true, false, '左側（旧）のフォルダーを選択');
          if (!a[0]) return;
          const b = await api.pickPaths(true, false, '右側（新）のフォルダーを選択');
          if (b[0]) app.openFolderCompare(a[0], b[0]);
        }}
      >
        <Icon name="folderCompare" size={28} />
        <strong>2 つのフォルダーを比較</strong>
        <span class="muted">どのファイルが変わったかを一覧で確認します</span>
      </button>
      <button class="card act" onclick={() => app.openGitLab()}>
        <Icon name="branch" size={28} />
        <strong>GitLab の資料を比較</strong>
        <span class="muted">リポジトリ上のファイルの版どうし、マージリクエストの変更を比較します</span>
      </button>
      <button class="card act help" onclick={() => (app.overlay = 'help')}>
        <Icon name="help" size={28} />
        <strong>はじめての方へ</strong>
        <span class="muted">3 分でわかる使い方と画面ツアー</span>
      </button>
    </div>

    <div class="drop">
      <Icon name="fileMd" size={20} />
      ファイルをこのウィンドウへ<strong>ドラッグ＆ドロップ</strong>：1 つならプレビュー、2 つなら比較、フォルダー 2 つならフォルダー比較
    </div>

    {#if app.settings.recent.length}
      <h2>最近使った項目</h2>
      <ul class="recent">
        {#each app.settings.recent as r}
          <li>
            <button onclick={() => openRecent(r)} title={r.paths.join('\n')}>
              <Icon name={r.kind === 'compare' ? 'compare' : r.kind === 'folder' ? 'folderCompare' : 'book'} size={16} />
              <span class="nm">{r.paths.map(shortName).join('  ⇔  ')}</span>
              <span class="pth muted">{displayPath(r.paths[0])}</span>
              <span class="ago muted">{ago(r.at)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <p class="keys muted">
      <kbd>Alt</kbd>+<kbd>↓</kbd>/<kbd>↑</kbd> 次/前の差分　<kbd>Ctrl</kbd>+<kbd>M</kbd> コメント　<kbd>Ctrl</kbd>+<kbd>F</kbd> 検索　<kbd>Ctrl</kbd>+ホイール 文字サイズ　<kbd>F1</kbd> 使い方
    </p>
  </div>
</div>

<style>
  .start {
    height: 100%;
    overflow: auto;
    background: var(--canvas);
  }
  .inner {
    max-width: 920px;
    margin: 0 auto;
    padding: 48px 32px;
  }
  .hero {
    display: flex;
    align-items: center;
    gap: 18px;
    margin-bottom: 28px;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
  }
  .hero p {
    margin: 4px 0 0;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 12px;
  }
  .act {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 18px;
    text-align: left;
    border: 1px solid var(--stroke2);
    color: var(--brand-fg);
    cursor: pointer;
    transition: box-shadow 0.15s var(--ease), border-color 0.15s var(--ease);
  }
  .act strong {
    color: var(--fg1);
    font-size: 15px;
  }
  .act span {
    font-size: 12.5px;
    line-height: 1.6;
  }
  .act:hover {
    border-color: var(--brand-stroke);
    box-shadow: var(--shadow8);
  }
  .act.help {
    color: #f2610c;
  }
  .drop {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 16px 0 28px;
    padding: 14px 16px;
    border: 2px dashed var(--stroke1);
    border-radius: var(--radius-xl);
    color: var(--fg2);
  }
  h2 {
    font-size: 15px;
    margin: 0 0 8px;
  }
  .recent {
    list-style: none;
    padding: 0;
    margin: 0;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-xl);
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
    padding: 9px 14px;
    border: 0;
    background: transparent;
    text-align: left;
    color: var(--fg1);
  }
  .recent button:hover {
    background: var(--bg-hover);
  }
  .nm {
    font-weight: 600;
    white-space: nowrap;
  }
  .pth {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ago {
    font-size: 12px;
    white-space: nowrap;
  }
  .keys {
    margin-top: 28px;
    font-size: 12.5px;
    line-height: 2;
  }
</style>
