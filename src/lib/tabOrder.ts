/**
 * タブの並べ替え（ドラッグ・右クリックの［左へ移動］［右へ移動］）。
 */

/** list の from 番目を to 番目へ動かす（その場で書き換える。to が範囲外なら端に寄せる）。動いたら true */
export function moveItem<T>(list: T[], from: number, to: number): boolean {
  if (from < 0 || from >= list.length) return false;
  const i = Math.max(0, Math.min(list.length - 1, to));
  if (i === from) return false;
  const [x] = list.splice(from, 1);
  list.splice(i, 0, x);
  return true;
}

/**
 * ドラッグ中のマウスの位置（x）から、入れる位置を求める。
 * centers：ドラッグ中のタブを除いたタブの中央の x 座標（左から順）。戻り値は、ドラッグ中のタブを除いた並びでの番号
 */
export function dropSlot(centers: number[], x: number): number {
  return centers.filter((c) => c < x).length;
}
