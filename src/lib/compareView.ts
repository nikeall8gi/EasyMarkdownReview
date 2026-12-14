/**
 * 比較を開いたときの下のプレビュー差分の表示。Markdown 以外のファイルを含む比較では既定で閉じておき、
 * ペインのボタン・Ctrl+J で開いたときに使う表示を lastPane に覚えておく
 */
import { basename, parseGitlabDocPath } from './api';
import { isMarkdownName } from './fileFilter';

type View = 'text' | 'side' | 'inline' | 'new';

/** Markdown の文書か（GitLab のファイルはリポジトリ内のパスで判定。無い側は Markdown とみなす） */
export function isMarkdownDoc(d: { path: string } | null): boolean {
  if (!d) return true;
  return isMarkdownName(basename(parseGitlabDocPath(d.path)?.filePath ?? d.path));
}

export function initialCompareView(want: View, left: { path: string } | null, right: { path: string } | null): { view: View; lastPane?: 'side' | 'inline' | 'new' } {
  if (isMarkdownDoc(left) && isMarkdownDoc(right)) return { view: want };
  return want === 'text' ? { view: 'text' } : { view: 'text', lastPane: want };
}
