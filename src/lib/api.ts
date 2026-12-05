/**
 * Rust 側コマンドの呼び出し窓口。
 * 開発時にブラウザ単体で UI を確認できるよう、Tauri 外ではモックへ切り替える（本番ビルドには含めない）。
 */
import { invoke as tauriInvoke, convertFileSrc } from '@tauri-apps/api/core';
import type {
  AppInfo,
  DirEntryInfo,
  FolderCompareOptions,
  FolderCompareResult,
  IntegrationStatus,
  LaunchRequest,
  NetworkStatus,
  ReviewData,
  TextDoc,
} from './types';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) return tauriInvoke<T>(cmd, args);
  if (import.meta.env.DEV) {
    const m = await import('./devmock');
    return m.mockInvoke(cmd, args) as Promise<T>;
  }
  throw new Error('Tauri 環境ではありません');
}

export const api = {
  takeLaunchRequest: () => invoke<LaunchRequest | null>('take_launch_request'),
  readTextFile: (path: string) => invoke<TextDoc>('read_text_file', { path }),
  writeTextFile: (path: string, text: string, encoding: string, bom: boolean, eol: string) =>
    invoke<number>('write_text_file', { path, text, encoding, bom, eol }),
  listDir: (path: string, showAll: boolean) => invoke<DirEntryInfo[]>('list_dir', { path, showAll }),
  pathKind: (path: string) => invoke<'dir' | 'file' | 'none'>('path_kind', { path }),
  compareFolders: (left: string, right: string, options: FolderCompareOptions) =>
    invoke<FolderCompareResult>('compare_folders', { left, right, options }),
  joinRelPath: (root: string, rel: string) => invoke<string>('join_rel_path', { root, rel }),
  pickPaths: (folder: boolean, multiple: boolean, title?: string) => invoke<string[]>('pick_paths', { folder, multiple, title }),
  loadSettings: () => invoke<Record<string, unknown>>('load_settings'),
  saveSettings: (settings: unknown) => invoke<void>('save_settings', { settings }),
  defaultUserName: () => invoke<string>('default_user_name'),
  loadReview: (key: string) => invoke<Partial<ReviewData>>('load_review', { key }),
  saveReview: (key: string, data: ReviewData) => invoke<void>('save_review', { key, data }),
  exportMarkdown: (defaultName: string, content: string) => invoke<string | null>('export_markdown', { defaultName, content }),
  getSelectedLeft: () => invoke<string | null>('get_selected_left'),
  setSelectedLeft: (path: string | null) => invoke<void>('set_selected_left', { path }),
  openExternal: (url: string) => invoke<boolean>('open_external', { url }),
  networkStatus: () => invoke<NetworkStatus>('network_status'),
  revealInExplorer: (path: string) => invoke<void>('reveal_in_explorer', { path }),
  integrationStatus: () => invoke<IntegrationStatus>('integration_status'),
  setContextMenu: (enabled: boolean) => invoke<IntegrationStatus>('set_context_menu', { enabled }),
  setStartMenu: (enabled: boolean) => invoke<IntegrationStatus>('set_start_menu', { enabled }),
  setDesktopShortcut: (enabled: boolean) => invoke<IntegrationStatus>('set_desktop_shortcut', { enabled }),
  pinTaskbar: () => invoke<'pinned' | 'manual'>('pin_taskbar'),
  appInfo: () => invoke<AppInfo>('app_info'),
  openPopupPreview: () => invoke<void>('open_popup_preview'),
};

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

/** 相対パスを文書フォルダ基準で絶対パスにする（Windows 区切り） */
export function resolvePath(baseDir: string, rel: string): string {
  let r = rel.replace(/\//g, '\\');
  try {
    r = decodeURIComponent(r);
  } catch {
    /* noop */
  }
  if (/^[a-zA-Z]:\\/.test(r) || r.startsWith('\\\\')) return r;
  const parts = baseDir.replace(/\//g, '\\').split('\\').filter((p, i) => p !== '' || i === 0);
  for (const seg of r.split('\\')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 1) parts.pop();
    } else parts.push(seg);
  }
  return parts.join('\\');
}
