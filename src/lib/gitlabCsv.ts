/**
 * マージリクエストの変更ファイル一覧（画面の表と CSV 書き出しで共通）。
 * 番号は絞り込んだ一覧（GitLab の並び）の通し番号（1 から）で、見出しで並べ替えても変わらない。CSV も表示中の行だけを、画面の並び・同じ番号で書き出す。
 */
import type { GitLabMrChange } from './types';
import { ft } from './fileText';
import { tk, tl } from './i18n.svelte';

/** 変更の種類（日本語の原文。画面の印の class 名にも使う。表示は changeKindLabel で今の言語に） */
export type ChangeKind = '追加' | '削除' | '名前変更' | '変更';
const KIND_KEYS: Record<ChangeKind, string> = { 追加: tk('変更の種類：追加'), 削除: tk('変更の種類：削除'), 名前変更: tk('変更の種類：名前変更'), 変更: tk('変更の種類：変更') };
/** 変更の種類を今の言語で（日本語は「追加」など、前置きを外したもの） */
export const changeKindLabel = (k: ChangeKind): string => (tl(KIND_KEYS[k]) === KIND_KEYS[k] ? k : tl(KIND_KEYS[k]));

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

/** 変更ファイルの一覧を CSV にする（Excel でそのまま開けるよう BOM 付きの UTF-8・改行は CRLF）。no：画面の番号（並べ替えても変わらない。無ければ並びの通し番号） */
export function mrChangesCsv(changes: GitLabMrChange[], no?: (c: GitLabMrChange) => number): string {
  const rows: (string | number)[][] = [[ft('表の見出し：ファイル番号'), ft('表の見出し：変更ファイル'), ft('表の見出し：状態')], ...changes.map((c, i) => [no ? no(c) : i + 1, changeLabel(c), changeKindLabel(changeKind(c))])];
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** CSV の既定のファイル名（例: docs_MR12_変更ファイル一覧_20261207.csv） */
export function mrCsvFileName(project: string, iid: number, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const repo = (project.split('/').filter(Boolean).pop() ?? 'gitlab').replace(/[\\/:*?"<>|]/g, '_');
  return ft('{repo}_MR{iid}_変更ファイル一覧_{date}.csv', { repo, iid, date: `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` });
}
