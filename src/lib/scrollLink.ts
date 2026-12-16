/** 動かし手を覚えておく時間（ミリ秒）。なめらかなスクロールの途中で入れ替わらないようにする */
const HOLD = 200;

/**
 * 横スクロールの連動。いま動かしている 1 つ（動かし手）だけが、ほかを同じ割合の位置へ動かす。
 * 動かされた側の scroll イベントは送り返さない。送り返すと、少し前の位置へ書き戻して
 * なめらかなスクロールが止まり、左右に震える。
 */
export class ScrollLink {
  private leader: Element | null = null;
  private until = 0;
  /** 連動で動かした先の位置 */
  private placed = new WeakMap<Element, number>();

  constructor(private now: () => number = () => performance.now()) {}

  /** 利用者が操作を始めたものを、動かし手にする */
  take(el: Element) {
    this.leader = el;
    this.until = this.now() + HOLD;
    this.placed.delete(el);
  }

  onScroll(el: Element, peers: () => Iterable<Element>) {
    if (this.leader !== el) {
      if (this.now() < this.until) return;
      // 描画が重くて遅れて届いた、連動で動かした分
      const at = this.placed.get(el);
      if (at !== undefined && Math.abs(at - el.scrollLeft) < 1) return;
    }
    this.take(el);
    const ratio = el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth);
    for (const p of peers()) {
      if (p === el) continue;
      const x = ratio * (p.scrollWidth - p.clientWidth);
      if (Math.abs(p.scrollLeft - x) >= 0.5) p.scrollLeft = x;
      this.placed.set(p, p.scrollLeft);
    }
  }
}
