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
  elapsedMs: number;
}

export interface FolderCompareOptions {
  markdownOnly: boolean;
  ignoreEol: boolean;
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
  recursive: boolean;
}

export interface IntegrationStatus {
  contextMenu: boolean;
  startMenu: boolean;
  desktop: boolean;
  taskbar: boolean;
  exePath: string;
}

export interface NetworkStatus {
  httpClientBuiltIn: boolean;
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
