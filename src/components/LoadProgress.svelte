<script lang="ts">
  /**
   * 大量のデータを取得しているときの表示（Fluent 2 の ProgressBar）。
   * 何をしているか・件数・割合・残り時間と、［中止］ボタンを出す。全体の数が分からないときは流れる帯（不確定）にする。
   * compact：ステータスバーに 1 行で出す形（画面の中の一覧をずらさない）。
   */
  import { EtaEstimator, formatCount, formatRemaining, ratioOf, type LoadProgress } from '../lib/progress';
  import { tl, trMessage } from '../lib/i18n.svelte';

  let { progress, label, oncancel, compact = false }: { progress: LoadProgress | null; label: string; oncancel?: () => void; compact?: boolean } = $props();

  const eta = new EtaEstimator();
  let remaining = $state<number | null>(null);
  $effect(() => {
    if (progress) remaining = eta.update(progress);
  });
  const ratio = $derived(progress ? ratioOf(progress) : null);
</script>

<div class="lp" class:compact role="status" aria-live="polite">
  <div class="row">
    <span class="stage" title={progress ? trMessage(progress.stage) : label}>{progress ? trMessage(progress.stage) : label}</span>
    {#if progress}<span class="count">{formatCount(progress)}</span>{/if}
    {#if remaining !== null}<span class="eta">{tl('・{formatRemaining}', { formatRemaining: formatRemaining(remaining) })}</span>{/if}
    {#if !compact}<span class="sp"></span>{/if}
    {#if oncancel && !compact}<button class="btn subtle small" onclick={oncancel}>{tl('中止')}</button>{/if}
  </div>
  <div
    class="track"
    role="progressbar"
    aria-label={progress ? trMessage(progress.stage) : label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={ratio === null ? undefined : Math.floor(ratio * 100)}
  >
    {#if ratio === null}
      <div class="bar indeterminate"></div>
    {:else}
      <div class="bar" style="width:{(ratio * 100).toFixed(1)}%"></div>
    {/if}
  </div>
  {#if oncancel && compact}<button class="cancel" title={tl('取得を中止します')} onclick={oncancel}>{tl('中止')}</button>{/if}
</div>

<style>
  .lp {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px;
    border-radius: var(--radius-m);
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    font-size: 12px;
    color: var(--fg2);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
  }
  .stage {
    color: var(--fg1);
    font-weight: 600;
  }
  .count {
    font-variant-numeric: tabular-nums;
  }
  .sp {
    flex: 1;
  }
  /* ステータスバー用：文字・帯・［中止］を 1 行に */
  .lp.compact {
    flex-direction: row;
    align-items: center;
    gap: 8px;
    padding: 0 8px;
    min-width: 0;
    border: 0;
    background: transparent;
  }
  .compact .row {
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }
  .compact .stage {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .compact .track {
    width: 120px;
    flex: none;
  }
  .cancel {
    height: 20px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--brand-fg);
    font: inherit;
  }
  .cancel:hover {
    background: var(--bg-hover);
  }
  /* Fluent 2 ProgressBar（太さ large = 4px・角丸） */
  .track {
    position: relative;
    height: 4px;
    border-radius: 9999px;
    background: var(--stroke2);
    overflow: hidden;
  }
  .bar {
    height: 100%;
    border-radius: inherit;
    background: var(--brand);
    transition: width 0.2s ease;
  }
  .bar.indeterminate {
    position: absolute;
    width: 33%;
    background: linear-gradient(90deg, transparent, var(--brand) 50%, transparent);
    animation: lp-move 3s linear infinite;
  }
  @keyframes lp-move {
    from {
      left: -33%;
    }
    to {
      left: 100%;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .bar.indeterminate {
      animation-duration: 6s;
    }
  }
</style>
