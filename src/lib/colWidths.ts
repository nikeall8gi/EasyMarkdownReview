/**
 * 一覧の列の幅（見出しの右端をドラッグして変える）。
 * 幅は「表の名前.列の名前」ごとに px で設定に保存する。保存していない列は既定の幅（0 なら残りの幅いっぱい）。
 */
export const COL_MIN = 36;
export const COL_MAX = 1600;

/** 設定から読んだ値を正しい形にする（数でない・範囲外の値は捨てる） */
export function sanitizeColWidths(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, w] of Object.entries(v as Record<string, unknown>)) {
    if (!/^[a-z]+\.[a-z]+$/.test(k) || typeof w !== 'number' || !Number.isFinite(w)) continue;
    out[k] = Math.min(COL_MAX, Math.max(COL_MIN, Math.round(w)));
  }
  return out;
}

/**
 * 列の境目をドラッグして幅を変える。start：今の幅（px）。動かしている間は onMove、離したら onEnd を呼ぶ
 */
export function dragColumn(e: PointerEvent, start: number, onMove: (w: number) => void, onEnd: (w: number) => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const handle = e.currentTarget as HTMLElement | null;
  handle?.setPointerCapture?.(e.pointerId);
  const x0 = e.clientX;
  let w = start;
  const move = (ev: PointerEvent) => {
    w = Math.min(COL_MAX, Math.max(COL_MIN, Math.round(start + ev.clientX - x0)));
    onMove(w);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.body.classList.remove('emr-col-resizing');
    onEnd(w);
  };
  document.body.classList.add('emr-col-resizing');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
