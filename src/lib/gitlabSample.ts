/**
 * はじめてのツアー・使い方で見せる GitLab 画面のサンプル（メモリ上だけ。通信しない）。
 * GitLab に接続していなくても「読み込めたらどう見えるか」を、実際の画面で示すために使う。
 * ブランチは git-flow（main・develop・feature・release・hotfix）の形にしている。
 * 画面の言語が日本語なら日本語、それ以外は英語の名前にする（setGitlabSampleLang で切り替え）
 */
import type { EntryStatus, FolderCompareResult, FolderEntry, GitLabCommit, GitLabMergeRequest, GitLabMrDetail, GitLabMrThread, GitLabTreeItem } from './types';
import { i18n } from './i18n.svelte';

/** 言語ごとの名前（ファイル・コミット・作成者・ブランチ・コメント） */
const WORDS = {
  ja: {
    project: 'sample/製品資料',
    file: 'docs/製品仕様書.md',
    design: 'docs/画面設計',
    designFiles: ['画面一覧.md', '画面図.png'],
    ops: 'docs/運用手順.md',
    people: ['佐藤 花子', '鈴木 一郎', '田中 次郎', '山田 太郎'],
    glossaryBranch: 'feature/用語集',
    designBranch: 'feature/画面設計',
    listBranch: 'feature/画面一覧',
    titles: ['初版を作成', '開発用のブランチを作成', '画面設計の章を追加', '画面図を差し替え', '画面設計をマージ', '1.0 のリリース準備', '誤字を修正', '1.0 をリリース', 'release/1.0 を取り込み', '動作環境の記載を修正', '1.0.1 をリリース', 'hotfix/1.0.1 を取り込み', '用語集を追加', '用語を追記'],
    mrs: ['用語集を追加', '画面一覧の見直し'],
    glossary: 'docs/用語集.md',
    oldTerms: 'docs/旧用語.md',
    notes: ['全体として問題ありません。用語の表記だけ確認をお願いします', '「推奨」と「必須」の違いを書いてください', '表に「必須」の列を足しました', '略語の読み方も載せると親切です'],
    folder: ['製品仕様書.md', '廃止', '旧手順.md', '旧様式.md', '旧資料.md', '用語集.md', '画像', '構成図.png'],
  },
  en: {
    project: 'sample/product-docs',
    file: 'docs/product_spec.md',
    design: 'docs/screen-design',
    designFiles: ['screen-list.md', 'screen.png'],
    ops: 'docs/operations.md',
    people: ['Hanako Sato', 'Ichiro Suzuki', 'Jiro Tanaka', 'Taro Yamada'],
    glossaryBranch: 'feature/glossary',
    designBranch: 'feature/screen-design',
    listBranch: 'feature/screen-list',
    titles: ['Create the first version', 'Create the development branch', 'Add the screen design chapter', 'Replace the screen diagram', 'Merge screen design', 'Prepare release 1.0', 'Fix typos', 'Release 1.0', 'Merge release/1.0', 'Fix the requirements section', 'Release 1.0.1', 'Merge hotfix/1.0.1', 'Add a glossary', 'Add terms'],
    mrs: ['Add a glossary', 'Review the screen list'],
    glossary: 'docs/glossary.md',
    oldTerms: 'docs/old_terms.md',
    notes: ['Looks good overall. Please just check how the terms are written', 'Please describe the difference between “recommended” and “required”', 'Added a “Required” column to the table', 'Adding how to read the abbreviations would help'],
    folder: ['product_spec.md', 'retired', 'old_procedure.md', 'old_form.md', 'old_doc.md', 'glossary.md', 'images', 'architecture.png'],
  },
};
let W = WORDS.ja;

const sha = (n: number) => (n.toString(16).padStart(2, '0') + 'c0ffee5a').repeat(4).slice(0, 40);
const day = (d: number, h = 10) => `2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00+09:00`;
const c = (n: number, author: number, d: number, parents: number[]): GitLabCommit => ({
  id: sha(n),
  shortId: sha(n).slice(0, 8),
  title: W.titles[n - 1],
  authorName: W.people[author],
  committedDate: day(d),
  parentIds: parents.map(sha),
});
const item = (path: string, kind: 'tree' | 'blob'): GitLabTreeItem => ({ name: path.split('/').pop()!, path, kind });
const mr = (iid: number, title: string, src: string, dst: string, d: number, state = 'opened'): GitLabMergeRequest => ({
  iid,
  title,
  state,
  sourceBranch: src,
  targetBranch: dst,
  author: { name: W.people[0], username: 'sato' },
  createdAt: day(d - 2, 9),
  updatedAt: day(d, 15),
  webUrl: '',
});

export let SAMPLE_PROJECT = '';
export let SAMPLE_FILE = '';
/** すべてのブランチのコミット（新しい順） */
export let SAMPLE_COMMITS: GitLabCommit[] = [];
/** ブランチの先頭 */
export let SAMPLE_HEADS: Record<string, string[]> = {};
/** main ブランチで、SAMPLE_FILE を変更したコミット */
export let SAMPLE_FILE_HISTORY: GitLabCommit[] = [];
export let SAMPLE_TREE: Record<string, GitLabTreeItem[]> = {};
export let SAMPLE_MRS: GitLabMergeRequest[] = [];
export let SAMPLE_MR_DETAIL: GitLabMrDetail = null as unknown as GitLabMrDetail;

/** サンプルの言語を合わせる（日本語以外は英語） */
export function setGitlabSampleLang(lang: string) {
  W = lang === 'ja' ? WORDS.ja : WORDS.en;
  SAMPLE_PROJECT = W.project;
  SAMPLE_FILE = W.file;
  SAMPLE_COMMITS = [
    c(14, 0, 20, [13]),
    c(13, 0, 19, [12]),
    c(12, 1, 18, [9, 10]),
    c(11, 1, 17, [8, 10]),
    c(10, 2, 16, [8]),
    c(9, 1, 14, [5, 7]),
    c(8, 1, 13, [1, 7]),
    c(7, 2, 12, [6]),
    c(6, 1, 11, [5]),
    c(5, 1, 9, [2, 4]),
    c(4, 0, 7, [3]),
    c(3, 0, 5, [2]),
    c(2, 1, 3, [1]),
    c(1, 1, 1, []),
  ];
  SAMPLE_HEADS = {
    [sha(14)]: [W.glossaryBranch],
    [sha(12)]: ['develop'],
    [sha(11)]: ['main'],
    [sha(10)]: ['hotfix/1.0.1'],
    [sha(7)]: ['release/1.0'],
    [sha(4)]: [W.designBranch],
  };
  SAMPLE_FILE_HISTORY = SAMPLE_COMMITS.filter((x) => [10, 7, 4, 3, 1].some((n) => sha(n) === x.id));
  SAMPLE_TREE = {
    '': [item('docs', 'tree'), item('README.md', 'blob')],
    docs: [item(W.design, 'tree'), item(W.ops, 'blob'), item(W.file, 'blob')],
    [W.design]: W.designFiles.map((n) => item(`${W.design}/${n}`, 'blob')),
  };
  SAMPLE_MRS = [mr(12, W.mrs[0], W.glossaryBranch, 'develop', 20), mr(10, W.mrs[1], W.listBranch, 'develop', 15)];
  SAMPLE_MR_DETAIL = {
    mr: SAMPLE_MRS[0],
    baseSha: sha(12),
    headSha: sha(14),
    changes: [
      { oldPath: W.glossary, newPath: W.glossary, newFile: true, deletedFile: false, renamedFile: false },
      { oldPath: W.file, newPath: W.file, newFile: false, deletedFile: false, renamedFile: false },
      { oldPath: W.oldTerms, newPath: W.oldTerms, newFile: false, deletedFile: true, renamedFile: false },
      { oldPath: `${W.design}/${W.designFiles[1]}`, newPath: `${W.design}/${W.designFiles[1]}`, newFile: false, deletedFile: false, renamedFile: false },
    ],
  };
}
setGitlabSampleLang(i18n.lang);

/** ツアー用：MR のコメント（行のもの・解決済み・MR 全体） */
export function sampleMrThreads(): GitLabMrThread[] {
  const at = (path: string, newLine: number) => ({ oldPath: path, newPath: path, oldLine: null, newLine, headSha: SAMPLE_MR_DETAIL.headSha });
  const n = (id: number, name: string, body: string, position: ReturnType<typeof at> | null = null, resolved = false) => ({ id, body, author: { name, username: '' }, createdAt: '2026-12-02T10:00:00+09:00', updatedAt: '2026-12-02T10:00:00+09:00', resolvable: !!position, resolved, position });
  return [
    { id: 's1', notes: [n(1, W.people[1], W.notes[0])] },
    { id: 's2', notes: [n(2, W.people[1], W.notes[1], at(W.file, 12)), n(3, W.people[0], W.notes[2])] },
    { id: 's3', notes: [n(4, W.people[3], W.notes[3], at(W.glossary, 5), true)] },
  ];
}

/** ツアー用：GitLab のフォルダ比較の結果（release/1.0 ⇔ develop の docs。消えたフォルダ・増えたファイル・同一のフォルダ） */
export function sampleFolderResult(): FolderCompareResult {
  const meta = { size: 0, modified: 0 };
  const row = (relPath: string, status: EntryStatus, isDir = false): FolderEntry => {
    const name = relPath.slice(relPath.lastIndexOf('/') + 1);
    return { relPath, name, folder: relPath.slice(0, Math.max(0, relPath.lastIndexOf('/'))), ext: isDir ? '' : (name.split('.').pop() ?? ''), isDir, status, left: status === 'rightOnly' ? null : meta, right: status === 'leftOnly' ? null : meta, message: null };
  };
  const [spec, retired, oldProc, oldForm, oldDoc, glossary, images, arch] = W.folder;
  const entries = [row(spec, 'different'), row(retired, 'leftOnly', true), row(`${retired}/${oldProc}`, 'leftOnly'), row(`${retired}/${oldForm}`, 'leftOnly'), row(oldDoc, 'leftOnly'), row(glossary, 'rightOnly'), row(images, 'identical', true), row(`${images}/${arch}`, 'identical'), row('README.md', 'identical')];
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

/** ツアー用：MR の変更ファイルごとの、最後に変えたコミット（「用語集を追加」「用語を追記」） */
export function sampleMrNotes(): Map<string, GitLabCommit> {
  const [last, first] = [SAMPLE_COMMITS[0], SAMPLE_COMMITS[1]];
  return new Map(SAMPLE_MR_DETAIL.changes.map((ch, i) => [ch.deletedFile ? ch.oldPath : ch.newPath, i % 2 ? first : last]));
}

/** ツアー用：プレビューの見本（GitLabView の loadPrev の文）の、新しい側の行ごとのコミット */
export function sampleMrBlame(md: boolean, newFile: boolean): { commits: GitLabCommit[]; lines: number[] } {
  const commits = [SAMPLE_COMMITS[0], SAMPLE_COMMITS[1]];
  if (newFile) return { commits, lines: md ? [1, 1, 0] : [1, 0, 1] };
  return { commits, lines: md ? [-1, -1, 0] : [1, 0, -1] };
}

/** ツアー用：プレビューの見本の、古い側の行ごとのコミット（範囲より前のコミット） */
export function sampleMrBlameOld(): { commits: GitLabCommit[]; lines: number[] } {
  const commits = [SAMPLE_COMMITS[SAMPLE_COMMITS.length - 1]];
  return { commits, lines: [0, 0, 0] };
}
