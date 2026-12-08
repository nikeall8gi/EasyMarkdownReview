/**
 * フォルダー比較の結果（画面の「比較結果」の文言と CSV 書き出しで共通）。
 */
import { csvCell } from './gitlabCsv';
import type { EntryStatus, FolderEntry } from './types';

export const STATUS_LABEL: Record<EntryStatus, string> = {
  identical: 'テキストは同一',
  different: 'テキストが異なる',
  leftOnly: '左側のみ',
  rightOnly: '右側のみ',
  error: 'エラー',
};

/** 画面・CSV に出す比較結果。GitLab で中身がすべて同じフォルダーは「フォルダー内はすべて同一」 */
export function statusLabel(e: FolderEntry): string {
  const s = e.isDir && e.status === 'identical' ? 'フォルダー内はすべて同一' : STATUS_LABEL[e.status];
  return e.message ? `${s}: ${e.message}` : s;
}

/** 表示中の行を CSV にする（Excel でそのまま開けるよう BOM 付きの UTF-8・改行は CRLF） */
export function folderCompareCsv(entries: FolderEntry[]): string {
  const rows: (string | number)[][] = [
    ['番号', '相対パス', '名前', 'フォルダー', '種類', '比較結果', '拡張子'],
    ...entries.map((e, i) => [i + 1, e.relPath, e.name, e.folder, e.isDir ? 'フォルダー' : 'ファイル', statusLabel(e), e.ext]),
  ];
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** CSV の既定のファイル名（例: docs_フォルダー比較_1a2b3c4d_5e6f7a8b_20261208.csv） */
export function folderCsvFileName(gitlab: { project: string; left: string; right: string } | null, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
  const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]/g, '_');
  if (!gitlab) return `フォルダー比較_${date}.csv`;
  const repo = gitlab.project.split('/').filter(Boolean).pop() ?? 'gitlab';
  return safe(`${repo}_フォルダー比較_${gitlab.left.slice(0, 8)}_${gitlab.right.slice(0, 8)}_${date}.csv`);
}
