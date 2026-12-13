<script lang="ts">
  /** 確認のダイアログ（Fluent 2 の Dialog）。Enter で実行、Esc で取りやめ */
  import type { Ask } from '../lib/state/app.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { ask, onanswer }: { ask: Ask; onanswer: (ok: boolean) => void } = $props();
  const show = (el: HTMLDialogElement) => el.showModal();
</script>

<dialog
  class="ask"
  aria-labelledby="ask-title"
  use:show
  oncancel={(e) => {
    e.preventDefault();
    onanswer(false);
  }}
  onkeydown={(e) => e.stopPropagation()}
>
  <h2 id="ask-title">{ask.title}</h2>
  {#if ask.body}<p>{ask.body}</p>{/if}
  <div class="acts">
    <!-- svelte-ignore a11y_autofocus -->
    <button class="btn primary" autofocus onclick={() => onanswer(true)}>{ask.ok}</button>
    <button class="btn" onclick={() => onanswer(false)}>{tl('キャンセル')}</button>
  </div>
</dialog>

<style>
  .ask {
    margin: auto;
    width: 440px;
    max-width: calc(100vw - 32px);
    padding: 24px;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-xl);
    background: var(--bg1);
    color: var(--fg1);
    box-shadow: var(--shadow64);
  }
  .ask::backdrop {
    background: rgba(0, 0, 0, 0.4);
  }
  h2 {
    margin: 0 0 8px;
    font-size: 18px;
    line-height: 26px;
    font-weight: 600;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 22px;
    color: var(--fg2);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
  }
  .acts .btn {
    min-width: 96px;
  }
</style>
