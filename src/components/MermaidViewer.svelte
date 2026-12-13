<script lang="ts">
  /**
   * Mermaid 図の拡大ビューア（虫眼鏡）。
   * 大きな図がプレビューの幅に縮められて読めないとき用。図を本来の大きさで開き、ホイールで拡大縮小・ドラッグで移動できる。
   * 差分の印（追加・削除・変わった文字）もそのまま表示する。
   */
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { svg, caption = '', onClose }: { svg: string; caption?: string; onClose: () => void } = $props();

  let stage: HTMLDivElement;
  let holder: HTMLDivElement;
  let scale = $state(1);
  let x = $state(0);
  let y = $state(0);
  let natW = 0;
  let natH = 0;
  let drag: { px: number; py: number; x: number; y: number; id: number } | null = null;
  let dragging = $state(false);

  const MIN = 0.1;
  const MAX = 8;
  const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v));

  /** 図の本来の大きさ（viewBox）で表示できるように、幅の制限を外す */
  function prepare() {
    holder.innerHTML = svg;
    const el = holder.querySelector('svg');
    if (!el) return;
    const vb = el.viewBox?.baseVal;
    natW = vb && vb.width ? vb.width : el.getBoundingClientRect().width || 800;
    natH = vb && vb.height ? vb.height : el.getBoundingClientRect().height || 600;
    el.removeAttribute('style');
    el.setAttribute('width', String(natW));
    el.setAttribute('height', String(natH));
  }

  function fit() {
    const r = stage.getBoundingClientRect();
    const s = clamp(Math.min((r.width - 32) / natW, (r.height - 32) / natH));
    scale = s;
    x = (r.width - natW * s) / 2;
    y = (r.height - natH * s) / 2;
  }

  /** 画面上の点 (cx, cy) を中心に拡大縮小する */
  function zoomAt(next: number, cx?: number, cy?: number) {
    const r = stage.getBoundingClientRect();
    const px = cx ?? r.width / 2;
    const py = cy ?? r.height / 2;
    const s = clamp(next);
    x = px - ((px - x) * s) / scale;
    y = py - ((py - y) * s) / scale;
    scale = s;
  }

  function actual() {
    zoomAt(1);
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || !e.shiftKey) zoomAt(scale * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    else x -= e.deltaY;
  }

  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    drag = { px: e.clientX, py: e.clientY, x, y, id: e.pointerId };
    dragging = true;
    stage.setPointerCapture(e.pointerId);
  }
  function onMove(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    x = drag.x + e.clientX - drag.px;
    y = drag.y + e.clientY - drag.py;
  }
  function onUp(e: PointerEvent) {
    if (drag?.id === e.pointerId) drag = null;
    dragging = false;
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === '+' || e.key === ';' || e.key === '=') zoomAt(scale * 1.25);
    else if (e.key === '-') zoomAt(scale / 1.25);
    else if (e.key === '0') fit();
    else if (e.key === '1') actual();
    else return;
    e.preventDefault();
  }

  onMount(() => {
    prepare();
    void tick().then(fit);
    const ro = new ResizeObserver(() => fit());
    ro.observe(stage);
    window.addEventListener('keydown', onKey, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('keydown', onKey, true);
    };
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mm-viewer" role="dialog" aria-label={tl('図の拡大表示')} tabindex="-1" onclick={(e) => e.target === e.currentTarget && onClose()}>
  <div class="mv-box">
    <div class="mv-bar">
      <Icon name="zoomIn" size={16} />
      <span class="mv-title">{caption || tl('図の拡大表示')}</span>
      <span class="mv-hint">{tl('ホイールで拡大・縮小／ドラッグで移動')}</span>
      <span class="sp"></span>
      <button class="btn subtle small" title={tl('縮小（-）')} onclick={() => zoomAt(scale / 1.25)}><Icon name="zoomOut" size={16} /></button>
      <span class="mv-pct">{Math.round(scale * 100)}%</span>
      <button class="btn subtle small" title={tl('拡大（+）')} onclick={() => zoomAt(scale * 1.25)}><Icon name="zoomIn" size={16} /></button>
      <button class="btn subtle small" title={tl('全体が収まる大きさ（0）')} onclick={fit}>{tl('全体を表示')}</button>
      <button class="btn subtle small" title={tl('本来の大きさ（1）')} onclick={actual}>100%</button>
      <button class="btn small" title={tl('閉じる（Esc）')} onclick={onClose}><Icon name="close" size={16} />{tl('閉じる')}</button>
    </div>
    <div
      class="mv-stage"
      class:dragging
      bind:this={stage}
      onwheel={onWheel}
      onpointerdown={onDown}
      onpointermove={onMove}
      onpointerup={onUp}
      onpointercancel={onUp}
    >
      <div class="mv-svg" bind:this={holder} style="transform: translate({x}px, {y}px) scale({scale})"></div>
    </div>
  </div>
</div>

<style>
  .mm-viewer {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    padding: 24px;
    background: rgba(0, 0, 0, 0.45);
  }
  .mv-box {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-radius: 8px;
    overflow: hidden;
    background: var(--bg1);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
  }
  .mv-bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    font-size: 12.5px;
    color: var(--fg2);
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
  }
  .mv-title {
    font-weight: 600;
    color: var(--fg1);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 40%;
  }
  .mv-hint {
    color: var(--fg3);
    white-space: nowrap;
  }
  .sp {
    flex: 1;
  }
  .mv-pct {
    min-width: 44px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .mv-stage {
    position: relative;
    flex: 1;
    overflow: hidden;
    cursor: grab;
    background: var(--bg1);
    touch-action: none;
  }
  .mv-stage.dragging {
    cursor: grabbing;
  }
  .mv-svg {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    line-height: normal;
  }
  .mv-svg :global(svg) {
    display: block;
    max-width: none !important;
  }
</style>
