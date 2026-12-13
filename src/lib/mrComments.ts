/**
 * GitLab のマージリクエストのコメントを、このアプリのコメントへ変換する。
 * - 差分の行に付いたコメントだけを、そのファイルの比較の左（変更前）・右（変更後）の行に付ける
 * - スレッドの返信は「対応内容」に、解決済みは「対応済み」にする
 * - GitLab へは何も送らない（読み取ったものを手元に写すだけ）
 */
import type { ParsedComment } from './importMd';
import type { GitLabMrThread, GitLabMrNote } from './types';
import { csvCell } from './gitlabCsv';
import { tl } from './i18n.svelte';

/** コメントを取得した MR（取り込み元の名前と、同じコメントを二重に入れないための ID に使う） */
export interface MrSource {
  project: string;
  iid: number;
  headSha: string;
}

/** 取り込み元の名前（コメント一覧の「GitLab」の印・トーストに出す） */
export const mrSourceName = (iid: number) => `GitLab !${iid}`;
export const isGitLabSource = (from: string | undefined) => !!from && from.startsWith('GitLab !');

/** スレッドの場所：どの側・どのファイル・何行目か（行のないコメントは null） */
export function threadPlace(t: GitLabMrThread): { side: 'left' | 'right'; path: string; line: number } | null {
  const p = t.notes[0]?.position;
  if (!p) return null;
  if (p.newLine && p.newPath) return { side: 'right', path: p.newPath, line: p.newLine };
  if (p.oldLine && p.oldPath) return { side: 'left', path: p.oldPath, line: p.oldLine };
  return null;
}

/** 行に付いたコメントの数（ファイルごと。変更前・変更後のパスの両方で数える） */
export function countByFile(threads: GitLabMrThread[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of threads) {
    const at = threadPlace(t);
    if (at) m.set(at.path, (m.get(at.path) ?? 0) + 1);
  }
  return m;
}

/** MR 全体へのコメント（行のないもの） */
export const generalThreads = (threads: GitLabMrThread[]) => threads.filter((t) => !threadPlace(t));

const who = (n: GitLabMrNote) => n.author.name || n.author.username;

/**
 * ある側の文書に付けるコメント（mergeImported に渡す形）。
 * side：left は変更前のファイル（oldPath）、right は変更後（newPath）
 */
export function toComments(
  threads: GitLabMrThread[],
  side: 'left' | 'right',
  filePath: string,
  text: string,
  src: MrSource,
  categoryName: string,
): ParsedComment[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: ParsedComment[] = [];
  for (const t of threads) {
    const at = threadPlace(t);
    if (!at || at.side !== side || at.path !== filePath) continue;
    const [first, ...replies] = t.notes;
    const line = Math.min(Math.max(1, at.line), Math.max(1, lines.length));
    const old = !!first.position?.headSha && first.position.headSha !== src.headSha;
    const last = replies.at(-1);
    out.push({
      id: `gitlab:${src.project}!${src.iid}:${t.id}`,
      side,
      fileName: '',
      lineStart: line,
      lineEnd: line,
      quote: lines[line - 1] ?? '',
      categoryId: '',
      categoryName,
      author: who(first),
      body: old ? tl('{body}\n\n※ MR の前のコミットに付いたコメントのため、行がずれていることがあります', { body: first.body }) : first.body,
      createdAt: first.createdAt,
      status: t.notes.some((n) => n.resolved) ? 'done' : 'open',
      origin: 'text',
      response: replies.length ? replies.map((n) => `${who(n)}：${n.body}`).join('\n\n') : undefined,
      respondedBy: last ? who(last) : undefined,
      respondedAt: last?.createdAt,
    });
  }
  return out;
}

// ------------------------------------------------------------------ コメントを並べて読む

/** 一覧の 1 件（スレッド） */
export interface MrThreadRow {
  id: string;
  /** ファイル（MR 全体へのコメントは空） */
  path: string;
  side: 'left' | 'right' | null;
  line: number;
  /** open = 未解決 / done = 解決済み / note = 解決の対象でないコメント */
  status: 'open' | 'done' | 'note';
  first: GitLabMrNote;
  replies: GitLabMrNote[];
  /** MR の前のコミットに付いたコメント（行がずれていることがある） */
  old: boolean;
}

export type MrThreadStatusFilter = 'all' | 'open' | 'done';
/** ファイルの絞り込み：空 = すべて、GENERAL = MR 全体へのコメント */
export const MR_GENERAL = '\u0000general';

/** スレッドを一覧の行にする（MR 全体へのコメント → ファイル → 行の順） */
export function mrThreadRows(threads: GitLabMrThread[], headSha: string): MrThreadRow[] {
  const rows: MrThreadRow[] = [];
  for (const t of threads) {
    const [first, ...replies] = t.notes;
    if (!first) continue;
    const at = threadPlace(t);
    const resolvable = t.notes.some((n) => n.resolvable);
    rows.push({
      id: t.id,
      path: at?.path ?? '',
      side: at?.side ?? null,
      line: at?.line ?? 0,
      status: t.notes.some((n) => n.resolved) ? 'done' : resolvable ? 'open' : 'note',
      first,
      replies,
      old: !!first.position?.headSha && first.position.headSha !== headSha,
    });
  }
  return rows.sort((a, b) => Number(!!a.path) - Number(!!b.path) || a.path.localeCompare(b.path) || a.line - b.line || a.first.createdAt.localeCompare(b.first.createdAt));
}

export function filterMrThreads(rows: MrThreadRow[], f: { status: MrThreadStatusFilter; file: string; text: string }): MrThreadRow[] {
  const q = f.text.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.status === 'all' || r.status === f.status) &&
      (!f.file || (f.file === MR_GENERAL ? !r.path : r.path === f.file)) &&
      (!q || [r.path, ...[r.first, ...r.replies].flatMap((n) => [n.body, who(n)])].some((s) => s.toLowerCase().includes(q))),
  );
}

/** ファイルの選択肢（件数つき。MR 全体へのコメントがあれば先頭） */
export function mrThreadFiles(rows: MrThreadRow[]): { value: string; label: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.path, (m.get(r.path) ?? 0) + 1);
  return [...m]
    .sort((a, b) => Number(!!a[0]) - Number(!!b[0]) || a[0].localeCompare(b[0]))
    .map(([p, count]) => ({ value: p || MR_GENERAL, label: p || tl('MR 全体'), count }));
}

export const mrPlaceLabel = (r: Pick<MrThreadRow, 'path' | 'side' | 'line'>) => (r.path ? `${r.side === 'left' ? tl('旧') : tl('新')} L${r.line}` : tl('MR 全体'));
export const mrStatusLabel = (r: Pick<MrThreadRow, 'status'>) => (r.status === 'open' ? tl('未解決') : r.status === 'done' ? tl('解決済み') : '');
export const noteAuthor = who;

/** 表示中のコメントを CSV にする（Excel でそのまま開けるよう BOM 付きの UTF-8・改行は CRLF） */
export function mrCommentsCsv(rows: MrThreadRow[], fmt: (iso: string) => string): string {
  const head = ['No', tl('ファイル'), tl('位置'), tl('状態'), tl('記入者'), tl('日時'), tl('コメント'), tl('返信')];
  const body = rows.map((r, i) => [i + 1, r.path || tl('MR 全体'), r.path ? mrPlaceLabel(r) : '', mrStatusLabel(r), who(r.first), fmt(r.first.createdAt), r.first.body, r.replies.map((n) => `${who(n)}：${n.body}`).join('\n')]);
  return '\uFEFF' + [head, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function mrCommentsCsvFileName(project: string, iid: number, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const repo = (project.split('/').filter(Boolean).pop() ?? 'gitlab').replace(/[\\/:*?"<>|]/g, '_');
  return tl('{repo}_MR{iid}_コメント一覧_{getFullYear}{p}{p2}.csv', { repo, iid, getFullYear: now.getFullYear(), p: p(now.getMonth() + 1), p2: p(now.getDate()) });
}
