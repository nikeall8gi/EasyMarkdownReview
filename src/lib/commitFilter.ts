/**
 * 履歴・ブランチの流れの一覧の絞り込み（日時・作成者・内容）。
 * 読み込み済みのコミットの中で絞り込むだけ（GitLab には問い合わせない）。
 */
import type { GitLabCommit } from './types';

export interface CommitFilter {
  date: string;
  author: string;
  text: string;
}

export const emptyCommitFilter = (): CommitFilter => ({ date: '', author: '', text: '' });

export const isFiltering = (f: CommitFilter | undefined): boolean => !!f && !!(f.date.trim() || f.author.trim() || f.text.trim());

const pad = (n: number) => String(n).padStart(2, '0');

/** 一覧に出す日時（YYYY/MM/DD HH:mm）。読めない値はそのまま */
export function fmtCommitDate(s: string): string {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 空白で区切った語がすべて含まれるか（大文字・小文字は区別しない） */
function hasAll(hay: string, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const h = hay.toLowerCase();
  return words.every((w) => h.includes(w));
}

/**
 * コミットが絞り込みの条件に合うか。
 * - 日時：画面の表示（2024/05/01 10:30）に含まれるか。「2024-05」のようにハイフンでも書ける
 * - 作成者：名前に含まれるか
 * - 内容：タイトル・ハッシュ・ブランチ名のどれかに含まれるか
 */
export function matchCommit(c: GitLabCommit, f: CommitFilter, branches: string[] = []): boolean {
  if (f.date.trim() && !hasAll(fmtCommitDate(c.committedDate), f.date.replace(/-/g, '/'))) return false;
  if (f.author.trim() && !hasAll(c.authorName ?? '', f.author)) return false;
  if (f.text.trim() && !hasAll([c.title, c.id, c.shortId, ...branches].join('\n'), f.text)) return false;
  return true;
}
