/**
 * 左右のパネル（フォルダツリー・コメント一覧）を、ウィンドウの幅に合わせて置く。
 * 中央の幅が足りないパネルは並べず、開いたときだけ上に重ねて出す（中央の内容が隠れたままにならないように）。
 */

/** 中央（比較・GitLab の画面）に必ず残す幅 */
export const CENTER_MIN = 560;

export interface PaneState {
  /** 中央と並べて置けるか（false なら重ねて出す） */
  dock: boolean;
  /** 今、出ているか */
  on: boolean;
}
export interface PaneInput {
  width: number;
  left: { show: boolean; width: number };
  right: { show: boolean; width: number };
  /** 重ねて出しているパネル */
  peek: 'left' | 'right' | null;
  /** コメントを使う画面（比較・プレビュー）か */
  doc: boolean;
}

/** パネルの置き方（左を先に並べる。コメント一覧は使う画面だけ） */
export function placePanes(p: PaneInput): { left: PaneState; right: PaneState } {
  const ld = p.width - p.left.width >= CENTER_MIN;
  const left = { dock: ld, on: ld ? p.left.show : p.peek === 'left' };
  const rd = p.width - p.right.width - (ld && left.on ? p.left.width : 0) >= CENTER_MIN;
  const right = { dock: rd, on: p.doc && (rd ? p.right.show : p.peek === 'right') };
  return { left, right };
}

/** 境目をドラッグしたときの幅（中央が狭くなりすぎないところで止める） */
export function dragWidth(which: 'left' | 'right', want: number, win: number, other: number): number {
  const [min, max] = which === 'left' ? [160, 600] : [200, 700];
  return Math.max(min, Math.min(want, max, win - other - CENTER_MIN));
}
