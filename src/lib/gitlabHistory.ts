/**
 * ファイルの履歴の［このブランチのみ］。
 * Git の履歴は「そのブランチに含まれるコミット」なので、main を取り込んだブランチには main のコミットも並ぶ。
 * 基準のブランチ（main など）に入っていないコミットだけを GitLab に求める（基準..ブランチ、マージの先はたどらない）。
 * 要求は 1 回のままで、全部を取ってから捨てるのではない。
 */
import type { GitLabCommit } from './types';

/** 絞り込みに使う基準のブランチ。絞り込まない（オフ・基準が無い・基準そのものを見ている）なら null */
export function historyBase(only: boolean, ref: string, base: string | undefined): string | null {
  const b = (base ?? '').trim();
  return only && b && ref && b !== ref ? b : null;
}

/** 履歴を出したときの、左右の既定のコミット（1 つ前 ⇔ 最新）。［このブランチのみ］で 1 件だけなら、左はその親（ブランチで変える前）。1 件も無ければ、基準のブランチ ⇔ 今のブランチの最新 */
export function defaultSides(commits: GitLabCommit[], base: string | null, ref: string): { left: string; right: string } {
  if (!commits.length && base !== null) return { left: base, right: ref };
  const right = commits[0]?.id ?? '';
  const left = commits[1]?.id ?? (base !== null ? commits[0]?.parentIds?.[0] : undefined) ?? right;
  return { left, right };
}

/** ［このブランチのみ］で 1 件も無いときの案内 */
export function noOwnCommits(base: string): string {
  return `${base} に入っていない変更はありません。［このブランチのみ］を外すと、すべての履歴が出ます`;
}

export interface HistoryList {
  commits: GitLabCommit[];
  more: boolean;
  page: number;
}

/** 取った履歴を覚えておき、［このブランチのみ］を切り替えて戻したときに通信しない。［更新］・プロジェクトの切り替えで忘れる */
const memo = new Map<string, HistoryList>();
const MEMO_MAX = 50;
const key = (project: string, ref: string, path: string, base: string | null) => JSON.stringify([project, ref, path, base]);

export function rememberHistory(project: string, ref: string, path: string, base: string | null, v: HistoryList) {
  const k = key(project, ref, path, base);
  memo.delete(k);
  memo.set(k, v);
  if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value!);
}

export function recallHistory(project: string, ref: string, path: string, base: string | null): HistoryList | undefined {
  return memo.get(key(project, ref, path, base));
}

export function forgetHistory() {
  memo.clear();
}
