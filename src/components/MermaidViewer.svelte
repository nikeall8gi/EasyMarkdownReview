<script lang="ts">
  /**
   * Mermaid 図の拡大ビューア（虫眼鏡）。
   * 大きな図がプレビューの幅に縮められて読めないとき用。縦に長い図は幅に合わせて先頭から開く。
   * ホイール・スクロールバー・ドラッグで移動、Ctrl+ホイールで拡大縮小。シーケンス図の参加者名は上に残す。
   * 差分の印（追加・削除・変わった文字）もそのまま表示する。
   */
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';
  import { actorHeads, firstFit, fitAll, fitWidth, headVisible, type ActorHead } from '../lib/mermaid/view';

  let { svg, caption = '', onClose }: { svg: string; caption?: string; onClose: () => void } = $props();

  let dialog: HTMLDivElement;
  let stage: HTMLDivElement;
  let holder: HTMLDivElement;
  let headBar: HTMLDivElement;
  let scale = $state(1);
  /** 全体・幅に合わせている間は、ウィンドウの大きさを変えても合わせ続ける */
  let fitMode: 'all' | 'width' | 'free' = 'free';
  let el: SVGSVGElement | null = null;
  let nat = { w: 800, h: 600 };
  let vbY = 0;
  let drag: { px: number; py: number; x: number; y: number; id: number } | null = null;
  let dragging = $state(false);

  const PAD = 16;
  const MIN = 0.02;
  const MAX = 8;
  const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v));

  /** 図の本来の大きさ（viewBox）で表示できるように、幅の制限を外す */
  function prepare() {
    holder.innerHTML = svg;
    el = holder.querySelector('svg');
    if (!el) return;
    const vb = el.viewBox?.baseVal;
    const r = el.getBoundingClientRect();
    nat = { w: (vb && vb.width) || r.width || 800, h: (vb && vb.height) || r.height || 600 };
    vbY = vb?.y ?? 0;
    el.removeAttribute('style');
    prepareHead(el, vb?.x ?? 0);
  }

  // ---------------------------------------------------------------- 参加者名を上に残す（シーケンス図）
  let heads: (ActorHead & { copy: SVGGElement })[] = [];
  let headSvg: SVGSVGElement | null = null;
  let headH = 0;

  function prepareHead(src: SVGSVGElement, vbX: number) {
    const found = actorHeads(src);
    if (!found.length) return;
    headH = Math.max(...found.map((h) => h.height)) + 8;
    // 図の色や文字の指定は「#図の id …」の形なので、同じ id を付けてそのまま効かせる
    headSvg = src.cloneNode(false) as SVGSVGElement;
    headSvg.setAttribute('viewBox', `${vbX} 0 ${nat.w} ${headH}`);
    heads = found.map((h) => {
      const copy = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      copy.setAttribute('transform', `translate(0, ${headH - 4 - h.height - h.top})`);
      copy.append(h.el.cloneNode(true));
      headSvg!.append(copy);
      return { ...h, copy };
    });
    headBar.append(headSvg);
  }

  function updateHead() {
    if (!el || !headSvg) return;
    const r = el.getBoundingClientRect();
    const y = vbY + (stage.getBoundingClientRect().top - r.top) / scale;
    let any = false;
    for (const h of heads) {
      const on = headVisible(h, y);
      h.copy.style.display = on ? '' : 'none';
      any ||= on;
    }
    headBar.style.display = any ? '' : 'none';
    if (!any) return;
    headSvg.style.width = `${nat.w * scale}px`;
    headSvg.style.height = `${headH * scale}px`;
    headSvg.style.marginLeft = `${r.left - holder.getBoundingClientRect().left}px`;
  }

  // ---------------------------------------------------------------- 拡大縮小・移動
  /** 画面上の点を動かさずに倍率を変える（省略時は中央。先頭を見ているときは先頭のまま） */
  function setScale(next: number, cx?: number, cy?: number) {
    if (!el) return;
    const st = stage.getBoundingClientRect();
    const px = cx ?? st.left + stage.clientWidth / 2;
    const py = cy ?? (stage.scrollTop < 2 ? st.top : st.top + stage.clientHeight / 2);
    const a = el.getBoundingClientRect();
    const fx = a.width ? (px - a.left) / a.width : 0.5;
    const fy = a.height ? (py - a.top) / a.height : 0;
    scale = clamp(next);
    el.style.width = `${nat.w * scale}px`;
    el.style.height = `${nat.h * scale}px`;
    const b = el.getBoundingClientRect();
    stage.scrollLeft += b.left + fx * b.width - px;
    stage.scrollTop += b.top + fy * b.height - py;
    updateHead();
  }

  function zoomAt(next: number, cx?: number, cy?: number) {
    fitMode = 'free';
    setScale(next, cx, cy);
  }

  const view = () => ({ w: stage.clientWidth - PAD * 2, h: stage.offsetHeight - PAD * 2 });

  function fit(mode: 'all' | 'width') {
    fitMode = mode;
    setScale((mode === 'all' ? fitAll : fitWidth)(nat, view()));
  }

  function actual() {
    zoomAt(1);
  }

  /** Ctrl+ホイールだけ拡大縮小に使う（ふつうのホイールはそのまま移動）。後ろのプレビューの大きさは変えない */
  function onWheel(e: WheelEvent) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (stage.contains(e.target as Node)) zoomAt(scale * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
  }

  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    // スクロールバーの上は、つまんで動かす操作
    const r = stage.getBoundingClientRect();
    if (e.clientX - r.left >= stage.clientWidth || e.clientY - r.top >= stage.clientHeight) return;
    drag = { px: e.clientX, py: e.clientY, x: stage.scrollLeft, y: stage.scrollTop, id: e.pointerId };
    dragging = true;
    stage.setPointerCapture(e.pointerId);
  }
  function onMove(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    stage.scrollLeft = drag.x - (e.clientX - drag.px);
    stage.scrollTop = drag.y - (e.clientY - drag.py);
  }
  function onUp(e: PointerEvent) {
    if (drag?.id === e.pointerId) drag = null;
    dragging = false;
  }

  function onKey(e: KeyboardEvent) {
    const page = Math.max(80, stage.clientHeight - headH * scale - 40);
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === '+' || e.key === ';' || e.key === '=') zoomAt(scale * 1.25);
    else if (e.key === '-') zoomAt(scale / 1.25);
    else if (e.key === '0') fit('all');
    else if (e.key === '1') actual();
    else if (e.key === '2') fit('width');
    else if (e.key === 'ArrowDown') stage.scrollTop += 60;
    else if (e.key === 'ArrowUp') stage.scrollTop -= 60;
    else if (e.key === 'ArrowRight') stage.scrollLeft += 60;
    else if (e.key === 'ArrowLeft') stage.scrollLeft -= 60;
    else if (e.key === 'PageDown') stage.scrollTop += page;
    else if (e.key === 'PageUp') stage.scrollTop -= page;
    else if (e.key === 'Home') stage.scrollTop = 0;
    else if (e.key === 'End') stage.scrollTop = stage.scrollHeight;
    else return;
    e.preventDefault();
  }

  onMount(() => {
    prepare();
    fit(firstFit(nat, view()));
    stage.scrollTop = 0;
    dialog.focus({ preventScroll: true });
    const ro = new ResizeObserver(() => (fitMode === 'free' ? updateHead() : fit(fitMode)));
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
<div class="mm-viewer" role="dialog" aria-label={tl('図の拡大表示')} tabindex="-1" bind:this={dialog} onwheel={onWheel} onclick={(e) => e.target === e.currentTarget && onClose()}>
  <div class="mv-box">
    <div class="mv-bar">
      <Icon name="zoomIn" size={16} />
      <span class="mv-title">{caption || tl('図の拡大表示')}</span>
      <span class="mv-hint">{tl('ホイール・ドラッグで移動／Ctrl+ホイールで拡大・縮小')}</span>
      <span class="sp"></span>
      <button class="btn subtle small" title={tl('縮小 (-)')} onclick={() => zoomAt(scale / 1.25)}><Icon name="zoomOut" size={16} /></button>
      <span class="mv-pct">{Math.round(scale * 100)}%</span>
      <button class="btn subtle small" title={tl('拡大 (+)')} onclick={() => zoomAt(scale * 1.25)}><Icon name="zoomIn" size={16} /></button>
      <button class="btn subtle small" title={tl('全体が収まる大きさ (0)')} onclick={() => fit('all')}>{tl('全体を表示')}</button>
      <button class="btn subtle small" title={tl('図の幅が収まる大きさ (2)')} onclick={() => fit('width')}>{tl('幅に合わせる')}</button>
      <button class="btn subtle small" title={tl('本来の大きさ (1)')} onclick={actual}>100%</button>
      <button class="btn small" title={tl('閉じる (Esc)')} onclick={onClose}><Icon name="close" size={16} />{tl('閉じる')}</button>
    </div>
    <div
      class="mv-stage"
      class:dragging
      bind:this={stage}
      onscroll={updateHead}
      onpointerdown={onDown}
      onpointermove={onMove}
      onpointerup={onUp}
      onpointercancel={onUp}
    >
      <div class="mv-sheet">
        <div class="mv-headpos"><div class="mv-head" bind:this={headBar} style="display:none" aria-hidden="true"></div></div>
        <div class="mv-svg" bind:this={holder} style="padding:{PAD}px"></div>
      </div>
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
    outline: none;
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
    box-shadow: var(--shadow64);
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
  .mv-bar > :global(.btn) {
    flex: none;
    white-space: nowrap;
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
    min-width: 0;
    color: var(--fg3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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
    min-height: 0;
    overflow: auto;
    scrollbar-gutter: stable;
    cursor: grab;
    background: var(--bg1);
    user-select: none;
  }
  .mv-stage.dragging {
    cursor: grabbing;
  }
  .mv-sheet {
    width: max-content;
    min-width: 100%;
    min-height: 100%;
    display: flex;
    flex-direction: column;
  }
  /* 高さ 0 の入れ物を上に固定し、その中に参加者名の帯を重ねる（帯が出ても図の位置は動かない） */
  .mv-headpos {
    position: sticky;
    top: 0;
    z-index: 1;
    height: 0;
  }
  .mv-head {
    background: var(--bg1);
    border-bottom: 1px solid var(--stroke1);
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.12);
    pointer-events: none;
  }
  .mv-svg {
    flex: 1;
    display: flex;
    box-sizing: border-box;
    line-height: normal;
  }
  .mv-svg :global(svg) {
    flex: none;
    margin: auto;
  }
  .mv-stage :global(svg) {
    display: block;
    max-width: none !important;
  }
</style>
