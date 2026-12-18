<script lang="ts">
  /**
   * 比較タブ（WinMerge の比較画面＋Diff ペインに相当）。
   * 上：テキスト比較（差分ビュー）／下：プレビュー差分ペイン（並列 または 見え消し）。
   * 下のペインはテキスト比較のスクロール・差分移動に追従する。
   */
  import { api, basename, displayPath, isVirtualPath } from '../lib/api';
  import { app, type CompareTab, type DocState } from '../lib/state/app.svelte';
  import TextDiffView from './TextDiffView.svelte';
  import PreviewPane from './PreviewPane.svelte';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';
  import { loadSideNotes, notesOn, rangeOfPaths, sameRange, type SideNotes } from '../lib/commitNotes';
  import { untrack } from 'svelte';

  let { tab, onPopup }: { tab: CompareTab; onPopup?: () => void } = $props();
  let body = $state<HTMLDivElement | null>(null);

  /** 下のプレビュー差分。別ウィンドウで表示している間は隠す（閉じたら戻る） */
  const showPane = $derived(tab.view !== 'text' && !app.popupOpen);
  const inPopup = $derived(tab.view !== 'text' && app.popupOpen);
  const follow = $derived(app.settings.diffPaneFollow ? (tab.sync ?? null) : null);

  /** GitLab の 2 つの版を比べているとき：変わったブロックの上に出すコミットメッセージ（テキスト比較と同じものを使う） */
  let notes = $state<SideNotes | null>(null);
  $effect(() => {
    const got = rangeOfPaths(tab.left?.path, tab.right?.path);
    void app.settings.commitNotes;
    void app.settings.gitCompare;
    void app.settings.gitOldDepth;
    void app.settings.gitCodeLens;
    untrack(() => {
      notes = null;
      if (!got || !notesOn()) return;
      loadSideNotes(got.range, got.path, got.oldPath, got.added, (n) => {
        if (sameRange(rangeOfPaths(tab.left?.path, tab.right?.path), got)) notes = n;
      });
    });
  });

  /** 上下の境界をドラッグして高さを変える */
  function startResize(e: PointerEvent) {
    if (!body) return;
    e.preventDefault();
    const r = body.getBoundingClientRect();
    let ratio = app.settings.diffPaneRatio;
    const move = (ev: PointerEvent) => {
      ratio = Math.min(0.85, Math.max(0.15, (r.bottom - ev.clientY) / r.height));
      body!.style.setProperty('--pane', String(ratio));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      app.update('diffPaneRatio', Math.round(ratio * 100) / 100);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** プレビュー差分ペインをスクロールしたら、テキスト比較も同じ箇所へ */
  function onPaneScroll(side: 'left' | 'right' | 'single', line: number) {
    if (!app.settings.diffPaneFollow) return;
    app.controllers.get(tab.id)?.scrollToLine?.(side, line);
  }

  const ready = $derived(!!(tab.left && tab.right));
  async function pick(side: 'left' | 'right') {
    const p = await api.pickPaths(false, false, side === 'left' ? tl('左側（旧）のファイルを選択') : tl('右側（新）のファイルを選択'));
    if (p[0]) await app.setCompareSide(tab, side, p[0]);
  }

  const eolLabel = (e: string) => (e === 'None' ? tl('改行なし') : e === 'Mixed' ? tl('改行混在') : e);
  const encLabel = (d: DocState) => `${d.encoding}${d.bom ? ' (BOM)' : ''}`;
</script>

<div class="ctv" style="--ts:{app.settings.textSplitRatio};--loc:{app.settings.showLocationPane ? 14 : 0}px">
  <div class="heads">
    {#each ['left', 'right'] as const as side}
      {@const d = tab[side]}
      <div class="head" class:empty={!d} data-drop-side={side}>
        <span class="lr" class:r={side === 'right'}>{side === 'left' ? tl('左') : tl('右')}</span>
        {#if d}
          <Icon name="fileMd" size={16} />
          <span class="name" title={displayPath(d.path)}>{d.name}{d.dirty ? ' *' : ''}</span>
          <span class="path" title={displayPath(d.path)}>{displayPath(d.path)}</span>
          <span class="badge" title={tl('文字コード')}>{encLabel(d)}</span>
          <span class="badge" title={tl('改行コード')}>{eolLabel(d.eol)}</span>
          <button class="btn subtle icon small" title={tl('別のファイルを選ぶ')} onclick={() => pick(side)}><Icon name="folderOpen" size={14} /></button>
          {#if !isVirtualPath(d.path)}<button class="btn subtle icon small" title={tl('エクスプローラーで表示')} onclick={() => api.revealInExplorer(d.path)}><Icon name="external" size={14} /></button>{/if}
        {:else}
          <span class="muted">{tl('{p}のファイルが未指定です', { p: side === 'left' ? tl('左側（旧）') : tl('右側（新）') })}</span>
        {/if}
      </div>
    {/each}
  </div>

  <div class="body" class:split={ready && showPane} bind:this={body} style="--pane:{app.settings.diffPaneRatio}">
    {#if !ready}
      {@const missing = tab.left ? 'right' : 'left'}
      <div class="waiting" data-drop-side={missing}>
        <div class="drop card" data-drop-side={missing}>
          <Icon name="compare" size={40} />
          <h2>{tl('{p}のファイルを指定してください', { p: missing === 'right' ? tl('右側（新しい方）') : tl('左側（古い方）') })}</h2>
          <p class="muted">{tl('ここへファイルをドラッグ＆ドロップ、またはボタンで選択します。')}<br />{tl('エクスプローラーで別のファイルを右クリック →「比較」でも指定できます。')}</p>
          <div class="acts">
            <button class="btn primary" onclick={() => pick(missing)}><Icon name="folderOpen" size={16} />{tl('ファイルを選択')}</button>
            {#if app.selectedLeft && app.selectedLeft !== (tab.left ?? tab.right)?.path}
              <button class="btn" onclick={() => app.setCompareSide(tab, missing, app.selectedLeft!)}>
                <Icon name="left" size={16} />{tl('選択済みの「{basename}」を使う', { basename: basename(app.selectedLeft) })}
              </button>
            {/if}
          </div>
        </div>
      </div>
    {:else}
      <div class="top">
        {#key tab.id}
          <TextDiffView {tab} />
        {/key}
      </div>
      {#if showPane}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="hsplit" title={tl('ドラッグで高さを変更')} onpointerdown={startResize}></div>
        <section class="pane" aria-label={tl('プレビュー差分')} data-tour="diffpane">
          <div class="pane-head">
            <Icon name="book" size={16} />
            <strong class="ttl">{tl('プレビュー差分')}</strong>
            <div class="seg" role="radiogroup" aria-label={tl('プレビュー差分の表示')}>
              <button class:on={tab.view === 'side'} role="radio" aria-checked={tab.view === 'side'} title={tl('左右に並べて比較 (Ctrl+2)')} onclick={() => (tab.view = 'side')}><Icon name="columns" size={14} />{tl('並列')}</button>
              <button class:on={tab.view === 'inline'} role="radio" aria-checked={tab.view === 'inline'} title={tl('削除を取消線・追加を下線で 1 枚に表示 (Ctrl+3)')} onclick={() => (tab.view = 'inline')}><Icon name="strike" size={14} />{tl('見え消し')}</button>
              <button class:on={tab.view === 'new'} role="radio" aria-checked={tab.view === 'new'} title={tl('新しい文書だけを表示し、変わった字句に印を付ける (Ctrl+4)')} onclick={() => (tab.view = 'new')}><Icon name="fileMd" size={14} />{tl('新のみ')}</button>
            </div>
            <label class="chk" title={tl('変更のないブロックを畳み、差分のある箇所だけを表示します')}>
              <input type="checkbox" checked={app.settings.diffPaneDiffOnly} onchange={(e) => app.update('diffPaneDiffOnly', e.currentTarget.checked)} /><span>{tl('差分箇所のみ')}</span>
            </label>
            <label class="chk" title={tl('テキスト比較のスクロール・差分移動にプレビューを合わせます（逆方向も連動）')}>
              <input type="checkbox" checked={app.settings.diffPaneFollow} onchange={(e) => app.update('diffPaneFollow', e.currentTarget.checked)} /><span>{tl('スクロールを連動')}</span>
            </label>
            <span class="sp"></span>
            {#if onPopup}
              <button class="btn subtle small" title={tl('プレビュー差分を別ウィンドウで開く (Ctrl+Shift+P)')} onclick={onPopup}><Icon name="popup" size={14} /><span class="pop-l">{tl('別ウィンドウ')}</span></button>
            {/if}
            <button class="btn subtle icon small" title={tl('プレビュー差分を閉じる (Ctrl+1)')} onclick={() => (tab.view = 'text')}><Icon name="close" size={14} /></button>
          </div>
          <div class="pane-body">
      <PreviewPane
        mode={tab.view === 'inline' || tab.view === 'new' ? tab.view : 'side'}
        split={app.settings.previewSplitRatio}
        onSplit={(r) => app.update('previewSplitRatio', r)}
        onWide={(w) => app.update('previewWide', w)}
        left={tab.left}
        right={tab.right}
        comments={tab.comments}
        selectedCommentId={app.selectedCommentId}
        opts={app.previewOpts}
        onAddComment={(a) => app.openCommentDialog(tab.id, a)}
        onSelectComment={(id) => (app.selectedCommentId = id)}
        onOpenLocal={(p) => app.openPreview(p)}
        onMenu={(x, y, items) => app.openMenu(x, y, items)}
        diffOnly={app.settings.diffPaneDiffOnly}
        notes={app.settings.gitCodeLens ? notes : null}
        {follow}
        onViewLine={onPaneScroll}
      />
          </div>
        </section>
      {:else if inPopup}
        <div class="pane-away">
          <Icon name="popup" size={14} />
          <span>{tl('プレビュー差分は別ウィンドウで表示中です')}</span>
          <button class="btn subtle small" title={tl('別ウィンドウを閉じて、この画面の下に表示します')} onclick={() => api.closePopupPreview().finally(() => (app.popupOpen = false))}>{tl('ここに戻す')}</button>
        </div>
      {/if}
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
    /* テキスト比較の左右の幅に合わせる（左端の位置ペインの分を足す） */
    grid-template-columns: minmax(0, calc(var(--loc, 0px) + (100% - var(--loc, 0px)) * var(--ts, 0.5))) minmax(0, 1fr);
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
    min-width: 20px;
    padding: 0 4px;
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
  /* 名前が長いとき（英語の見本など）は名前も「…」で縮め、右端のボタンを押し出さない */
  .name {
    min-width: 4em;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .head > :global(svg),
  .head .badge,
  .head .btn {
    flex: none;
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
    display: flex;
    flex-direction: column;
  }
  .top {
    flex: 1;
    min-height: 0;
    position: relative;
  }
  .split .top {
    flex: 1 1 calc((1 - var(--pane)) * 100%);
  }
  .hsplit {
    flex: none;
    height: 6px;
    cursor: row-resize;
    background: var(--bg3);
    border-top: 1px solid var(--stroke2);
    border-bottom: 1px solid var(--stroke2);
  }
  .hsplit:hover {
    background: var(--brand-bg, var(--bg-hover));
  }
  .pane {
    flex: 0 0 calc(var(--pane) * 100%);
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .pane-head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 32px;
    padding: 0 8px 0 10px;
    background: var(--bg2);
    border-bottom: 1px solid var(--stroke2);
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
  }
  /* 狭いとき（英語など）は 1 行のまま、見出し→「別ウィンドウ」の文字の順に隠し、チェックの文字は「…」で縮める */
  .pane {
    container-type: inline-size;
  }
  .pane-head > * {
    flex: none;
  }
  /* 全部出すのに要る幅は日本語 620px・英語 703px（見出しを隠すと 90px 狭くて済む） */
  @container (max-width: 710px) {
    :global(:root:not(:lang(ja))) .pane-head .ttl {
      display: none;
    }
  }
  @container (max-width: 620px) {
    :global(:root:not(:lang(ja))) .pane-head .pop-l,
    :global(:root:lang(ja)) .pane-head .ttl {
      display: none;
    }
  }
  @container (max-width: 535px) {
    :global(:root:lang(ja)) .pane-head .pop-l {
      display: none;
    }
  }
  .pane-away {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 30px;
    padding: 0 8px 0 10px;
    font-size: 12.5px;
    color: var(--fg2);
    background: var(--bg2);
    border-top: 1px solid var(--stroke2);
  }
  .pane-head .sp {
    flex: 1;
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-m);
    overflow: hidden;
  }
  .seg button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 10px;
    border: 0;
    background: var(--bg1);
    color: var(--fg1);
    font-size: 12px;
  }
  .seg button + button {
    border-left: 1px solid var(--stroke1);
  }
  .seg button.on {
    background: var(--brand);
    color: #fff;
  }
  .pane-head > .chk {
    flex: 0 1 auto;
    min-width: 0;
  }
  .chk {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    user-select: none;
  }
  .chk span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pane-body {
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
