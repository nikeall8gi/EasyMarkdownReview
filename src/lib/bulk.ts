/**
 * 数万件の一覧を、画面の状態に軽く載せるための道具。
 * Svelte は状態に入れた配列の中身まで 1 件ずつ見張る。書き換えない一覧は凍らせて渡すと、見張らずに済む
 */
export function frozen<T>(list: T[]): T[] {
  return Object.freeze(list) as T[];
}

/** 並べ替えの比べ方（localeCompare を 1 回ずつ呼ぶより速い） */
export const collator = new Intl.Collator('ja');
