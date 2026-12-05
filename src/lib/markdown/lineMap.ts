/**
 * 行番号 ⇔ プレビューのブロックの対応付け（テキスト比較・ポップアップとのスクロール連動に使う）。
 * ブロックは開始行の昇順に並んでいる前提で、二分探索するので 1 万行の文書でも一瞬で引ける。
 */
export interface LineRange {
  ls: number;
  le: number;
}

/** 行を含むブロック（なければ直前のブロック）の位置。ブロックがなければ -1 */
export function blockIndexAtLine(list: readonly LineRange[], line: number): number {
  if (!list.length) return -1;
  let lo = 0;
  let hi = list.length - 1;
  let at = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].ls <= line) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
}

/** ブロックの中での行の位置（0＝先頭 〜 1＝末尾） */
export function lineFraction(b: LineRange, line: number): number {
  return Math.min(1, Math.max(0, (line - b.ls) / Math.max(1, b.le - b.ls + 1)));
}
