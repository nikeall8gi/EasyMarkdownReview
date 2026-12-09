/**
 * GitLab のマージリクエストのコメントを、このアプリのコメントへ変換する。
 * - 差分の行に付いたコメントだけを、そのファイルの比較の左（変更前）・右（変更後）の行に付ける
 * - スレッドの返信は「対応内容」に、解決済みは「対応済み」にする
 * - GitLab へは何も送らない（読み取ったものを手元に写すだけ）
 */
import type { ParsedComment } from './importMd';
import type { GitLabMrThread, GitLabMrNote } from './types';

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
      body: old ? `${first.body}\n\n※ MR の前のコミットに付いたコメントのため、行がずれていることがあります` : first.body,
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
