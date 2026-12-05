<script lang="ts">
  /** 比較タブ：ファイル見出し＋テキスト比較／並列プレビュー／見え消しプレビュー */
  import { api, basename } from '../lib/api';
  import { app, type CompareTab, type DocState, type ViewController } from '../lib/state/app.svelte';
  import TextDiffView from './TextDiffView.svelte';
  import PreviewPane from './PreviewPane.svelte';
  import Icon from './Icon.svelte';

  let { tab }: { tab: CompareTab } = $props();

  const ready = $derived(!!(tab.left && tab.right));
  let registered: ViewController | null = null;

  function register(c: ViewController | null) {
    if (c) {
      registered = c;
      app.controllers.set(tab.id, c);
    } else if (app.controllers.get(tab.id) === registered) {
      app.controllers.delete(tab.id);
      registered = null;
    }
  }

  async function pick(side: 'left' | 'right') {
    const p = await api.pickPaths(false, false, side === 'left' ? '左側（旧）のファイルを選択' : '右側（新）のファイルを選択');
    if (p[0]) await app.setCompareSide(tab, side, p[0]);
  }

  const eolLabel = (e: string) => (e === 'None' ? '改行なし' : e === 'Mixed' ? '改行混在' : e);
  const encLabel = (d: DocState) => `${d.encoding}${d.bom ? ' (BOM)' : ''}`;
</script>

<div class="ctv">
  <div class="heads">
    {#each ['left', 'right'] as const as side}
      {@const d = tab[side]}
      <div class="head" class:empty={!d} data-drop-side={side}>
        <span class="lr" class:r={side === 'right'}>{side === 'left' ? '左' : '右'}</span>
        {#if d}
          <Icon name="fileMd" size={16} />
          <span class="name" title={d.path}>{d.name}{d.dirty ? ' *' : ''}</span>
          <span class="path" title={d.path}>{d.path}</span>
          <span class="badge" title="文字コード">{encLabel(d)}</span>
          <span class="badge" title="改行コード">{eolLabel(d.eol)}</span>
          <button class="btn subtle icon small" title="別のファイルを選ぶ" onclick={() => pick(side)}><Icon name="folderOpen" size={14} /></button>
          <button class="btn subtle icon small" title="エクスプローラーで表示" onclick={() => api.revealInExplorer(d.path)}><Icon name="external" size={14} /></button>
        {:else}
          <span class="muted">{side === 'left' ? '左側（旧）' : '右側（新）'}のファイルが未指定です</span>
        {/if}
      </div>
    {/each}
  </div>

  <div class="body">
    {#if !ready}
      {@const missing = tab.left ? 'right' : 'left'}
      <div class="waiting" data-drop-side={missing}>
        <div class="drop card" data-drop-side={missing}>
          <Icon name="compare" size={40} />
          <h2>{missing === 'right' ? '右側（新しい版）' : '左側（古い版）'}のファイルを指定してください</h2>
          <p class="muted">ここへファイルをドラッグ＆ドロップ、またはボタンで選択します。<br />エクスプローラーで別のファイルを右クリック →「比較」でも指定できます。</p>
          <div class="acts">
            <button class="btn primary" onclick={() => pick(missing)}><Icon name="folderOpen" size={16} />ファイルを選択</button>
            {#if app.selectedLeft && app.selectedLeft !== (tab.left ?? tab.right)?.path}
              <button class="btn" onclick={() => app.setCompareSide(tab, missing, app.selectedLeft!)}>
                <Icon name="left" size={16} />選択済みの「{basename(app.selectedLeft)}」を使う
              </button>
            {/if}
          </div>
        </div>
      </div>
    {:else if tab.view === 'text'}
      {#key tab.id}
        <TextDiffView {tab} />
      {/key}
    {:else}
      <PreviewPane
        mode={tab.view}
        left={tab.left}
        right={tab.right}
        comments={tab.comments}
        selectedCommentId={app.selectedCommentId}
        opts={app.previewOpts}
        onAddComment={(a) => app.openCommentDialog(tab.id, a)}
        onSelectComment={(id) => (app.selectedCommentId = id)}
        onOpenLocal={(p) => app.openPreview(p)}
        onCounts={(total, index) => {
          tab.diffCount = total;
          tab.diffIndex = index;
        }}
        onMenu={(x, y, items) => app.openMenu(x, y, items)}
        {register}
      />
    {/if}
  </div>
</div>

<style>
  .ctv {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .heads {
    display: grid;
    grid-template-columns: 1fr 1fr;
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 34px;
    padding: 0 8px;
  }
  .head + .head {
    border-left: 1px solid var(--stroke2);
  }
  .head.empty {
    background: var(--bg3);
  }
  .lr {
    flex: none;
    width: 20px;
    height: 20px;
    display: grid;
    place-items: center;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 700;
    color: #fff;
    background: #8a8886;
  }
  .lr.r {
    background: var(--brand);
  }
  .name {
    font-weight: 600;
    white-space: nowrap;
  }
  .path {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    color: var(--fg3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    direction: rtl;
    text-align: left;
  }
  .body {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .waiting {
    height: 100%;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--canvas);
  }
  .drop {
    max-width: 560px;
    padding: 36px 40px;
    text-align: center;
    border: 2px dashed var(--stroke1);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    color: var(--fg2);
  }
  .drop h2 {
    margin: 0;
    font-size: 18px;
    color: var(--fg1);
  }
  .drop p {
    margin: 0;
    line-height: 1.7;
  }
  .acts {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    margin-top: 6px;
  }
</style>
