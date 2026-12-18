/**
 * フォルダ比較の結果（画面の「比較結果」の文言と CSV 書き出しで共通）。
 */
import { csvCell } from './gitlabCsv';
import type { EntryStatus, FolderEntry } from './types';
import { tk, tl } from './i18n.svelte';

export const STATUS_LABEL: Record<EntryStatus, string> = {
  identical: tk('同一'),
  different: tk('差異あり'),
  leftOnly: tk('左のみ'),
  rightOnly: tk('右のみ'),
  error: tk('エラー'),
};

/** 画面・CSV に出す比較結果。GitLab で中身がすべて同じフォルダは「フォルダ内はすべて同一」 */
export function statusLabel(e: FolderEntry): string {
  const s = e.isDir && e.status === 'identical' ? tl('フォルダ内はすべて同一') : tl(STATUS_LABEL[e.status]);
  return e.message ? `${s}: ${e.message}` : s;
}

/** 表示中の行を CSV にする（Excel でそのまま開けるよう BOM 付きの UTF-8・改行は CRLF）。no：画面の番号（無ければ並びの通し番号） */
export function folderCompareCsv(entries: FolderEntry[], no?: (e: FolderEntry) => number): string {
  const rows: (string | number)[][] = [
    [tl('番号'), tl('相対パス'), tl('名前'), tl('フォルダ'), tl('種類'), tl('比較結果'), tl('拡張子')],
    ...entries.map((e, i) => [no ? no(e) : i + 1, e.relPath, e.name, e.folder, e.isDir ? tl('フォルダ') : tl('ファイル'), statusLabel(e), e.ext]),
  ];
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** CSV の既定のファイル名（例: docs_フォルダ比較_1a2b3c4d_5e6f7a8b_20261208.csv） */
export function folderCsvFileName(gitlab: { project: string; left: string; right: string } | null, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
  const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]/g, '_');
  if (!gitlab) return tl('フォルダ比較_{date}.csv', { date });
  const repo = gitlab.project.split('/').filter(Boolean).pop() ?? 'gitlab';
  return safe(tl('{repo}_フォルダ比較_{slice}_{slice2}_{date}.csv', { repo, slice: gitlab.left.slice(0, 8), slice2: gitlab.right.slice(0, 8), date }));
}
