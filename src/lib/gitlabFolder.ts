/**
 * GitLab のフォルダー比較で使うパスの計算（通信しない）。
 * 比較の基準は Rust の doc_path と同じ形式：gitlab:ハッシュ:プロジェクト:フォルダー（リポジトリ全体ならフォルダーは空）
 */
import type { GitLabMrChange } from './types';

/** フォルダー比較の基準に相対パスをつなぐ（結果はファイルを開くときのパス） */
export function gitlabJoin(root: string, rel: string): string {
  if (!rel) return root;
  return root.endsWith(':') ? root + rel : `${root}/${rel}`;
}

/** 親のフォルダー（リポジトリの先頭なら空） */
export function parentFolder(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** フォルダー比較の基準から、版のハッシュを取り出す */
export function rootSha(root: string): string {
  return /^gitlab:([0-9a-f]+):/i.exec(root)?.[1] ?? '';
}

/**
 * マージリクエストのフォルダー比較で最初に比べるフォルダー。
 * 変更したファイルに共通するフォルダーの 1 つ上にする（そのフォルダーごと消えた・増えたときも 1 行で分かるように）
 */
export function mrCompareFolder(changes: Pick<GitLabMrChange, 'oldPath' | 'newPath'>[]): string {
  const dirs = changes.flatMap((c) => [parentFolder(c.oldPath), parentFolder(c.newPath)]);
  if (dirs.length === 0) return '';
  let common = dirs[0].split('/');
  for (const d of dirs.slice(1)) {
    const p = d.split('/');
    let n = 0;
    while (n < common.length && n < p.length && common[n] === p[n]) n++;
    common = common.slice(0, n);
  }
  return parentFolder(common.join('/'));
}
