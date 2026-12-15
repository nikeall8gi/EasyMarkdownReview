// Rust 側の構造体と対応する型定義

export type LaunchKind = 'none' | 'preview' | 'compare' | 'folderCompare' | 'openFolder' | 'waitRight';

export interface LaunchRequest {
  kind: LaunchKind;
  paths: string[];
}

export interface TextDoc {
  path: string;
  name: string;
  text: string;
  encoding: string;
  bom: boolean;
  eol: string;
  size: number;
  modified: number;
  readonly: boolean;
  binary: boolean;
}

export interface DirEntryInfo {
  name: string;
  path: string;
  isDir: boolean;
  isMarkdown: boolean;
  size: number;
  modified: number;
}

export type EntryStatus = 'identical' | 'different' | 'leftOnly' | 'rightOnly' | 'error';

export interface EntryMeta {
  size: number;
  modified: number;
}

export interface FolderEntry {
  relPath: string;
  name: string;
  folder: string;
  ext: string;
  isDir: boolean;
  status: EntryStatus;
  left: EntryMeta | null;
  right: EntryMeta | null;
  message: string | null;
}

export interface FolderCompareResult {
  leftRoot: string;
  rightRoot: string;
  entries: FolderEntry[];
  summary: { identical: number; different: number; leftOnly: number; rightOnly: number; errors: number };
  /** 片側にしか無いフォルダの中のファイルまで、すべて entries に入っているか */
  complete?: boolean;
  /** 中に表示する項目の無いフォルダ（［空フォルダの表示］を選んだときだけ一覧に足す） */
  empty?: FolderEntry[];
}

export interface FolderCompareOptions {
  markdownOnly: boolean;
  ignoreEol: boolean;
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
  recursive: boolean;
  /** 比較するファイルの拡張子（空なら markdownOnly に従う） */
  extensions?: string[];
}

export interface IntegrationStatus {
  contextMenu: boolean;
  startMenu: boolean;
  desktop: boolean;
  taskbar: boolean;
  exePath: string;
}

export interface NetworkStatus {
  /** アプリ内蔵の通信機能の範囲（GitLab 連携のみ） */
  httpClient: string;
  automaticNetworkAccess: boolean;
  approvalRequired: boolean;
  cspConnectSrc: string;
}

export interface AppInfo {
  appVersion: string;
  tauriVersion: string;
  webviewVersion: string;
  os: string;
  dataDir: string;
  exePath: string;
  /** エラーログのファイル */
  logFile: string;
  /** PC のメモリ（GB。不明なら 0） */
  memoryGb: number;
  /** 大容量モードを使えるか（メモリ 16GB 以上） */
  largeMemoryAvailable: boolean;
  /** いま大容量モードで動いているか */
  largeMemory: boolean;
  /** PC の論理 CPU の数（設定「使用 Core」の上限） */
  cpuCount: number;
}

export type Side = 'left' | 'right' | 'single';

export interface ReviewComment {
  id: string;
  side: Side;
  path: string;
  fileName: string;
  lineStart: number;
  lineEnd: number;
  quote: string;
  categoryId: string;
  categoryName: string;
  author: string;
  body: string;
  createdAt: string;
  updatedAt?: string;
  status: 'open' | 'done';
  origin: 'text' | 'preview';
  /** 対応内容（修正した内容・回答など。任意） */
  response?: string;
  /** 対応内容を書いた人と日時 */
  respondedBy?: string;
  respondedAt?: string;
  /** 過去の書き出し（レビュー md）から取り込んだときの元ファイル名 */
  importedFrom?: string;
  /** 取り込み元でのコメント ID（同じ指摘を二重に取り込まないため） */
  sourceId?: string;
}

export interface ReviewData {
  key?: string;
  version: 1;
  comments: ReviewComment[];
}

/** コメント追加の起点（どこを指摘しているか） */
export interface CommentAnchor {
  side: Side;
  lineStart: number;
  lineEnd: number;
  quote: string;
  origin: 'text' | 'preview';
}

// ---- GitLab 連携
export interface GitLabStatus {
  url: string;
  configured: boolean;
  approved: boolean;
  tokenSaved: boolean;
  loggedIn: boolean;
  loginUser: string;
  error: string;
}

export interface GitLabProject {
  id: number;
  name: string;
  pathWithNamespace: string;
  defaultBranch: string | null;
  webUrl: string;
}

export interface GitLabBranch {
  name: string;
  default: boolean;
  /** ブランチの先頭のコミット */
  commit?: { id: string } | null;
}

export interface GitLabTreeItem {
  name: string;
  path: string;
  /** tree = フォルダ / blob = ファイル */
  kind: 'tree' | 'blob';
  id?: string;
}

export interface GitLabCommit {
  id: string;
  shortId: string;
  title: string;
  authorName: string;
  committedDate: string;
  /** 親コミット（ブランチの流れの図の線） */
  parentIds?: string[];
}

export interface GitLabMergeRequest {
  iid: number;
  title: string;
  state: string;
  sourceBranch: string;
  targetBranch: string;
  author: { name: string; username: string };
  /** 作成日時（古い GitLab や模擬データでは空のことがある） */
  createdAt?: string;
  updatedAt: string;
  /** マージした日時（マージ済みのときだけ） */
  mergedAt?: string | null;
  webUrl: string;
  /** 変更ファイルの数（GitLab の差分の上限を超えると "1000+"） */
  changesCount?: string | null;
  /** コメントの数（一覧の応答に入っている。古い GitLab では無いことがある） */
  userNotesCount?: number | null;
}

export interface GitLabMrChange {
  oldPath: string;
  newPath: string;
  newFile: boolean;
  renamedFile: boolean;
  deletedFile: boolean;
}

/** 差分の行に付いたコメントの位置 */
export interface GitLabNotePosition {
  oldPath: string | null;
  newPath: string | null;
  oldLine: number | null;
  newLine: number | null;
  /** コメントを付けたときの MR の最新のコミット */
  headSha: string | null;
}

export interface GitLabMrNote {
  id: number;
  body: string;
  author: { name: string; username: string };
  createdAt: string;
  updatedAt: string;
  resolvable: boolean;
  resolved: boolean;
  position: GitLabNotePosition | null;
}

/** MR のスレッド（最初のコメントと返信） */
export interface GitLabMrThread {
  id: string;
  notes: GitLabMrNote[];
}

/** 先読みの結果 */
export interface GitLabPrefetch {
  /** 中身のあるファイルの数 */
  total: number;
  /** 前から手元にあった数 */
  had: number;
  /** 今回受け取った数 */
  fetched: number;
  /** 途中で止まったときの理由 */
  error: string | null;
  /** Git を使えず、先読みしなかった */
  unused: boolean;
}

export interface GitLabMrDetail {
  mr: GitLabMergeRequest;
  baseSha: string;
  headSha: string;
  changes: GitLabMrChange[];
}

/** フォルダの中の全文検索の条件（Rust の search::SearchOptions） */
export interface SearchOptions {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
  markdownOnly: boolean;
  /** 探すファイルの拡張子（空なら markdownOnly に従う） */
  extensions: string[];
  recursive: boolean;
}

/** 一致した 1 か所（col・len は行の中の位置。pre・post は前後を短く切った文） */
export interface SearchHit {
  line: number;
  col: number;
  len: number;
  pre: string;
  hit: string;
  post: string;
}

export interface SearchFile {
  relPath: string;
  path: string;
  /** このファイルで一致した数（hits に入れなかった分も数える） */
  count: number;
  hits: SearchHit[];
}

export interface SearchResult {
  root: string;
  files: SearchFile[];
  scanned: number;
  total: number;
  /** 上限に達して、途中で探すのをやめた */
  truncated: boolean;
  /** 大きすぎる・バイナリ・読めないために飛ばしたファイルの数 */
  skipped: number;
}
