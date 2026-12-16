<script lang="ts">
  /** プレビュータブ（リーディングモード）：プレビュー／ソース／分割 */
  import { app, type PreviewTab, type ViewController } from '../lib/state/app.svelte';
  import PreviewPane from './PreviewPane.svelte';
  import SourceEditor from './SourceEditor.svelte';
  import { tl } from '../lib/i18n.svelte';
  import { dragSplitX } from '../lib/splitDrag';

  let { tab }: { tab: PreviewTab } = $props();
  let registered: ViewController | null = null;

  function register(c: ViewController | null) {
    if (c) {
      registered = c;
      if (tab.pview === 'preview') app.controllers.set(tab.id, c);
    } else if (app.controllers.get(tab.id) === registered) {
      app.controllers.delete(tab.id);
      registered = null;
    }
  }

  // プレビューに戻ったらプレビュー側の操作（検索など）を有効にする
  $effect(() => {
    if (tab.pview === 'preview' && registered) app.controllers.set(tab.id, registered);
  });

  const single = $derived({ text: tab.doc.text, path: tab.doc.path });

  // ---------------------------------------------------------------- 分割：境目のドラッグで幅を変える
  let box: HTMLDivElement;
  let liveSplit = $state<number | null>(null);
  const split = $derived(liveSplit ?? app.settings.singleSplitRatio);

  function setSplit(r: number) {
    app.update('singleSplitRatio', r);
    liveSplit = null;
    // 折り返しや図の高さが変わるので、プレビューをソースと同じ箇所に合わせ直す
    if (tab.sync) tab.sync = { ...tab.sync };
  }

  function startSplit(e: PointerEvent) {
    dragSplitX(e, () => box.getBoundingClientRect(), (r) => (liveSplit = r), setSplit);
  }
</script>

<div class="ptv" class:split={tab.pview === 'split'} style="--src-w:{split * 100}%" bind:this={box}>
  {#if tab.pview !== 'preview'}
    <div class="srcpane">
      {#key tab.id}
        <SourceEditor {tab} register={true} />
      {/key}
    </div>
  {/if}
  {#if tab.pview !== 'source'}
    <div class="pvpane">
      <PreviewPane
        mode="single"
        {single}
        comments={tab.comments}
        selectedCommentId={app.selectedCommentId}
        opts={app.previewOpts}
        onWide={(w) => app.update('previewWide', w)}
        onAddComment={(a) => app.openCommentDialog(tab.id, a)}
        onSelectComment={(id) => (app.selectedCommentId = id)}
        onOpenLocal={(p) => app.openPreview(p)}
        onMenu={(x, y, items) => app.openMenu(x, y, items)}
        {register}
        follow={tab.pview === 'split' ? (tab.sync ?? null) : null}
        onViewLine={(_side, line) => {
          // 分割表示ならソースを同じ箇所へ。位置も書き出して、ポップアップが追従できるようにする
          if (tab.pview === 'split') app.controllers.get(tab.id)?.scrollToLine?.('single', line);
          if (tab.sync?.left !== line) tab.sync = { left: line, right: line };
        }}
      />
    </div>
  {/if}
  {#if tab.pview === 'split'}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="emr-vsplit"
      class:active={liveSplit !== null}
      style="left:var(--src-w)"
      title={tl('ドラッグで左右の幅を変更（ダブルクリックで半分ずつに戻す）')}
      onpointerdown={startSplit}
      ondblclick={() => setSplit(0.5)}
    ></div>
  {/if}
</div>

<style>
  .ptv {
    position: relative;
    height: 100%;
    display: flex;
    min-height: 0;
  }
  .srcpane,
  .pvpane {
    flex: 1;
    min-width: 0;
    min-height: 0;
    position: relative;
  }
  .split .srcpane {
    flex: none;
    box-sizing: border-box;
    width: var(--src-w);
    border-right: 1px solid var(--stroke1);
  }
</style>
