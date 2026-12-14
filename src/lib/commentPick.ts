/**
 * コメント一覧の複数選択（エクスプローラーと同じ操作）
 * - クリック：その 1 件だけ
 * - Ctrl+クリック：足す・外す
 * - Shift+クリック：起点からその行までの範囲
 */
export type PickMode = 'one' | 'toggle' | 'range';

/** 選択を決め直す。ids は一覧に出ている順、anchor は範囲の起点 */
export function pickComments(cur: readonly string[], ids: readonly string[], id: string, mode: PickMode, anchor: string | null): string[] {
  if (mode === 'toggle') return cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  if (mode === 'range') {
    const a = anchor ? ids.indexOf(anchor) : -1;
    const b = ids.indexOf(id);
    if (b < 0) return [...cur];
    if (a < 0) return [id];
    return ids.slice(Math.min(a, b), Math.max(a, b) + 1);
  }
  return [id];
}

/** 選択のうち、いま一覧に出ているものだけ（一覧の順） */
export function shownPicked(ids: readonly string[], picked: readonly string[]): string[] {
  const s = new Set(picked);
  return ids.filter((id) => s.has(id));
}
