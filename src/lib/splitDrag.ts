import { clampRatio } from './settings';

/**
 * 左右の境界をドラッグして割合（0.15〜0.85）を変える。
 * area: 割合の基準になる範囲（左端〜右端）。move 中は onMove、離したら onEnd を呼ぶ。
 */
export function dragSplitX(e: PointerEvent, area: () => { left: number; width: number }, onMove: (r: number) => void, onEnd: (r: number) => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  const handle = e.currentTarget as HTMLElement | null;
  handle?.setPointerCapture?.(e.pointerId);
  let ratio = NaN;
  const move = (ev: PointerEvent) => {
    const a = area();
    if (a.width <= 0) return;
    ratio = clampRatio((ev.clientX - a.left) / a.width, 0.5);
    onMove(ratio);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.body.classList.remove('emr-col-resizing');
    if (Number.isFinite(ratio)) onEnd(Math.round(ratio * 1000) / 1000);
  };
  document.body.classList.add('emr-col-resizing');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
