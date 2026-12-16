import { describe, expect, it } from 'vitest';
import { ScrollLink } from '../src/lib/scrollLink';

const box = (range: number) => ({ scrollLeft: 0, scrollWidth: range + 100, clientWidth: 100 }) as unknown as Element;

describe('図の横スクロールの連動', () => {
  it('動かした側の割合に、ほかを合わせる', () => {
    const [a, b] = [box(1000), box(500)];
    const link = new ScrollLink(() => 0);
    a.scrollLeft = 400;
    link.onScroll(a, () => [a, b]);
    expect(b.scrollLeft).toBe(200);
  });

  it('動かされた側の遅れたイベントで、動かし手を前の位置へ戻さない', () => {
    let t = 0;
    const [a, b] = [box(1000), box(1000)];
    const all = () => [a, b];
    const link = new ScrollLink(() => t);
    a.scrollLeft = 100;
    link.onScroll(a, all);
    a.scrollLeft = 130; // なめらかなスクロールが先へ進んでから、b のイベントが届く
    link.onScroll(b, all);
    expect(a.scrollLeft).toBe(130);
    t = 1000; // 描画が重く、さらに遅れて届いた場合も同じ
    link.onScroll(b, all);
    expect(a.scrollLeft).toBe(130);
  });

  it('反対側を操作し始めたら、すぐに動かし手が入れ替わる', () => {
    const [a, b] = [box(1000), box(1000)];
    const all = () => [a, b];
    const link = new ScrollLink(() => 0);
    a.scrollLeft = 100;
    link.onScroll(a, all);
    link.take(b);
    b.scrollLeft = 300;
    link.onScroll(b, all);
    expect(a.scrollLeft).toBe(300);
  });
});
