/**
 * メインウィンドウ ⇔ ポップアッププレビュー間の同期メッセージ。
 * BroadcastChannel は同一オリジンのウィンドウ間だけで届くローカル通信（外部通信ではない）。
 */
import type { DocInput, PreviewOptions } from '../components/PreviewPane.svelte';
import type { Category } from './settings';
import type { CommentAnchor, ReviewComment } from './types';

export const POPUP_CHANNEL = 'emr-popup-preview';

export interface PopupState {
  tabId: string | null;
  title: string;
  /** 比較タブなら true（並列／見え消しを切り替えられる） */
  compare: boolean;
  mode: 'single' | 'side' | 'inline' | 'new';
  left: DocInput | null;
  right: DocInput | null;
  single: DocInput | null;
  comments: ReviewComment[];
  opts: PreviewOptions;
  look: {
    dark: boolean;
    uiFont: string;
    uiSize: number;
    previewFont: string;
    codeFont: string;
    redgreen: boolean;
    insUnderline?: boolean;
    blinkMode: 'off' | 'finite' | 'infinite';
  };
  categories: Category[];
  /** コメントの既定の記入者 */
  userName: string;
  authors: string[];
  extraCategories: string[];
}

export type ToPopup =
  | { type: 'state'; state: PopupState }
  | { type: 'select'; id: string | null }
  /** メインのテキスト比較・ソース表示で画面中央に表示している行（ポップアップが追従する） */
  | { type: 'follow'; tabId: string; left: number; right: number };

export type FromPopup =
  | { type: 'hello' }
  | { type: 'bye' }
  | { type: 'addComment'; tabId: string; anchor: CommentAnchor; category: string; author: string; body: string }
  | { type: 'selectComment'; tabId: string; id: string }
  | { type: 'openLocal'; path: string }
  /** 右クリックの［辞書に追加…］（本体の表記チェックの辞書を開き、選んだ文字を「誤」に入れる） */
  | { type: 'openDictionary'; text: string }
  /** 本文を横いっぱいに表示するか（本体の設定に保存し、両方の画面に反映する） */
  | { type: 'wide'; wide: boolean }
  /** ポップアップで画面中央に表示している行（メインの差分ビューが追従する） */
  | { type: 'scroll'; tabId: string; side: 'left' | 'right' | 'single'; line: number };
