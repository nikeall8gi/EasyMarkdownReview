<script lang="ts">
  /** プレビュータブ（リーディングモード）：プレビュー／ソース／分割 */
  import { app, type PreviewTab, type ViewController } from '../lib/state/app.svelte';
  import PreviewPane from './PreviewPane.svelte';
  import SourceEditor from './SourceEditor.svelte';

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
</script>

<div class="ptv" class:split={tab.pview === 'split'}>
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
</div>

<style>
  .ptv {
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
    border-right: 1px solid var(--stroke1);
  }
</style>
