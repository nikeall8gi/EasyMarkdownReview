/** メニューからカーソルが離れて、閉じるまでの時間（ミリ秒）。少しはみ出しただけでは閉じない */
export const LEAVE_MS = 350;
/** メニューのまわりで「離れた」とみなさない幅（px）。ボタンとメニューのすき間を通れるように */
const SLACK = 8;

/**
 * カーソルがメニュー（ボタン・サブメニューを含む）から離れたら閉じる。
 * キーボードで開いたときは、一度カーソルがメニューに入るまで閉じない。戻り値で見張りをやめる。
 */
export function closeOnLeave(parts: () => Iterable<Element | null | undefined>, close: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let at: { x: number; y: number } | null = null;
  const list = () => [...parts()].filter((el): el is Element => !!el);
  const inside = () =>
    !!at &&
    list().some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && at!.x >= r.left - SLACK && at!.x <= r.right + SLACK && at!.y >= r.top - SLACK && at!.y <= r.bottom + SLACK;
    });
  let entered = list().some((el) => el.matches(':hover'));
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const check = () => {
    if (inside()) {
      entered = true;
      stop();
    } else if (entered && timer === undefined) {
      // 待つ間にメニューの形が変わることがあるので、閉じる前にもう一度確かめる
      timer = setTimeout(() => {
        timer = undefined;
        if (!inside()) close();
      }, LEAVE_MS);
    }
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    at = { x: e.clientX, y: e.clientY };
    check();
  };
  /** ウィンドウの外へ出た */
  const onOut = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    at = null;
    check();
  };
  window.addEventListener('pointermove', onMove, true);
  document.documentElement.addEventListener('pointerleave', onOut);
  return () => {
    stop();
    window.removeEventListener('pointermove', onMove, true);
    document.documentElement.removeEventListener('pointerleave', onOut);
  };
}
