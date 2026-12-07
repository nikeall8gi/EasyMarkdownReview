/**
 * マージリクエストの変更ファイル一覧（画面の表と CSV 書き出しで共通）。
 * 番号は画面に表示している行の通し番号（1 から）。CSV も表示中の行だけを、同じ番号で書き出す。
 */
import type { GitLabMrChange } from './types';

export type ChangeKind = '追加' | '削除' | '名前変更' | '変更';

/** 変更の種類（画面の印・CSV の「状態」） */
export const changeKind = (c: GitLabMrChange): ChangeKind => (c.newFile ? '追加' : c.deletedFile ? '削除' : c.renamedFile ? '名前変更' : '変更');

/** 画面・CSV に出すパス（名前変更は「旧 → 新」） */
export const changeLabel = (c: GitLabMrChange): string => (c.renamedFile ? `${c.oldPath} → ${c.newPath}` : c.newPath);

/**
 * CSV の 1 セル。カンマ・引用符・改行を含むときは引用符で囲む。
 * ファイル名は GitLab 上で誰でも付けられるため、Excel が数式として実行しないよう = + - @ などで始まる値は先頭に ' を付ける。
 */
export function csvCell(v: string | number): string {
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 変更ファイルの一覧を CSV にする（Excel でそのまま開けるよう BOM 付きの UTF-8・改行は CRLF） */
export function mrChangesCsv(changes: GitLabMrChange[]): string {
  const rows: (string | number)[][] = [['ファイル番号', '変更ファイル', '状態'], ...changes.map((c, i) => [i + 1, changeLabel(c), changeKind(c)])];
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** CSV の既定のファイル名（例: docs_MR12_変更ファイル一覧_20261207.csv） */
export function mrCsvFileName(project: string, iid: number, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const repo = (project.split('/').filter(Boolean).pop() ?? 'gitlab').replace(/[\\/:*?"<>|]/g, '_');
  return `${repo}_MR${iid}_変更ファイル一覧_${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.csv`;
}
