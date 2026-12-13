/**
 * ファイルの履歴の［このブランチのみ］。
 * Git の履歴は「そのブランチに含まれるコミット」なので、main を取り込んだブランチには main のコミットも並ぶ。
 * 基準のブランチ（main など）に入っていないコミットだけを GitLab に求める（基準..ブランチ、マージの先はたどらない）。
 * 要求は 1 回のままで、全部を取ってから捨てるのではない。
 */
import type { GitLabCommit } from './types';
import { tl } from './i18n.svelte';

/** 絞り込みに使う基準のブランチ。絞り込まない（オフ・基準が無い・基準そのものを見ている）なら null */
export function historyBase(only: boolean, ref: string, base: string | undefined): string | null {
  const b = (base ?? '').trim();
  return only && b && ref && b !== ref ? b : null;
}

/** 設定 gitlabBases の鍵：プロジェクトだけ（全ブランチ共通）か、プロジェクトとブランチ（そのブランチだけ） */
const branchKey = (project: string, ref: string) => `${project}\n${ref}`;

/** ブランチの基準：そのブランチだけの指定 → プロジェクトの指定 → 既定のブランチ */
export function baseFor(bases: Record<string, string>, project: string, ref: string, def: string | undefined): string | undefined {
  return bases[branchKey(project, ref)] ?? bases[project] ?? def;
}

/** 基準を選んだ。only：そのブランチだけの基準（左右個別指定）。そうでなければプロジェクトの基準（ファイル比較） */
export function saveBase(bases: Record<string, string>, project: string, ref: string, base: string, only: boolean): Record<string, string> {
  const { [branchKey(project, ref)]: _, ...rest } = bases;
  if (only) return { ...rest, [branchKey(project, ref)]: base };
  const { [project]: __, ...others } = rest;
  return { ...others, [project]: base };
}

/** 無くなったブランチを基準にしている指定を外す（変わらなければ同じものを返す） */
export function pruneBases(bases: Record<string, string>, project: string, branches: string[]): Record<string, string> {
  const mine = (k: string) => k === project || k.startsWith(project + '\n');
  const gone = Object.entries(bases).filter(([k, b]) => mine(k) && !branches.includes(b));
  return gone.length ? Object.fromEntries(Object.entries(bases).filter(([k, b]) => !mine(k) || branches.includes(b))) : bases;
}

/**
 * ［このブランチのみ］で 1 件も無いとき、ファイル（フォルダ）自体がそのブランチに無いのかを調べる。
 * listed：そのフォルダの一覧を読んであれば、その中身のパス（通信しない）。無ければ、絞り込まない履歴を 1 回だけ取って確かめる
 */
export async function pathMissing(project: string, ref: string, path: string, listed: string[] | undefined, fetchAll: () => Promise<HistoryList | undefined>): Promise<boolean> {
  if (listed) return !listed.includes(path);
  const had = recallHistory(project, ref, path, null);
  const v = had ?? (await fetchAll());
  if (!v) return false;
  if (!had) rememberHistory(project, ref, path, null, v);
  return v.commits.length === 0;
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
  return tl('{base} に入っていない変更はありません。［このブランチのみ］を外すと、すべての履歴が出ます', { base });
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
