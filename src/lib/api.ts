/**
 * Rust 側コマンドの呼び出し窓口。
 * 開発時にブラウザ単体で UI を確認できるよう、Tauri 外ではモックへ切り替える（本番ビルドには含めない）。
 */
import { invoke as tauriInvoke, convertFileSrc, Channel } from '@tauri-apps/api/core';
import type { LoadProgress } from './progress';
import type {
  AppInfo,
  DirEntryInfo,
  FolderCompareOptions,
  FolderCompareResult,
  FolderEntry,
  GitLabBranch,
  GitLabCommit,
  GitLabMergeRequest,
  GitLabMrDetail,
  GitLabPrefetch,
  GitLabMrThread,
  GitLabProject,
  GitLabStatus,
  GitLabTreeItem,
  IntegrationStatus,
  LaunchRequest,
  NetworkStatus,
  ReviewComment,
  ReviewData,
  SearchOptions,
  SearchResult,
  TextDoc,
} from './types';

import { tl, trMessage } from './i18n.svelte';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    if (isTauri) return await tauriInvoke<T>(cmd, args);
    if (import.meta.env.DEV) {
      const m = await import('./devmock');
      return (await m.mockInvoke(cmd, args)) as T;
    }
  } catch (e) {
    // Rust から届く日本語のエラーを画面の言語に訳す
    throw typeof e === 'string' ? trMessage(e) : e;
  }
  throw new Error(tl('Tauri 環境ではありません'));
}

/** 進み具合を受け取る窓口（Tauri の Channel。開発用の模擬では onmessage を直接呼ぶ） */
function progressChannel(on?: (p: LoadProgress) => void): unknown {
  if (isTauri) {
    const ch = new Channel<LoadProgress>();
    ch.onmessage = (p) => on?.(p);
    return ch;
  }
  return { onmessage: (p: LoadProgress) => on?.(p) };
}

/** Git で受け取ったデータ（used は最後に使った時刻） */
export interface ServerData {
  id: string;
  project: string;
  bytes: number;
  used: number;
}

export const api = {
  takeLaunchRequest: () => invoke<LaunchRequest | null>('take_launch_request'),
  readTextFile: (path: string) => invoke<TextDoc>('read_text_file', { path }),
  writeTextFile: (path: string, text: string, encoding: string, bom: boolean, eol: string) =>
    invoke<number>('write_text_file', { path, text, encoding, bom, eol }),
  listDir: (path: string, showAll: boolean) => invoke<DirEntryInfo[]>('list_dir', { path, showAll }),
  pathKind: (path: string) => invoke<'dir' | 'file' | 'none'>('path_kind', { path }),
  /** ファイルの更新日時（ミリ秒。無ければ 0） */
  fileModified: (path: string) => invoke<number>('file_modified', { path }),
  compareFolders: (left: string, right: string, options: FolderCompareOptions, op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<FolderCompareResult>('compare_folders', { left, right, options, op, onProgress: progressChannel(onProgress) }),
  /** フォルダの中を全文検索する（PC の中を読むだけ。op で中止できる：gitlabCancel(op)） */
  searchFolder: (root: string, options: SearchOptions, op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<SearchResult>('search_folder', { root, options, op, onProgress: progressChannel(onProgress) }),
  pickPaths: (folder: boolean, multiple: boolean, title?: string, kind?: 'csv' | 'json') => invoke<string[]>('pick_paths', { folder, multiple, title, kind }),
  /** 用語集（CSV）の中身。プレビューの画像の許可は広げない */
  readGlossary: (path: string) => invoke<string>('read_glossary', { path }),
  loadSettings: () => invoke<Record<string, unknown>>('load_settings'),
  /** 変えた項目だけを保存する（ほかのウィンドウで変えた項目は消さない）。保存後の設定を返す */
  updateSettings: (patch: Record<string, unknown>, base?: Record<string, unknown>) => invoke<Record<string, unknown>>('update_settings', { patch, base }),
  /** 壊れていて読めなかった保存ファイルの知らせ */
  takeStoreWarnings: () => invoke<string[]>('take_store_warnings'),
  defaultUserName: () => invoke<string>('default_user_name'),
  loadReview: (key: string) => invoke<Partial<ReviewData>>('load_review', { key }),
  listReviews: () => invoke<Partial<ReviewData>[]>('list_reviews'),
  /** コメントの変更（足した・変えたもの、消したもの）だけを保存する。保存後の一覧（ほかのウィンドウの分も入る）を返す */
  mergeReview: (key: string, upserts: ReviewComment[], deletes: string[]) => invoke<ReviewComment[]>('merge_review', { key, upserts, deletes }),
  exportMarkdown: (defaultName: string, content: string, defaultDir: string | null = null) => invoke<string | null>('export_markdown', { defaultName, content, defaultDir }),
  /** CSV を保存する（保存先は Rust 側のダイアログで選ぶ。キャンセルなら null） */
  exportCsv: (defaultName: string, content: string, title: string | null = null) => invoke<string | null>('export_csv', { defaultName, content, title }),
  /** 差分（patch）を保存する。parts はそれぞれの文字コードでバイトにしてつなぐ（保存先は Rust 側のダイアログで選ぶ。キャンセルなら null） */
  /** 文書を名前を付けて保存する（文字コード・BOM・改行を指定。キャンセルなら null） */
  saveTextAs: (defaultName: string, text: string, encoding: string, bom: boolean, eol: string, defaultDir: string | null = null) =>
    invoke<string | null>('save_text_as', { defaultName, text, encoding, bom, eol, defaultDir }),
  exportPatch: (defaultName: string, parts: { text: string; encoding: string }[]) => invoke<string | null>('export_patch', { defaultName, parts }),
  /** ファイルの中身（バイトのまま） */
  readFileBytes: async (path: string) => new Uint8Array(await invoke<ArrayBuffer>('read_file_bytes', { path })),
  /** 文字列をその文字コードのバイトにする（改行はそのまま） */
  encodeText: async (text: string, encoding: string, bom: boolean) => new Uint8Array(await invoke<ArrayBuffer>('encode_text', { text, encoding, bom })),
  getSelectedLeft: () => invoke<string | null>('get_selected_left'),
  setSelectedLeft: (path: string | null) => invoke<void>('set_selected_left', { path }),
  openExternal: (url: string) => invoke<boolean>('open_external', { url }),
  networkStatus: () => invoke<NetworkStatus>('network_status'),
  revealInExplorer: (path: string) => invoke<void>('reveal_in_explorer', { path }),
  /** あとから足した言語の定義（言語の定義フォルダの *.json） */
  userLanguages: () => invoke<{ file: string; text: string }[]>('user_languages'),
  /** 色分けの言語の定義フォルダを作って開く。フォルダのパスを返す */
  openSyntaxDir: () => invoke<string>('open_syntax_dir'),
  integrationStatus: () => invoke<IntegrationStatus>('integration_status'),
  setContextMenu: (enabled: boolean) => invoke<IntegrationStatus>('set_context_menu', { enabled }),
  setStartMenu: (enabled: boolean) => invoke<IntegrationStatus>('set_start_menu', { enabled }),
  setDesktopShortcut: (enabled: boolean) => invoke<IntegrationStatus>('set_desktop_shortcut', { enabled }),
  pinTaskbar: () => invoke<'pinned' | 'manual'>('pin_taskbar'),
  appInfo: () => invoke<AppInfo>('app_info'),
  /** エラーログ（PC 内のファイル）に書く */
  writeLog: (source: string, message: string) => invoke<void>('write_log', { source, message: message.slice(0, 4000) }),
  /** エラーログのフォルダ、またはログファイルを開く */
  openLog: (target: 'folder' | 'file') => invoke<void>('open_log', { target }),
  /** PC に追加した言語パック（JSON）をすべて読む */
  listLanguagePacks: () => invoke<unknown[]>('list_language_packs'),
  /** 選んだ JSON を確かめて言語パックとして追加する */
  addLanguagePack: (path: string) => invoke<unknown>('add_language_pack', { path }),
  saveLanguageTemplate: (content: string, title: string) => invoke<string | null>('save_language_template', { content, title }),
  openLanguagesDir: () => invoke<void>('open_languages_dir'),
  /** Rust が自分で出すダイアログの言語を合わせる */
  setUiLanguage: (code: string) => invoke<void>('set_ui_language', { code }),
  openPopupPreview: () => invoke<void>('open_popup_preview'),
  closePopupPreview: () => invoke<void>('close_popup_preview'),
  // ---- GitLab 連携（接続先は設定の gitlabUrl。初回の通信前に Rust 側で承認ダイアログを表示）
  gitlabStatus: () => invoke<GitLabStatus>('gitlab_status'),
  gitlabSaveToken: (token: string) => invoke<GitLabStatus>('gitlab_save_token', { token }),
  gitlabDeleteToken: () => invoke<GitLabStatus>('gitlab_delete_token'),
  gitlabLogin: (username: string, password: string, clientId: string, clientSecret: string) =>
    invoke<GitLabStatus>('gitlab_login', { username, password, clientId, clientSecret }),
  gitlabLogout: () => invoke<GitLabStatus>('gitlab_logout'),
  gitlabCheck: () => invoke<{ version: string; username: string; name: string }>('gitlab_check'),
  /** 参加しているプロジェクト（最近動きのあった順に 100 件まで。要求は 1 回） */
  gitlabProjects: (search: string) => invoke<{ projects: GitLabProject[]; hasMore: boolean }>('gitlab_projects', { search }),
  gitlabProject: (project: string) => invoke<GitLabProject>('gitlab_project', { project }),
  gitlabBranches: (project: string, search: string) => invoke<GitLabBranch[]>('gitlab_branches', { project, search }),
  gitlabTree: (project: string, gitRef: string, path: string) => invoke<GitLabTreeItem[]>('gitlab_tree', { project, gitRef, path }),
  gitlabResolve: (project: string, gitRef: string) => invoke<GitLabCommit>('gitlab_resolve', { project, gitRef }),
  /** base：このブランチに入っていないコミットだけ（［このブランチのみ］。null なら絞り込まない） */
  gitlabFileCommits: (project: string, gitRef: string, path: string, page: number, base: string | null) =>
    invoke<{ commits: GitLabCommit[]; hasMore: boolean }>('gitlab_file_commits', { project, gitRef, path, page, base }),
  gitlabAllCommits: (project: string, page: number) =>
    invoke<{ commits: GitLabCommit[]; hasMore: boolean }>('gitlab_all_commits', { project, page }),
  /** 範囲（from..to）のコミットと、ファイルごとの最後のコミット（files：[パス, commits の番号]）。Git が使えなければ null */
  gitlabRangeLog: (project: string, from: string, to: string) =>
    invoke<{ commits: GitLabCommit[]; files: [string, number][] } | null>('gitlab_range_log', { project, from, to }),
  /** to の版のファイルの、行ごとの「範囲の中で最後に変えたコミット」（lines は commits の番号。範囲より前からある行は -1）。Git が使えなければ null */
  gitlabBlame: (project: string, from: string, to: string, path: string, oldPath: string | null) =>
    invoke<{ commits: GitLabCommit[]; lines: number[] } | null>('gitlab_blame', { project, from, to, path, oldPath }),
  /** from の版のファイルの行ごとの、from から過去 depth コミットの中で最後に変えたコミット（比較の左に出す） */
  gitlabBlameOld: (project: string, from: string, path: string, depth: number) => invoke<{ commits: GitLabCommit[]; lines: number[] } | null>('gitlab_blame_old', { project, from, path, depth }),
  gitlabReadFile: (project: string, sha: string, path: string) => invoke<TextDoc>('gitlab_read_file', { project, sha, path }),
  /** 複数のファイル（比較の左右など）をまとめて取得する。Git ならまとめて 1〜2 回の受け取りで済む */
  /** localOnly：手元（Git の保存先）にある中身だけを読み、無ければ取りに行かずに失敗する */
  gitlabReadFiles: (project: string, items: [sha: string, path: string][], localOnly = false) => invoke<TextDoc[]>('gitlab_read_files', { project, items, localOnly }),
  /** ファイルの中身を、手元に無いものだけ並びの順に先読みする（Git を使えるときだけ。op で中止できる） */
  gitlabPrefetchFiles: (project: string, items: [sha: string, path: string][], op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<GitLabPrefetch>('gitlab_prefetch_files', { project, items, op, onProgress: progressChannel(onProgress) }),
  /** MR の変更ファイルの行ごとのコミットに要る中身を先読みする（files：[新しい側のパス, 古い側のパス]。depth：左をさかのぼる数。進み具合の items は files の番号） */
  gitlabPrefetchNotes: (project: string, from: string, to: string, files: [newPath: string | null, oldPath: string | null][], depth: number, op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<GitLabPrefetch>('gitlab_prefetch_notes', { project, from, to, files, depth, op, onProgress: progressChannel(onProgress) }),
  gitlabMergeRequests: (project: string, state: string, search: string) =>
    invoke<GitLabMergeRequest[]>('gitlab_merge_requests', { project, state, search }),
  /** op：中止に使う取得の番号（gitlabJob.ts の newOp） */
  gitlabMergeRequest: (project: string, iid: number, op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<GitLabMrDetail>('gitlab_merge_request', { project, iid, op, onProgress: progressChannel(onProgress) }),
  /** MR のコメント（スレッドごと。読み取りだけ） */
  gitlabMrDiscussions: (project: string, iid: number) => invoke<GitLabMrThread[]>('gitlab_mr_discussions', { project, iid }),
  /** マージリクエストの GitLab の画面を既定のブラウザーで開く（承認済みの GitLab だけ。アプリ自身は通信しない） */
  gitlabOpenMr: (project: string, iid: number) => invoke<void>('gitlab_open_mr', { project, iid }),
  /** ある版のファイルの一覧（サブフォルダまで。パスだけ） */
  gitlabFiles: (project: string, gitRef: string, op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<string[]>('gitlab_files', { project, gitRef, op, onProgress: progressChannel(onProgress) }),
  /** 番号 op の進み具合つきの取得を中止する（ほかの取得には影響しない） */
  gitlabCancel: (op: number) => invoke<void>('gitlab_cancel', { op }),
  /** PC に保存した GitLab の一覧（キャッシュ）の大きさ・件数 */
  gitlabCacheInfo: () => invoke<{ bytes: number; files: number; enabled: boolean; maxBytes: number }>('gitlab_cache_info'),
  /** PC に保存した GitLab の一覧をすべて消す（戻り値は消した大きさ） */
  gitlabCacheClear: () => invoke<number>('gitlab_cache_clear'),
  /** Git が入っているか。retry：使えなかった記録を消して、次の比較でもう一度試す */
  gitlabGitStatus: (retry: boolean) => invoke<{ installed: boolean; usable: boolean; version: string; lastError: string }>('gitlab_git_status', { retry }),
  /** Git で受け取って PC に残しているデータ（プロジェクトごと） */
  gitlabServerData: () => invoke<ServerData[]>('gitlab_server_data'),
  /** Git で受け取ったデータを消す（id が null ならすべて。戻り値は消した大きさ） */
  gitlabServerDataDelete: (id: string | null) => invoke<number>('gitlab_server_data_delete', { id }),
  /** 2 つの版の同じフォルダを比べる（path が空ならリポジトリ全体） */
  /** rightPath：右は別のフォルダと比べる（左右個別指定。null なら左と同じフォルダ） */
  gitlabCompareFolders: (project: string, leftRef: string, rightRef: string, path: string, rightPath: string | null, options: FolderCompareOptions, op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<FolderCompareResult>('gitlab_compare_folders', { project, leftRef, rightRef, path, rightPath, options, op, onProgress: progressChannel(onProgress) }),
  /** 片側にしか無いフォルダ（base からの相対パス rel）の中のファイル。left なら「左のみ」として返す */
  gitlabFolderFiles: (project: string, sha: string, base: string, rel: string, left: boolean, options: FolderCompareOptions, op: number, onProgress?: (p: LoadProgress) => void) =>
    invoke<FolderEntry[]>('gitlab_folder_files', { project, sha, base, rel, left, options, op, onProgress: progressChannel(onProgress) }),
};

/** GitLab 上のファイルを表す画面用のパス（Rust の gitlab::api::doc_path と同じ形式） */
export const NULL_SHA = '0000000000000000000000000000000000000000';
export function gitlabDocPath(project: string, sha: string, filePath: string): string {
  return `gitlab:${sha}:${project}:${filePath}`;
}
export function parseGitlabDocPath(path: string): { sha: string; project: string; filePath: string } | null {
  const m = /^gitlab:([0-9a-f]{7,64}):([^:]+):(.+)$/.exec(path);
  return m ? { sha: m[1], project: m[2], filePath: m[3] } : null;
}
export const isGitlabPath = (path: string | null | undefined) => !!path && path.startsWith('gitlab:');

/** ツアー用サンプル資料（メモリ上だけの文書。ファイルの読み書き・コメントの保存をしない） */
export const TOUR_PREFIX = 'tour-sample:';
export const isTourPath = (path: string | null | undefined) => !!path && path.startsWith(TOUR_PREFIX);
/** PC 上のファイルではない文書（GitLab のファイル・ツアー用サンプル） */
export const isVirtualPath = (path: string | null | undefined) => isGitlabPath(path) || isTourPath(path);

/** 一覧などに出す短い名前（GitLab のファイルは「ファイル名@短いハッシュ」） */
export function shortName(path: string): string {
  const g = parseGitlabDocPath(path);
  return g ? `${basename(g.filePath)}@${g.sha.slice(0, 8)}` : basename(path);
}

/** 表示用：「プロジェクト@短いハッシュ:パス」 */
export function displayPath(path: string): string {
  if (isTourPath(path)) return tl('ツアー用サンプル：{name}', { name: path.slice(TOUR_PREFIX.length) });
  const g = parseGitlabDocPath(path);
  if (!g) return path;
  return g.sha === NULL_SHA ? tl('{project}:{filePath}（なし）', { project: g.project, filePath: g.filePath }) : `${g.project}@${g.sha.slice(0, 8)}:${g.filePath}`;
}

/** ローカル画像を WebView で表示するための URL（asset プロトコル。外部通信ではない） */
export function localFileUrl(path: string): string {
  if (isTauri) return convertFileSrc(path);
  return `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="60"><rect width="160" height="60" fill="#ddd"/><text x="10" y="35" font-size="12">local image</text></svg>')}`;
}

export function dirname(path: string): string {
  const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return i >= 0 ? path.slice(0, i) : '';
}

export function basename(path: string): string {
  const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return i >= 0 ? path.slice(i + 1) : path;
}

/**
 * UNC パス（\\server\share\…）なら「\\server\share」を小文字で返す。UNC でなければ null。
 * \\?\ や \\.\ で始まるデバイス パスは、どこへつながるか分からないので '?' を返す
 */
export function uncShare(path: string): string | null {
  const p = path.replace(/\//g, '\\');
  if (!p.startsWith('\\\\')) return null;
  if (/^\\\\[?.]\\/.test(p)) return '?';
  const m = /^\\\\([^\\]+)\\([^\\]+)/.exec(p);
  return m ? `\\\\${m[1]}\\${m[2]}`.toLowerCase() : '?';
}

/**
 * 文書のフォルダ（baseDir）から見て、そのパスを読みに行ってよいか。
 * UNC パスは Windows がそのサーバーへ自動で接続し、サインイン情報まで送るため、
 * 文書自身が同じサーバーの同じ共有にあるときだけ許す
 */
export function pathAllowedFrom(baseDir: string, path: string): boolean {
  const s = uncShare(path);
  if (s === null) return true;
  return s !== '?' && uncShare(baseDir) === s;
}

/**
 * 相対パスを文書フォルダ基準で絶対パスにする（Windows 区切り）。
 * 別のサーバーの共有を指すときは null（接続しない）
 */
export function resolveLocalPath(baseDir: string, rel: string): string | null {
  const p = resolvePath(baseDir, rel);
  return pathAllowedFrom(baseDir, p) ? p : null;
}

/** 相対パスを文書フォルダ基準で絶対パスにする（Windows 区切り）。UNC かどうかは resolveLocalPath で確かめる */
export function resolvePath(baseDir: string, rel: string): string {
  let r = rel.replace(/\//g, '\\');
  try {
    r = decodeURIComponent(r);
  } catch {
    /* noop */
  }
  if (/^[a-zA-Z]:\\/.test(r) || r.startsWith('\\\\')) return r;
  const base = baseDir.replace(/\//g, '\\');
  // 先頭（ドライブ「C:」や UNC の「\\server\share」）より上へは戻らない
  const unc = /^\\\\[^\\]+\\[^\\]+/.exec(base);
  const head = unc ? unc[0] : '';
  const parts = (unc ? base.slice(head.length) : base).split('\\').filter((p, i) => p !== '' || (!unc && i === 0));
  const min = unc ? 0 : 1;
  for (const seg of r.split('\\')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > min) parts.pop();
    } else parts.push(seg);
  }
  return unc ? [head, ...parts].join('\\') : parts.join('\\');
}

/**
 * プレビューのローカル画像の解決（文書のパスごと）。
 * GitLab の文書・ツアー用サンプルは画像を取得しない。ほかのサーバーの共有（UNC）も読まない
 */
export function imageResolver(docPath: string): (src: string) => string | null {
  const base = dirname(docPath);
  const virtual = isVirtualPath(docPath);
  return (src: string): string | null => {
    if (virtual) return null;
    let p = src.trim();
    if (/^file:/i.test(p)) {
      // file://host/… は UNC（\\host\…）、file:///C:/… はローカル
      const rest = p.slice(5);
      p = /^[\\/]{2}(?![\\/])/.test(rest) ? '\\\\' + rest.slice(2) : rest.replace(/^[\\/]+/, '');
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(p) && !/^[a-z]:[\\/]/i.test(p)) return null;
    p = p.split('#')[0].split('?')[0];
    const abs = resolveLocalPath(base, p);
    return abs === null ? null : localFileUrl(abs);
  };
}
