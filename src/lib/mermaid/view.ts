/**
 * 大きな図を読むための計算（拡大ビューア・プレビュー）。
 * - 図の本来の幅
 * - 開いたときの倍率
 * - シーケンス図の参加者（下へ読み進めても名前を上に残すため）
 */

/** 全体表示がこの倍率より小さくなる図は、全体ではなく幅に合わせて先頭から見せる */
const READABLE = 0.6;

export interface Box {
  w: number;
  h: number;
}

/** 全体が収まる倍率 */
export const fitAll = (nat: Box, view: Box) => Math.min(view.w / nat.w, view.h / nat.h);
/** 幅に合わせる倍率（小さな図を引き伸ばさない） */
export const fitWidth = (nat: Box, view: Box) => Math.min(1, view.w / nat.w);

/** 開いたときの見せ方。全体が読める大きさで収まるなら全体、縦に長い図は幅に合わせる */
export function firstFit(nat: Box, view: Box): 'all' | 'width' {
  return fitAll(nat, view) >= READABLE ? 'all' : 'width';
}

/** 図の本来の幅（px）。分からなければ null */
export function naturalWidth(svg: SVGSVGElement): number | null {
  const px = (v: string | null | undefined) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : 0);
  const vb = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  return px(svg.style.maxWidth) || px(svg.getAttribute('width')) || (vb.length === 4 && vb[2] > 0 ? vb[2] : 0) || null;
}

export interface ActorHead {
  el: SVGGraphicsElement;
  /** 名前の箱の上端・高さ（図の座標） */
  top: number;
  height: number;
  /** 参加者の線が終わる位置。ここより下では名前を出さない（途中で destroy された参加者） */
  end: number;
}

/** シーケンス図の参加者（上の箱・人の絵）を集める。シーケンス図でなければ空 */
export function actorHeads(svg: SVGSVGElement): ActorHead[] {
  if (svg.getAttribute('aria-roledescription') !== 'sequence') return [];
  const ends = new Map<string, number>();
  for (const l of svg.querySelectorAll('[data-et="life-line"]')) ends.set(l.getAttribute('data-id') ?? '', Number(l.getAttribute('y2')));
  const heads: ActorHead[] = [];
  for (const el of svg.querySelectorAll<SVGGraphicsElement>('[data-et="participant"]')) {
    const b = el.getBBox();
    if (b.height > 0) heads.push({ el, top: b.y, height: b.height, end: ends.get(el.getAttribute('data-id') ?? '') || Infinity });
  }
  return heads;
}

/** 図の座標 y が画面の上端にあるとき、名前を上に残す参加者か */
export const headVisible = (h: Pick<ActorHead, 'top' | 'end'>, y: number) => h.top < y && y < h.end;
