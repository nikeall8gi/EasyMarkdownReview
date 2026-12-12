/**
 * はじめてのツアー・使い方で見せる GitLab 画面のサンプル（メモリ上だけ。通信しない）。
 * GitLab に接続していなくても「読み込めたらどう見えるか」を、実際の画面で示すために使う。
 * ブランチは git-flow（main・develop・feature・release・hotfix）の形にしている。
 */
import type { EntryStatus, FolderCompareResult, FolderEntry, GitLabCommit, GitLabMergeRequest, GitLabMrDetail, GitLabMrThread, GitLabTreeItem } from './types';

export const SAMPLE_PROJECT = 'sample/製品資料';
export const SAMPLE_FILE = 'docs/製品仕様書.md';

const sha = (n: number) => (n.toString(16).padStart(2, '0') + 'c0ffee5a').repeat(4).slice(0, 40);
const day = (d: number, h = 10) => `2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00+09:00`;
const c = (n: number, title: string, author: string, d: number, parents: number[]): GitLabCommit => ({
  id: sha(n),
  shortId: sha(n).slice(0, 8),
  title,
  authorName: author,
  committedDate: day(d),
  parentIds: parents.map(sha),
});

/** すべてのブランチのコミット（新しい順） */
export const SAMPLE_COMMITS: GitLabCommit[] = [
  c(14, '用語を追記', '佐藤 花子', 20, [13]),
  c(13, '用語集を追加', '佐藤 花子', 19, [12]),
  c(12, 'hotfix/1.0.1 を取り込み', '鈴木 一郎', 18, [9, 10]),
  c(11, '1.0.1 をリリース', '鈴木 一郎', 17, [8, 10]),
  c(10, '動作環境の記載を修正', '田中 次郎', 16, [8]),
  c(9, 'release/1.0 を取り込み', '鈴木 一郎', 14, [5, 7]),
  c(8, '1.0 をリリース', '鈴木 一郎', 13, [1, 7]),
  c(7, '誤字を修正', '田中 次郎', 12, [6]),
  c(6, '1.0 のリリース準備', '鈴木 一郎', 11, [5]),
  c(5, '画面設計をマージ', '鈴木 一郎', 9, [2, 4]),
  c(4, '画面図を差し替え', '佐藤 花子', 7, [3]),
  c(3, '画面設計の章を追加', '佐藤 花子', 5, [2]),
  c(2, '開発用のブランチを作成', '鈴木 一郎', 3, [1]),
  c(1, '初版を作成', '鈴木 一郎', 1, []),
];

/** ブランチの先頭 */
export const SAMPLE_HEADS: Record<string, string[]> = {
  [sha(14)]: ['feature/用語集'],
  [sha(12)]: ['develop'],
  [sha(11)]: ['main'],
  [sha(10)]: ['hotfix/1.0.1'],
  [sha(7)]: ['release/1.0'],
  [sha(4)]: ['feature/画面設計'],
};


/** main ブランチで、製品仕様書.md を変更したコミット */
export const SAMPLE_FILE_HISTORY: GitLabCommit[] = SAMPLE_COMMITS.filter((x) => [10, 7, 4, 3, 1].some((n) => sha(n) === x.id));

const item = (path: string, kind: 'tree' | 'blob'): GitLabTreeItem => ({ name: path.split('/').pop()!, path, kind });
export const SAMPLE_TREE: Record<string, GitLabTreeItem[]> = {
  '': [item('docs', 'tree'), item('README.md', 'blob')],
  docs: [item('docs/画面設計', 'tree'), item('docs/運用手順.md', 'blob'), item('docs/製品仕様書.md', 'blob')],
  'docs/画面設計': [item('docs/画面設計/画面一覧.md', 'blob'), item('docs/画面設計/画面図.png', 'blob')],
};

const mr = (iid: number, title: string, src: string, dst: string, d: number, state = 'opened'): GitLabMergeRequest => ({
  iid,
  title,
  state,
  sourceBranch: src,
  targetBranch: dst,
  author: { name: '佐藤 花子', username: 'sato' },
  createdAt: day(d - 2, 9),
  updatedAt: day(d, 15),
  webUrl: '',
});

export const SAMPLE_MRS: GitLabMergeRequest[] = [mr(12, '用語集を追加', 'feature/用語集', 'develop', 20), mr(10, '画面一覧の見直し', 'feature/画面一覧', 'develop', 15)];

export const SAMPLE_MR_DETAIL: GitLabMrDetail = {
  mr: SAMPLE_MRS[0],
  baseSha: sha(12),
  headSha: sha(14),
  changes: [
    { oldPath: 'docs/用語集.md', newPath: 'docs/用語集.md', newFile: true, deletedFile: false, renamedFile: false },
    { oldPath: 'docs/製品仕様書.md', newPath: 'docs/製品仕様書.md', newFile: false, deletedFile: false, renamedFile: false },
    { oldPath: 'docs/旧用語.md', newPath: 'docs/旧用語.md', newFile: false, deletedFile: true, renamedFile: false },
    { oldPath: 'docs/画面設計/画面図.png', newPath: 'docs/画面設計/画面図.png', newFile: false, deletedFile: false, renamedFile: false },
  ],
};

/** ツアー用：MR のコメント（行のもの・解決済み・MR 全体） */
export function sampleMrThreads(): GitLabMrThread[] {
  const at = (path: string, newLine: number) => ({ oldPath: path, newPath: path, oldLine: null, newLine, headSha: SAMPLE_MR_DETAIL.headSha });
  const n = (id: number, name: string, body: string, position: ReturnType<typeof at> | null = null, resolved = false) => ({ id, body, author: { name, username: '' }, createdAt: '2026-12-02T10:00:00+09:00', updatedAt: '2026-12-02T10:00:00+09:00', resolvable: !!position, resolved, position });
  return [
    { id: 's1', notes: [n(1, '鈴木 一郎', '全体として問題ありません。用語の表記だけ確認をお願いします')] },
    { id: 's2', notes: [n(2, '鈴木 一郎', '「推奨」と「必須」の違いを書いてください', at('docs/製品仕様書.md', 12)), n(3, '佐藤 花子', '表に「必須」の列を足しました')] },
    { id: 's3', notes: [n(4, '山田 太郎', '略語の読み方も載せると親切です', at('docs/用語集.md', 5), true)] },
  ];
}

/** ツアー用：GitLab のフォルダ比較の結果（release/1.0 ⇔ develop の docs。消えたフォルダ・増えたファイル・同一のフォルダ） */
export function sampleFolderResult(): FolderCompareResult {
  const meta = { size: 0, modified: 0 };
  const row = (relPath: string, status: EntryStatus, isDir = false): FolderEntry => {
    const name = relPath.slice(relPath.lastIndexOf('/') + 1);
    return { relPath, name, folder: relPath.slice(0, Math.max(0, relPath.lastIndexOf('/'))), ext: isDir ? '' : (name.split('.').pop() ?? ''), isDir, status, left: status === 'rightOnly' ? null : meta, right: status === 'leftOnly' ? null : meta, message: null };
  };
  const entries = [row('製品仕様書.md', 'different'), row('廃止', 'leftOnly', true), row('廃止/旧手順.md', 'leftOnly'), row('廃止/旧様式.md', 'leftOnly'), row('旧資料.md', 'leftOnly'), row('用語集.md', 'rightOnly'), row('画像', 'identical', true), row('画像/構成図.png', 'identical'), row('README.md', 'identical')];
  const n = (s: EntryStatus) => entries.filter((e) => e.status === s).length;
  const root = (s: string) => `gitlab:${s}:${SAMPLE_PROJECT}:docs`;
  return {
    leftRoot: root(SAMPLE_FILE_HISTORY[2].id),
    rightRoot: root(SAMPLE_FILE_HISTORY[0].id),
    entries,
    summary: { identical: n('identical'), different: n('different'), leftOnly: n('leftOnly'), rightOnly: n('rightOnly'), errors: 0 },
    complete: true,
  };
}
