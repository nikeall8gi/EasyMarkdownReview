/**
 * アプリ全体の状態（タブ・設定・コメント・ダイアログ）。
 * CodeMirror などの重いオブジェクトはリアクティブにせず controllers に保持する。
 */
import { frozen } from '../bulk';
import { createGitLabJob, type GitLabJob } from '../gitlabJob';
import { moveItem } from '../tabOrder';
import { placePanes } from '../panes';
import { parentFolder, rootSha } from '../gitlabFolder';
import { api, basename, dirname, displayPath, isGitlabPath, isTauri, isTourPath, parseGitlabDocPath, TOUR_PREFIX } from '../api';
import type { LoadProgress } from '../progress';
import type { CommitFilter } from '../commitFilter';
import { setTourSampleLang, TOUR_LEFT, TOUR_LEFT_NAME, TOUR_RIGHT, TOUR_RIGHT_NAME, TOUR_THEIRS, TOUR_THEIRS_NAME } from '../tourSample';
import type { Merge3Pick } from '../diff/merge3';
import { glossaryTemplate, parseGlossary, putDictionaryEntry, type TermPair } from '../notation';
import { sampleMrThreads, setGitlabSampleLang, SAMPLE_COMMITS, SAMPLE_FILE, SAMPLE_FILE_HISTORY, SAMPLE_HEADS, SAMPLE_MR_DETAIL, SAMPLE_MRS, SAMPLE_PROJECT, SAMPLE_TREE, sampleFolderResult } from '../gitlabSample';
import { defaultSettings, localizeCategories, mergeSettings, resolveCategory, type Settings } from '../settings';
import { fileAlts } from '../fileText';
import { i18n, packTemplate, parsePack, resolveLang, setAddedPacks, setLang, tk, tl, trMessage } from '../i18n.svelte';
import { buildCommentsMarkdown, exportFileName } from '../exportMd';
import { buildPatch, patchFileCount, patchFileName, type PatchFile, type PatchSide } from '../patch';
import { filesUnder } from '../patchFolder';
import { eolCodes, repoRelPath, restoreEols } from '../patchSource';
import { docFileName, extMatches, folderExtOptions, isMarkdownName, type ExtFilter } from '../fileFilter';
import { searchSample, searchSampleRoot } from '../searchSample';
import { initialCompareView, isMarkdownDoc } from '../compareView';
import { isReviewFileFor, isReviewFileName, looksLikeReviewMarkdown, mergeImported, parseReviewMarkdown, type ImportTarget } from '../importMd';
import { mrSourceName, toComments, type MrSource } from '../mrComments';
import type { CommentAnchor, SearchFile, SearchHit, SearchResult, FolderCompareResult, FolderEntry, GitLabCommit, GitLabMergeRequest, GitLabMrDetail, GitLabMrThread, GitLabTreeItem, LaunchRequest, ReviewComment, ReviewData, Side, TextDoc } from '../types';
import type { IconName } from '../icons';
import { emptyReviewFilter, rowsFromMarkdown, rowsFromStored, type ReviewFilter, type ReviewRow, type ReviewSortKey } from '../reviewTable';
import type { PreviewOptions } from '../../components/PreviewPane.svelte';

export interface DocState {
  path: string;
  name: string;
  text: string;
  saved: string;
  encoding: string;
  bom: boolean;
  eol: string;
  modified: number;
  dirty: boolean;
  /** 改行コードが混ざった文書の、行ごとの改行（patch で元に戻すため。patchSource.ts の eolCodes） */
  eols?: string;
}

export type CompareView = 'text' | 'side' | 'inline' | 'new';

interface TabBase {
  id: string;
  title: string;
  reviewKey: string;
  comments: ReviewComment[];
  diffIndex: number;
  diffCount: number;
  /** ファイル再読み込みなどでビューを作り直すためのカウンタ */
  version: number;
  /** ツアー用サンプル（メモリ上だけ。コメントを保存しない・ツアーを終えると閉じる） */
  demo?: boolean;
}

export interface CompareTab extends TabBase {
  kind: 'compare';
  left: DocState | null;
  right: DocState | null;
  view: CompareView;
  /** 側ごとの読み取り専用（「ファイルまたはフォルダの選択」で指定） */
  readonly?: { left: boolean; right: boolean };
  /** テキスト比較の画面中央の行（下のプレビュー差分ペインを追従させる） */
  sync?: { left: number; right: number };
  /** 下のプレビュー差分ペインを閉じる前の表示（下ペインのボタンで開き直すときに使う） */
  lastPane?: 'side' | 'inline' | 'new';
}

export interface PreviewTab extends TabBase {
  kind: 'preview';
  doc: DocState;
  /** ソース表示の画面中央の行（分割表示のプレビュー・ポップアップが追従する。left / right は同じ値） */
  sync?: { left: number; right: number };
  /** preview: リーディング / source: ソース / split: ソースとプレビューを並べる */
  pview: 'preview' | 'source' | 'split';
}

export interface FolderTab {
  id: string;
  kind: 'folder';
  title: string;
  left: string;
  right: string;
  result: FolderCompareResult | null;
  loading: boolean;
  error: string;
  selected: number;
  show: { identical: boolean; different: boolean; leftOnly: boolean; rightOnly: boolean };
  version: number;
  diffIndex: number;
  diffCount: number;
  /** 一覧に表示している項目の数（ステータスバーに出す） */
  shown?: number;
  /** フォルダ比較の条件（未指定は設定の値） */
  extFilter?: ExtFilter;
  recursive?: boolean;
  /** 名前（またはフォルダを含む相対パス）での絞り込み */
  nameFilter?: string;
  /** GitLab の 2 つの版のフォルダ比較（left・right は表示用の文字列） */
  gitlab?: GitLabFolderSpec;
  /** GitLab から一覧を取得している間の進み具合 */
  progress?: LoadProgress | null;
  /** GitLab：中身を出した片側のみのフォルダ（相対パス）。比べ直すと空に戻る */
  expanded?: string[];
  /** GitLab：片側のみのフォルダ内のファイルを取得中 */
  expanding?: boolean;
  /** ツアー用のサンプル（GitLab と通信しない） */
  demo?: boolean;
  /** ルートフォルダ：最初に指定した左右のフォルダ（［親フォルダ］はここまで戻れる） */
  base?: { left: string; right: string };
}

/** GitLab のフォルダ比較の条件（path が空ならリポジトリ全体） */
export interface GitLabFolderSpec {
  project: string;
  leftRef: string;
  rightRef: string;
  path: string;
  /** 左右個別指定：右のフォルダ（無ければ左と同じ path） */
  rightPath?: string;
  /** 左右個別指定で選んだ左右のフォルダ。［親フォルダ］はここまで戻れる */
  top?: { path: string; rightPath: string };
}

/** WinMerge の「ファイルまたはフォルダの選択」に相当する画面 */
export interface SelectTab {
  id: string;
  kind: 'select';
  title: string;
  left: string;
  right: string;
  leftReadonly: boolean;
  rightReadonly: boolean;
  /** フォルダ比較のフィルター：md = Markdown のみ / all = すべてのファイル */
  filter: 'md' | 'all';
  recursive: boolean;
  version: number;
  diffIndex: number;
  diffCount: number;
}

/** GitLab のファイルの版・マージリクエストを選んで比較する画面 */
export interface GitLabTab {
  id: string;
  kind: 'gitlab';
  title: string;
  version: number;
  diffIndex: number;
  diffCount: number;
  /** file: 同じファイルの版どうし／free: 左右を別々に指定／mr: マージリクエスト */
  mode: 'file' | 'free' | 'mr';
  /** 開いているプロジェクト（group/repo） */
  project: string;
  /** フォルダツリー・履歴の基準にするブランチ */
  ref: string;
  filePath: string;
  /** 比較する版（ハッシュ・ブランチ・タグ） */
  leftRef: string;
  rightRef: string;
  // ---- 取得済みの内容（タブを切り替えても再取得しない）
  tree: Record<string, GitLabTreeItem[]>;
  expanded: string[];
  commits: GitLabCommit[];
  commitsMore: boolean;
  commitsPage: number;
  /** 出している履歴を取ったときの［このブランチのみ］の基準（null は絞り込みなし、undefined は未取得） */
  commitsBase?: string | null;
  /** プロジェクトの既定のブランチ（［このブランチのみ］の基準を選んでいないときに使う） */
  base?: string;
  mrState: 'opened' | 'merged' | 'all';
  mrSearch: string;
  mrs: GitLabMergeRequest[] | null;
  mr: GitLabMrDetail | null;
  /** 選択中の MR のコメント（［コメント取得］で取ったもの。MR を選び直すと消える） */
  mrThreads?: GitLabMrThread[] | null;
  /** MR の欄の表示：変更ファイルか、取得したコメントか */
  mrView?: 'files' | 'comments';
  /** 右の一覧：選択中のファイルの履歴／ブランチの流れ（すべてのブランチのコミット） */
  histView?: 'file' | 'graph';
  graph?: GitLabCommit[];
  graphMore?: boolean;
  graphPage?: number;
  /** コミット → そこを先頭とするブランチ名 */
  heads?: Record<string, string[]>;
  /** 履歴・ブランチの流れの絞り込み（読み込んだ分の中で） */
  histFilter?: CommitFilter;
  /** ツアー・使い方用のサンプル（通信しない） */
  demo?: boolean;
  /** 左右を別々に指定して比べるときの指定 */
  free?: { l: GitLabFreeSide; r: GitLabFreeSide };
}

/** 左右を別々に指定して比べるときの片側（ブランチ・ファイル・版） */
export interface GitLabFreeSide {
  ref: string;
  /** ファイル、または dir のときはフォルダ（空ならリポジトリ全体） */
  path: string;
  sha: string;
  /** フォルダを選んだ（フォルダ比較になる） */
  dir?: boolean;
}

/** レビュー結果の一覧表（いくつもの文書のコメントを 1 つの表に） */
export interface ReviewTab {
  id: string;
  kind: 'reviews';
  title: string;
  /** pc = この PC に保存したコメント / folder = フォルダのレビュー md */
  source: 'pc' | 'folder';
  folder: string;
  rows: ReviewRow[] | null;
  loading: boolean;
  error: string;
  /** 読み込めなかったファイルなどの知らせ */
  note: string;
  filter: ReviewFilter;
  sort: { key: ReviewSortKey; desc: boolean };
  version: number;
  diffIndex: number;
  diffCount: number;
  demo?: boolean;
}

/** 3 者比較：元の版と、そこから別々に直した 2 つの版（自分・相手）を並べる */
export interface Merge3Tab {
  id: string;
  kind: 'merge3';
  title: string;
  /** 左＝自分、中央＝元、右＝相手（WinMerge の 3 者比較と同じ並び） */
  mine: DocState | null;
  base: DocState | null;
  theirs: DocState | null;
  /** 変わった所だけを出す（変わっていない所は前後の数行を残して畳む） */
  only: boolean;
  /** 衝突で使う側（まとまりの番号 → 側）。マージ結果を作るときに使う */
  picks: Record<number, Merge3Pick>;
  /** picks を選んだときの、まとまりの分け方（比べ方が変わって分け方が変わったら、選択を外す） */
  pickLayout?: string;
  version: number;
  diffIndex: number;
  diffCount: number;
  /** ツアー用のサンプル（ファイルを読み書きしない） */
  demo?: boolean;
}

export type Merge3Side = 'mine' | 'base' | 'theirs';
export const MERGE3_LABEL: Record<Merge3Side, string> = { mine: tk('自分'), base: tk('元'), theirs: tk('相手') };

export type Tab = CompareTab | PreviewTab | FolderTab | SelectTab | GitLabTab | ReviewTab | Merge3Tab;
/** ツアーの手順で用意する画面 */
export type TourNeed = 'compare' | 'preview' | 'reviews' | 'merge3' | 'gitlab-file' | 'gitlab-free' | 'gitlab-mr' | 'gitlab-mr-notes' | 'gitlab-folder';
export type DocTab = CompareTab | PreviewTab;

/** 左の欄の［検索］（フォルダの中の全文検索）。タブを切り替えても結果を残す */
export interface SearchState {
  /** 探すフォルダ（空ならフォルダツリーのフォルダ） */
  root: string;
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
  ext: ExtFilter;
  recursive: boolean;
  result: SearchResult | null;
  loading: boolean;
  error: string;
  progress: LoadProgress | null;
  /** 閉じたファイル（パス） */
  collapsed: string[];
  /** 結果を出したときの条件（開いた文書の中で、同じ語を F3 で探せるように） */
  ran: FindQuery | null;
  /** 選んでいる一致（ファイルのパスと番号。番号が -1 ならファイルの行） */
  sel: { path: string; i: number } | null;
  /** 入力欄にフォーカスを移す合図 */
  focus: number;
  /** ツアー用のサンプル（PC のファイルを読まない） */
  demo?: boolean;
}

export interface FindQuery {
  text: string;
  caseSensitive: boolean;
  regexp: boolean;
  wholeWord: boolean;
}

/** メニューの項目（メニューバーの［表示］と、ツールバーの［表示］で共通） */
export interface ViewMenuItem {
  label?: string;
  shortcut?: string;
  /** チェックで切り替える項目 */
  checked?: boolean;
  disabled?: boolean;
  separator?: boolean;
  children?: ViewMenuItem[];
  action?: () => void;
}

export interface ViewController {
  /** フォルダ比較：［表示］の項目 */
  viewMenu?(): ViewMenuItem[];
  /** フォルダ比較：画面の条件で比べ直す */
  recompare?(): void;
  /** フォルダ比較：サブフォルダをすべて開く・閉じる */
  foldAll?(open: boolean): void;
  next(): void;
  prev(): void;
  first(): void;
  last(): void;
  current(): void;
  /** 最後の差分にいるか（差分が無いときも true。MR のプレビューで、次のファイルへ進むかを決める） */
  atEnd?(): boolean;
  /** 最初の差分にいるか（差分が無いときも true。MR のプレビューで、前のファイルへ戻るかを決める） */
  atStart?(): boolean;
  copyToRight?(advance: boolean): void;
  copyToLeft?(advance: boolean): void;
  find?(q: FindQuery, dir: 1 | -1): { index: number; total: number };
  clearFind?(): void;
  replace?(q: FindQuery, replacement: string, all: boolean): number;
  goToLine?(line: number): void;
  revealComment?(c: ReviewComment): void;
  /** 行の中の文字を選んで、画面の中央に出す（表記チェックから） */
  revealRange?(side: Side, line: number, from: number, to: number): void;
  /** 指定した側の行が画面中央に来るようにスクロールする（ポップアップ・下ペインとの連動） */
  scrollToLine?(side: Side, line: number): void;
  commentAtCursor?(): CommentAnchor | null;
  selectAll?(): void;
  // ---- 編集メニュー（WinMerge 互換）
  undo?(): void;
  redo?(): void;
  cut?(): void;
  copy?(): void;
  paste?(): void;
  /** 現在の差分（行内差異）を選択する（F4） */
  selectDiff?(): void;
  toggleBookmark?(): void;
  nextBookmark?(dir: 1 | -1): void;
  clearBookmarks?(): void;
  /** 付いているブックマーク（右（新）の行の順） */
  bookmarks?(): { side: 'left' | 'right'; line: number; text: string }[];
  gotoBookmark?(side: 'left' | 'right', line: number): void;
  /** フォルダ比較：表示中の差異を patch で書き出す */
  exportPatch?(): void;
  /** エディタで入力したばかりの内容を、すぐ文書へ反映する（保存・閉じる・入れ替えの前） */
  flushEdits?(): void;
}

export interface MenuItem {
  label?: string;
  icon?: IconName;
  shortcut?: string;
  disabled?: boolean;
  separator?: boolean;
  danger?: boolean;
  /** チェックで切り替える項目（選んでもメニューを閉じない） */
  checked?: boolean;
  action?: () => void;
  /** サブメニュー（右に開く） */
  children?: MenuItem[];
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  /** 出しておく時間（ミリ秒） */
  ms: number;
}

/** 確認のダイアログ */
export interface Ask {
  title: string;
  body: string;
  /** 実行するボタンの名前 */
  ok: string;
}

let idSeq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++idSeq).toString(36)}`;

/** 設定の項目ごとの JSON（変えた項目を見つけるため） */
function jsonByKey(o: Record<string, unknown>): Record<string, string> {
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) r[k] = JSON.stringify(v);
  return r;
}

function toDocState(d: TextDoc): DocState {
  const text = d.text.replace(/\r\n?/g, '\n');
  return { path: d.path, name: d.name, text, saved: text, encoding: d.encoding, bom: d.bom, eol: d.eol, modified: d.modified, dirty: false, ...(d.eol === 'Mixed' ? { eols: eolCodes(d.text) } : {}) };
}


export function isDocTab(t: Tab | undefined | null): t is DocTab {
  return !!t && (t.kind === 'compare' || t.kind === 'preview');
}

class AppState {
  settings = $state<Settings>(defaultSettings());
  tabs = $state<Tab[]>([]);
  activeId = $state<string | null>(null);
  selectedLeft = $state<string | null>(null);
  toasts = $state<Toast[]>([]);
  overlay = $state<'none' | 'settings' | 'help'>('none');
  tourStep = $state(-1);
  findMode = $state<'none' | 'find' | 'replace'>('none');
  /** 最後に検索した条件（検索ダイアログを閉じた後の F3 / Shift+F3 で使う） */
  lastFind = $state<(FindQuery & { noWrap?: boolean }) | null>(null);
  goToLineOpen = $state(false);
  /** GitLab への通信を承認済みか（承認はアプリを閉じるまで有効。ステータスバーの表示用） */
  gitlabApproved = $state(false);
  /** プレビュー差分を別ウィンドウ（ポップアップ）で表示中か。表示中は比較画面の下のプレビュー差分を隠す */
  popupOpen = $state(false);
  commentDialog = $state<{ tabId: string; anchor: CommentAnchor; editing: ReviewComment | null } | null>(null);
  /** items が関数なら、チェックの切り替えに合わせて作り直す。anchor（開いたボタン）があれば、カーソルが離れたら閉じる */
  contextMenu = $state<{ x: number; y: number; items: MenuItem[] | (() => MenuItem[]); anchor?: Element } | null>(null);
  codeZoom = $state(100);
  /** 件数の多い取得の進み具合（キーはタブの id）。一覧がずれないよう、画面の中ではなくステータスバーに出す */
  loads = $state<Record<string, { label: string; p: LoadProgress | null; cancel?: () => void }>>({});
  previewZoom = $state(100);
  selectedCommentId = $state<string | null>(null);
  /** 右の欄の表示：コメント一覧か、表記チェックか */
  rightView = $state<'comments' | 'notation'>('comments');
  /** 左の欄：フォルダツリーか、フォルダの中の検索か */
  leftView = $state<'tree' | 'search'>('tree');
  search = $state<SearchState>({ root: '', query: '', caseSensitive: false, wholeWord: false, regexp: false, ext: { mode: 'md', exts: '' }, recursive: true, result: null, loading: false, error: '', progress: null, collapsed: [], ran: null, sel: null, focus: 0 });
  private searchJob = createGitLabJob();
  /** 表記チェック：比較のときに調べる側（既定は右＝新しい方） */
  notationSide = $state<'left' | 'right'>('right');
  /** 表記チェックの欄で、結果の代わりに辞書の一覧を見せる */
  notationDict = $state(false);
  /** 辞書に入れかけの組（右クリックの［辞書に追加…］から。欄が受け取ったら空にする） */
  dictDraft = $state<TermPair | null>(null);
  /** 表記チェックの用語集（設定の CSV を読んだもの。表記チェックを開いたときに読む） */
  glossary = $state.raw<{ path: string; pairs: TermPair[]; skipped: number; error: string; loading: boolean }>({ path: '', pairs: [], skipped: 0, error: '', loading: false });
  private glossarySeq = 0;
  /** 設定を開いたときに見せる章 */
  settingsSection = $state('general');
  ready = $state(false);
  systemDark = $state(false);

  /** ビュー操作（非リアクティブ） */
  controllers = new Map<string, ViewController>();
  private settingsTimer: ReturnType<typeof setTimeout> | null = null;
  /** 保存してある設定（このウィンドウが知っている分）。項目ごとの JSON。変えた項目だけを保存するため */
  private settingsBase: Record<string, string> = {};
  private settingsSaving: Promise<void> = Promise.resolve();
  /** 記入者の名前が空のときに使う名前（Windows のユーザー名） */
  private defaultUser = '';
  private reviewTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** 保存してあるコメント（タブごと。このウィンドウが知っている分）。変えたコメントだけを保存するため */
  private reviewBase = new Map<string, { key: string; comments: Map<string, string> }>();
  private reviewSaving = new Map<string, Promise<void>>();

  get active(): Tab | undefined {
    return this.tabs.find((t) => t.id === this.activeId);
  }

  /** ウィンドウの幅（App が知らせる） */
  winW = $state(1480);
  /** 狭くて並べられないとき、上に重ねて出しているパネル */
  peek = $state<'left' | 'right' | null>(null);

  /** 左右のパネル（フォルダツリー・コメント一覧）の置き方 */
  get panes() {
    const s = this.settings;
    return placePanes({
      width: this.winW,
      left: { show: s.showLeftPanel, width: s.leftPanelWidth },
      right: { show: s.showRightPanel, width: s.rightPanelWidth },
      peek: this.peek,
      // 文書が無いときも、表記の辞書を開いていれば右の欄を出す
      doc: isDocTab(this.active) || (this.rightView === 'notation' && this.notationDict),
    });
  }

  setPane(which: 'left' | 'right', on: boolean) {
    const key = which === 'left' ? 'showLeftPanel' : 'showRightPanel';
    if (!this.panes[which].dock) this.peek = on ? which : null;
    else if (this.settings[key] !== on) this.update(key, on);
  }

  togglePane(which: 'left' | 'right') {
    if (which === 'right' && !isDocTab(this.active)) return this.toast(tl('コメント一覧は、比較・プレビューのタブで使えます'), 'info', 3000);
    this.setPane(which, !this.panes[which].on);
  }

  get dark(): boolean {
    return this.settings.theme === 'dark' || (this.settings.theme === 'system' && this.systemDark);
  }

  /** プレビュー表示のオプション（設定・テーマ・ズームから算出） */
  get previewOpts(): PreviewOptions {
    const s = this.settings;
    return {
      breaks: s.markdownBreaks,
      blinkMode: s.blinkMode,
      fontSize: Math.round((s.previewFontSize * this.previewZoom) / 100),
      zoom: this.previewZoom,
      wide: s.previewWide,
      mermaid: { dark: this.dark, look: s.mermaidLook, layout: s.mermaidLayout, fontFamily: s.previewFontFamily, autoFix: s.mermaidAutoFix },
    };
  }

  // ------------------------------------------------------------------ 用語集
  /**
   * 設定の用語集（CSV）を読む。同じファイルを読み終えていれば読み直さない（force で読み直す）。
   * 読めないときは error に理由を入れ、表記チェックは用語集なしで続ける
   */
  async loadGlossary(force = false) {
    const path = this.settings.notation.glossaryPath;
    const g = this.glossary;
    if (!force && g.path === path && (g.loading || g.pairs.length || g.error || !path)) return;
    const my = ++this.glossarySeq;
    if (!path) {
      this.glossary = { path: '', pairs: [], skipped: 0, error: '', loading: false };
      return;
    }
    this.glossary = { path, pairs: g.path === path ? g.pairs : [], skipped: 0, error: '', loading: true };
    try {
      const r = parseGlossary(await api.readGlossary(path));
      if (my === this.glossarySeq) this.glossary = { path, ...r, error: r.pairs.length ? '' : tl('言い換えの行が見つかりません'), loading: false };
    } catch (e) {
      if (my === this.glossarySeq) this.glossary = { path, pairs: [], skipped: 0, error: String(e), loading: false };
    }
  }

  /** 用語集の CSV を選んで読む */
  async pickGlossary() {
    const [p] = await api.pickPaths(false, false, tl('用語集（CSV）を選択'), 'csv');
    if (!p) return;
    this.settings.notation.glossaryPath = p;
    this.saveSettingsSoon();
    await this.loadGlossary(true);
    const g = this.glossary;
    if (g.error) this.toast(tl('用語集を読めません：{error}', { error: g.error }), 'error');
    else this.toast(tl('用語集を読みました：{length} 組', { length: g.pairs.length }), 'success', 2500);
  }

  /** 用語集のテンプレート（見出しと見本の行）を保存し、そのまま用語集として使う */
  async makeGlossaryTemplate() {
    let p: string | null;
    try {
      p = await api.exportCsv(tl('用語集.csv'), glossaryTemplate(), tl('用語集のテンプレートを保存'));
    } catch (e) {
      this.toast(String(e), 'error');
      return;
    }
    if (!p) return;
    this.settings.notation.glossaryPath = p;
    this.saveSettingsSoon();
    await this.loadGlossary(true);
    this.toast(tl('用語集のテンプレートを作りました：{basename}　Excel で開いて書き足し、［読み直し］', { basename: basename(p) }), 'success', 6000);
  }

  clearGlossary() {
    this.settings.notation.glossaryPath = '';
    this.saveSettingsSoon();
    void this.loadGlossary(true);
  }

  // ------------------------------------------------------------------ 設定
  async loadSettings() {
    let user = '';
    try {
      user = await api.defaultUserName();
    } catch {
      user = 'reviewer';
    }
    this.defaultUser = user;
    try {
      this.settings = mergeSettings(await api.loadSettings(), user);
    } catch {
      this.settings = defaultSettings(user);
    }
    this.settingsBase = jsonByKey($state.snapshot(this.settings) as unknown as Record<string, unknown>);
    void this.showStoreWarnings();
    await this.loadLanguagePacks();
    this.applyLanguage();
  }

  // ------------------------------------------------------------------ 言語
  /** 設定の言語を画面に当てる（空なら Windows の言語に合わせる） */
  applyLanguage() {
    setLang(resolveLang(this.settings.language));
    // 名前を変えていない既定の分類（指摘・質問…）も今の言語の名前にする
    const cats = localizeCategories(this.settings.categories, fileAlts);
    if (cats) this.update('categories', cats);
    // ツアー・使い方のサンプル資料も同じ言語にする（次に開いたときから）
    setTourSampleLang(i18n.lang);
    setGitlabSampleLang(i18n.lang);
    void api.setUiLanguage(i18n.lang).catch(() => {});
  }

  setLanguage(code: string) {
    this.update('language', code);
    this.applyLanguage();
  }

  /** PC に追加した言語パックを読み直す */
  async loadLanguagePacks() {
    try {
      setAddedPacks(await api.listLanguagePacks());
    } catch (e) {
      void api.writeLog('言語パックの読み込み', String(e));
    }
  }

  /** 言語パック（JSON）を選んで追加し、その言語に切り替える */
  async addLanguagePack() {
    const [p] = await api.pickPaths(false, false, tl('言語パック（JSON）を選択'), 'json');
    if (!p) return;
    try {
      const pack = parsePack(await api.addLanguagePack(p));
      await this.loadLanguagePacks();
      if (pack) {
        this.setLanguage(pack.code);
        this.toast(tl('言語パック「{name}」を追加しました', { name: pack.name }), 'success', 3000);
      }
    } catch (e) {
      this.toast(tl('言語パックを追加できません：{e}', { e: String(e) }), 'error');
    }
  }

  /** 新しい言語パックのひな形（英語の訳入り）を保存する */
  async makeLanguageTemplate() {
    try {
      const p = await api.saveLanguageTemplate(packTemplate(), tl('言語パックのひな形を保存'));
      if (p) this.toast(tl('ひな形を保存しました。code・name と訳を書き換えて［言語パックを追加］で読み込みます'), 'success', 6000);
    } catch (e) {
      this.toast(String(e), 'error');
    }
  }

  saveSettingsSoon() {
    if (this.settingsTimer) clearTimeout(this.settingsTimer);
    this.settingsTimer = setTimeout(() => void this.saveSettingsNow(), 400);
  }

  /**
   * 設定をすぐ保存する。変えた項目だけを送り、ほかのウィンドウで変えた項目は消さない
   * （Rust 側で「ロック → 読み直す → 当てる → 書く」）。最近使ったファイルは両方のウィンドウの分を合わせる
   */
  saveSettingsNow(): Promise<void> {
    if (this.settingsTimer) clearTimeout(this.settingsTimer);
    this.settingsTimer = null;
    const run = async () => {
      const snap = $state.snapshot(this.settings) as unknown as Record<string, unknown>;
      const now = jsonByKey(snap);
      const patch: Record<string, unknown> = {};
      const base: Record<string, unknown> = {};
      for (const k of Object.keys(now)) {
        if (now[k] === this.settingsBase[k]) continue;
        patch[k] = snap[k];
        if (this.settingsBase[k] !== undefined) base[k] = JSON.parse(this.settingsBase[k]);
      }
      if (!Object.keys(patch).length) return;
      try {
        const saved = await api.updateSettings(patch, base);
        for (const k of Object.keys(patch)) this.settingsBase[k] = now[k];
        // ほかのウィンドウの変更と合わせた結果を画面に出す（最近使ったファイル・辞書・列の幅など）
        this.adoptSaved(saved);
      } catch (e) {
        this.toast(tl('設定を保存できません：{e}', { e: String(e) }), 'error');
      }
    };
    this.settingsSaving = this.settingsSaving.then(run, run);
    return this.settingsSaving;
  }

  /**
   * 保存されている設定のうち、ほかのウィンドウで変わった項目を画面に当てる。
   * こちらで変えてまだ保存していない項目はそのまま（次の保存で合わせる）
   */
  private adoptSaved(raw: Record<string, unknown>) {
    const disk = jsonByKey(mergeSettings(raw, this.defaultUser) as unknown as Record<string, unknown>);
    const cur = jsonByKey($state.snapshot(this.settings) as unknown as Record<string, unknown>);
    const changed: string[] = [];
    for (const k of Object.keys(disk)) {
      if (disk[k] === this.settingsBase[k] || cur[k] !== this.settingsBase[k]) continue;
      (this.settings as unknown as Record<string, unknown>)[k] = JSON.parse(disk[k]);
      this.settingsBase[k] = disk[k];
      changed.push(k);
    }
    if (changed.includes('language')) this.applyLanguage();
    if (changed.includes('notation') && this.settings.notation.glossaryPath !== this.glossary.path) void this.loadGlossary(true);
  }

  /** ほかのウィンドウで変えた設定を読み直す（ウィンドウが前面に来たとき） */
  reloadSettings(): Promise<void> {
    const run = async () => {
      try {
        this.adoptSaved(await api.loadSettings());
      } catch (e) {
        this.log('設定の読み直し', String(e));
      }
    };
    this.settingsSaving = this.settingsSaving.then(run, run);
    return this.settingsSaving;
  }

  update<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.settings[key] = value;
    this.saveSettingsSoon();
  }

  // ------------------------------------------------------------------ 通知
  toast(text: string, kind: Toast['kind'] = 'info', ms = 3800) {
    if (kind === 'error') this.log('通知', text);
    // 同じ通知は重ねない。多いときは古いものから消す
    const rest = this.toasts.filter((t) => t.text !== text || t.kind !== kind).slice(-3);
    this.toasts = [...rest, { id: ++idSeq, text, kind, ms: kind === 'error' ? Math.max(ms, 8000) : ms }];
  }

  dismissToast(id: number) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }

  // ------------------------------------------------------------------ 確認のダイアログ
  ask = $state<Ask | null>(null);
  private answerAsk: ((ok: boolean) => void) | null = null;

  /** 確認を出して答えを待つ（実行なら true）。前の確認が残っていれば取りやめにする */
  confirm(title: string, body: string, ok: string): Promise<boolean> {
    this.answer(false);
    this.ask = { title, body, ok };
    return new Promise((r) => (this.answerAsk = r));
  }

  answer(ok: boolean) {
    const r = this.answerAsk;
    this.ask = null;
    this.answerAsk = null;
    r?.(ok);
  }

  /** エラーをログファイルに残す（PC 内だけ。失敗しても無視） */
  log(source: string, message: string) {
    api.writeLog(source, message).catch(() => {});
  }

  // ------------------------------------------------------------------ タブ
  activate(id: string) {
    this.activeId = id;
  }

  /** タブの並びを変える（to は移動後の位置。範囲外は端に寄せる） */
  setLoad(key: string, v: { label: string; p: LoadProgress | null; cancel?: () => void } | null) {
    if (v) this.loads[key] = v;
    else delete this.loads[key];
  }

  /** 選択中のタブで、件数の多い取得や比較をしている途中なら、その内容（ステータスバーと読み込み中のウィンドウに出す） */
  activeLoad(): { label: string; p: LoadProgress | null; cancel?: () => void } | null {
    const t = this.active;
    if (!t) return null;
    const l = this.loads[t.id] ?? this.loads[t.id + ':free'];
    if (l) return l;
    if (t.kind === 'folder' && t.loading)
      return { label: t.expanding ? tl('フォルダ内のファイルを取得中') : t.gitlab ? tl('フォルダの一覧を取得中') : tl('フォルダを比較中'), p: t.progress ?? null, cancel: () => this.cancelFolderCompare(t.id) };
    return null;
  }

  /** 開いている途中のファイル（読み込み中のウィンドウと［中止］のため）。新しいものが後ろ */
  openings = $state<{ id: number; names: string }[]>([]);
  private openingSeq = 0;
  /** ファイルを読み始める。wanted() は［中止］されていないか、done() は読み終わったら呼ぶ */
  private beginOpening(paths: (string | null)[]) {
    const id = ++this.openingSeq;
    const names = paths.filter((p): p is string => !!p).map((p) => docFileName(p)).join(' ⇔ ');
    this.openings.push({ id, names });
    return {
      wanted: () => this.openings.some((o) => o.id === id),
      done: () => (this.openings = this.openings.filter((o) => o.id !== id)),
    };
  }
  /** ［中止］：読み込み中のファイルを開かない（通信中の分は裏で終わり、結果は捨てる） */
  cancelOpenings() {
    if (!this.openings.length) return;
    this.openings = [];
    this.toast(tl('ファイルを開くのを中止しました'), 'info', 2500);
  }

  moveTab(id: string, to: number) {
    moveItem(this.tabs, this.tabs.findIndex((t) => t.id === id), to);
  }

  private pushTab(tab: Tab) {
    if (isDocTab(tab)) this.setReviewBase(tab, tab.comments);
    this.tabs.push(tab);
    this.activeId = tab.id;
  }

  private remember(kind: 'compare' | 'preview' | 'folder', paths: string[]) {
    const key = kind + paths.join('|');
    const rest = this.settings.recent.filter((r) => r.kind + r.paths.join('|') !== key);
    this.settings.recent = [{ kind, paths, at: Date.now() }, ...rest].slice(0, 12);
    this.saveSettingsSoon();
  }

  async loadDoc(path: string): Promise<DocState | null> {
    try {
      const g = parseGitlabDocPath(path);
      if (isGitlabPath(path) && !g) throw new Error(tl('GitLab のファイルの指定が正しくありません：{path}', { path }));
      const d = g ? await api.gitlabReadFile(g.project, g.sha, g.filePath) : await api.readTextFile(path);
      if (g) this.gitlabApproved = true;
      if (d.binary) {
        this.toast(tl('バイナリファイルは開けません：{name}', { name: d.name }), 'warning');
        return null;
      }
      return toDocState(d);
    } catch (e) {
      this.toast(String(e), 'error', 6000);
      return null;
    }
  }

  /** 壊れていて読めなかった保存ファイルを知らせる（元のファイルは .bak に残っている） */
  private async showStoreWarnings() {
    try {
      for (const w of await api.takeStoreWarnings()) this.toast(trMessage(w), 'warning', 10000);
    } catch {
      /* noop */
    }
  }

  private async loadReview(key: string): Promise<ReviewComment[]> {
    try {
      const r = (await api.loadReview(key)) as Partial<ReviewData>;
      void this.showStoreWarnings();
      return Array.isArray(r.comments) ? r.comments : [];
    } catch {
      return [];
    }
  }

  /** wanted：読み込みのあと、まだ開いてよいか（途中で中止されたら開かない） */
  async openCompare(leftPath: string | null, rightPath: string | null, view?: CompareView, wanted: () => boolean = () => true) {
    const existing = this.tabs.find(
      (t) => t.kind === 'compare' && t.left?.path === leftPath && t.right?.path === rightPath && !!leftPath && !!rightPath,
    );
    if (existing) return this.activate(existing.id);
    const op = this.beginOpening([leftPath, rightPath]);
    const [left, right] = await this.loadDocs([leftPath, rightPath]);
    const ok = op.wanted();
    op.done();
    if (!ok || !wanted() || (leftPath && !left && rightPath && !right)) return;
    const key = `cmp:${left?.path ?? ''}|${right?.path ?? ''}`;
    const tab: CompareTab = {
      id: newId('cmp'),
      kind: 'compare',
      title: compareTitle(left, right),
      left,
      right,
      ...initialCompareView(view ?? this.settings.defaultCompareView, left, right),
      reviewKey: key,
      comments: left && right ? await this.loadReview(key) : [],
      diffIndex: -1,
      diffCount: 0,
      version: 0,
    };
    // GitLab のファイルは読み取り専用
    if (isGitlabPath(left?.path) || isGitlabPath(right?.path)) tab.readonly = { left: isGitlabPath(left?.path), right: isGitlabPath(right?.path) };
    this.pushTab(tab);
    if (left && right) {
      this.remember('compare', [left.path, right.path]);
      void this.offerPastReviews(tab);
    }
  }

  /** 右側（または左側）のファイルを後から設定する */
  async setCompareSide(tab: CompareTab, side: 'left' | 'right', path: string) {
    this.flushEdits(tab);
    const cur = tab[side];
    if (cur?.dirty && !(await this.confirm(tl('保存せずに入れ替えますか？'), tl('「{name}」の変更は失われます', { name: cur.name }), tl('保存せずに入れ替え')))) return;
    const doc = await this.loadDoc(path);
    if (!doc) return;
    const t = this.tabs.find((x) => x.id === tab.id) as CompareTab | undefined;
    if (!t) return;
    // 入れ替える前の組み合わせのコメントを書き出しておく（保存待ちのまま別の組み合わせに付けない）
    await this.flushReview(t);
    t[side] = doc;
    // Markdown 以外のファイルが入ったら、下のプレビュー差分は閉じる（ボタンで開ける）
    if (t.view !== 'text' && !isMarkdownDoc(doc)) Object.assign(t, initialCompareView(t.view, t.left, t.right));
    t.title = compareTitle(t.left, t.right);
    t.reviewKey = `cmp:${t.left?.path ?? ''}|${t.right?.path ?? ''}`;
    if (t.left && t.right) {
      t.comments = await this.loadReview(t.reviewKey);
      this.setReviewBase(t, t.comments);
      this.remember('compare', [t.left.path, t.right.path]);
    }
    t.version++;
  }

  async openPreview(path: string) {
    const existing = this.tabs.find((t) => t.kind === 'preview' && t.doc.path === path);
    if (existing) return this.activate(existing.id);
    const op = this.beginOpening([path]);
    const doc = await this.loadDoc(path);
    const ok = op.wanted();
    op.done();
    if (!doc || !ok) return;
    const key = `doc:${doc.path}`;
    const tab: PreviewTab = {
      id: newId('pv'),
      kind: 'preview',
      title: doc.name,
      doc,
      // Markdown 以外（コード・テキスト）はプレビューしても意味がないので、ソースで開く
      // GitLab の文書名は「a.md@4ade4434」なので、版の印を外して見る
      pview: isMarkdownName(docFileName(doc.path || doc.name)) ? 'preview' : 'source',
      reviewKey: key,
      comments: await this.loadReview(key),
      diffIndex: -1,
      diffCount: 0,
      version: 0,
    };
    this.pushTab(tab);
    this.remember('preview', [doc.path]);
    void this.offerPastReviews(tab);
    if (!this.settings.treeRoot && !isGitlabPath(doc.path)) this.update('treeRoot', dirname(doc.path));
  }

  /** いくつかの文書を同時に読む（GitLab へ同時に送る数は、アプリ側で 3 本までに抑える） */
  private async loadDocs(paths: (string | null)[]): Promise<(DocState | null)[]> {
    // 同じプロジェクトの GitLab のファイルばかりなら、まとめて受け取る（左右を順番に受け取るより速い）
    const gs = paths.map((p) => (p ? parseGitlabDocPath(p) : null));
    const given = gs.filter((g, i) => paths[i]);
    if (given.length >= 2 && given.every((g) => g && g.project === given[0]!.project)) {
      try {
        const docs = await api.gitlabReadFiles(given[0]!.project, given.map((g) => [g!.sha, g!.filePath] as [string, string]));
        this.gitlabApproved = true;
        if (!docs.some((d) => d.binary)) {
          let k = 0;
          return paths.map((p) => (p ? toDocState(docs[k++]) : null));
        }
      } catch {
        // 1 つずつ取り直す（失敗したファイルの理由はそれぞれ表示する）
      }
    }
    return Promise.all(paths.map((p) => (p ? this.loadDoc(p) : null)));
  }

  // ------------------------------------------------------------------ 3 者比較
  /** 3 者比較を開く（足りない側は、画面で選ぶかドロップする） */
  async openMerge3(mine: string | null = null, base: string | null = null, theirs: string | null = null) {
    const [m, b, t] = await this.loadDocs([mine, base, theirs]);
    const tab: Merge3Tab = { id: newId('m3'), kind: 'merge3', title: '', mine: m, base: b, theirs: t, only: true, picks: {}, version: 0, diffIndex: -1, diffCount: 0 };
    tab.title = merge3Title(tab);
    this.pushTab(tab);
  }

  /** 3 者比較の 1 つの側を入れ替える */
  async setMerge3Side(id: string, side: Merge3Side, path: string) {
    const doc = await this.loadDoc(path);
    const t = this.tabs.find((x) => x.id === id);
    if (!doc || t?.kind !== 'merge3') return;
    t[side] = doc;
    t.picks = {};
    t.title = merge3Title(t);
    t.version++;
  }

  /** 3 者比較の 2 つの側を入れ替える */
  swapMerge3(id: string, a: Merge3Side, b: Merge3Side) {
    const t = this.tabs.find((x) => x.id === id);
    if (t?.kind !== 'merge3' || t.demo) return;
    [t[a], t[b]] = [t[b], t[a]];
    t.picks = {};
    t.title = merge3Title(t);
    t.version++;
  }

  // ------------------------------------------------------------------ レビュー結果の一覧表
  /** レビュー結果の一覧表を開く（開いていればそこへ移る） */
  /** 表記チェック：右の欄を表記チェックにして開く */
  openNotationCheck() {
    this.rightView = 'notation';
    this.notationDict = false;
    this.setPane('right', true);
  }

  /** 表記チェックの辞書を右の欄に開く。from を渡せば「誤」に入れて「正」の入力を待つ */
  openDictionary(from?: string, to = '') {
    this.rightView = 'notation';
    this.notationDict = true;
    this.setPane('right', true);
    if (from !== undefined) this.dictDraft = { from: from.replace(/\s+/g, ' ').trim().slice(0, 100), to };
  }

  /** 辞書に 1 組を入れる・直す（line の行、無ければ同じ「誤」の行）。p が null ならその行を消す。設定に保存する */
  putDictionary(p: TermPair | null, line?: number) {
    this.settings.notation.dictionary = putDictionaryEntry(this.settings.notation.dictionary, p, line);
    this.saveSettingsSoon();
  }

  /** 左の欄を［検索］にして開く（folder を指定すれば、そのフォルダの中を探す） */
  openSearch(folder?: string) {
    const s = this.search;
    if (s.demo) this.endSearchDemo();
    if (folder) {
      if (folder !== s.root) s.result = null;
      s.root = folder;
    } else if (!s.root) s.root = this.settings.treeRoot;
    this.leftView = 'search';
    this.setPane('left', true);
    s.focus++;
  }

  /** フォルダの中を探す（前の検索は中止する） */
  async runSearch() {
    const s = this.search;
    if (s.demo) return this.toast(tl('ツアー用のサンプルです（ファイルは読みません）'), 'info', 2500);
    if (!s.root) s.root = this.settings.treeRoot;
    if (!s.root) return void (s.error = tl('フォルダを開いてください'));
    if (!s.query.trim()) return void (s.error = tl('探す文字を入れてください'));
    const op = this.searchJob.start();
    s.loading = true;
    s.error = '';
    s.progress = null;
    s.sel = null;
    const ran: FindQuery = { text: s.query, caseSensitive: s.caseSensitive, regexp: s.regexp, wholeWord: s.wholeWord };
    try {
      const r = await api.searchFolder(s.root, { query: s.query, caseSensitive: s.caseSensitive, wholeWord: s.wholeWord, regexp: s.regexp, ...folderExtOptions(s.ext), recursive: s.recursive }, op, (p) => {
        if (this.searchJob.isCurrent(op)) s.progress = p;
      });
      if (!this.searchJob.isCurrent(op)) return;
      s.result = { ...r, files: frozen(r.files) };
      s.collapsed = [];
      s.ran = ran;
    } catch (e) {
      if (!this.searchJob.isCurrent(op)) return;
      s.error = String(e).replace(/^Error: /, '');
    } finally {
      if (this.searchJob.isCurrent(op)) {
        this.searchJob.end(op);
        s.loading = false;
        s.progress = null;
      }
    }
  }

  /** 検索を中止する */
  cancelSearch() {
    if (this.searchJob.cancel()) {
      this.search.loading = false;
      this.search.progress = null;
      this.toast(tl('検索を中止しました'), 'info', 2000);
    }
  }

  /** 検索結果の一致を開き、その文字を選ぶ（プレビューだけの表示なら、ソースと並べて出す） */
  async openSearchHit(f: SearchFile, h: SearchHit | null) {
    // 続けて押したときは、最後に押した結果だけを選ぶ（前の文書の行を別の文書で選ばない）
    const seq = ++this.searchHitSeq;
    const s = this.search;
    s.sel = { path: f.path, i: h ? f.hits.indexOf(h) : -1 };
    if (s.demo) {
      // ツアー：サンプルの新しい版だけを開ける（ほかはサンプルの結果だけ）
      if (f.path !== `${searchSampleRoot()}\\${TOUR_RIGHT_NAME}`) return this.toast(tl('ツアー用のサンプルです'), 'info', 2000);
      this.tourPrepare('preview');
    } else {
      await this.openPreview(f.path);
    }
    const t = this.active;
    if (seq !== this.searchHitSeq || t?.kind !== 'preview') return;
    if (!s.demo && t.doc.path !== f.path) return;
    if (s.ran) this.lastFind = { ...s.ran };
    const hit = h ?? f.hits[0];
    if (!hit) return;
    if (t.pview === 'preview') t.pview = 'split';
    // 表示を切り替えたときは、ソースの画面ができるのを待つ
    for (let i = 0; i < 20 && !this.controller()?.revealRange; i++) await new Promise((r) => setTimeout(r, 50));
    if (seq !== this.searchHitSeq || this.activeId !== t.id) return;
    this.controller()?.revealRange?.('single', hit.line, hit.col, hit.col + hit.len);
  }
  private searchHitSeq = 0;

  /** ツアー：サンプルの検索結果を出す（PC のファイルは読まない） */
  showSearchDemo() {
    const s = this.search;
    if (s.demo) return;
    this.searchBackup = { ...$state.snapshot(s), result: s.result } as SearchState;
    Object.assign(s, { query: 'Markdown', root: searchSampleRoot(), caseSensitive: false, wholeWord: false, regexp: false, result: searchSample(), loading: false, error: '', progress: null, collapsed: [], sel: null, ran: { text: 'Markdown', caseSensitive: false, regexp: false, wholeWord: false }, demo: true });
  }
  private searchBackup: SearchState | null = null;
  endSearchDemo() {
    if (!this.search.demo) return;
    const b = this.searchBackup;
    this.searchBackup = null;
    if (b) Object.assign(this.search, { ...b, demo: false });
    else this.search.demo = false;
  }

  /** 設定を、指定した章で開く */
  openSettings(section = 'general') {
    this.settingsSection = section;
    this.overlay = 'settings';
  }

  openReviewTable() {
    const existing = this.tabs.find((t) => t.kind === 'reviews' && !t.demo);
    if (existing) return this.activate(existing.id);
    const tab: ReviewTab = {
      id: newId('rv'),
      kind: 'reviews',
      title: tl('レビュー一覧'),
      source: 'pc',
      folder: this.settings.reviewFolder,
      rows: null,
      loading: false,
      error: '',
      note: '',
      filter: emptyReviewFilter(),
      sort: { key: 'doc', desc: false },
      version: 0,
      diffIndex: -1,
      diffCount: 0,
    };
    this.pushTab(tab);
    void this.loadReviewTable(tab.id);
  }

  /** 一覧表を読み直す（この PC のコメント、またはフォルダのレビュー md） */
  async loadReviewTable(id: string) {
    const t = this.tabs.find((x) => x.id === id);
    if (t?.kind !== 'reviews' || t.demo) return;
    const my = ++t.version;
    t.loading = true;
    t.error = '';
    t.note = '';
    try {
      if (t.source === 'pc') {
        const stored = await api.listReviews();
        // ［この PC］と［フォルダ］を素早く切り替えたときは、遅れて届いた古い結果で上書きしない
        if (my !== t.version) return;
        t.rows = frozen(rowsFromStored(stored));
      } else {
        if (!t.folder) {
          t.rows = [];
          return;
        }
        const list = (await api.listDir(t.folder, true)).filter((e) => !e.isDir && isReviewFileName(e.name)).slice(0, 1000);
        const files: { name: string; text: string; modified: number }[] = [];
        for (const e of list) {
          if (my !== t.version) return;
          try {
            files.push({ name: e.name, text: (await api.readTextFile(e.path)).text, modified: e.modified });
          } catch {
            /* 読めないファイルは飛ばす（下の知らせに出す） */
            files.push({ name: e.name, text: '', modified: e.modified });
          }
        }
        const r = rowsFromMarkdown(files);
        if (my !== t.version) return;
        t.rows = frozen(r.rows);
        if (r.skipped.length) t.note = tl('このアプリの書き出しではないため、{length} 件のファイルを読み込みませんでした（{join}{p}）', { length: r.skipped.length, join: r.skipped.slice(0, 3).join('、'), p: r.skipped.length > 3 ? tl(' など') : '' });
      }
    } catch (e) {
      if (my === t.version) t.error = String(e);
    } finally {
      if (my === t.version) t.loading = false;
    }
  }

  /** 一覧表の行の文書を開き、そのコメントを選ぶ */
  async openReviewRow(row: ReviewRow) {
    const o = row.open;
    if (!o) return this.toast(tl('GitLab から開いたファイルは、開き直せません'), 'info');
    if (o.kind === 'compare') await this.openCompare(o.left, o.right);
    else await this.openPreview(o.path);
    const t = this.active;
    if (!isDocTab(t)) return;
    this.setPane('right', true);
    // 同じ指摘（保存したもの・取り込んだもの）があれば選ぶ。無ければ行へ移るだけ
    const c = t.comments.find((x) => x.id === row.c.id || x.sourceId === row.c.id);
    this.selectedCommentId = c?.id ?? null;
    await new Promise((r) => setTimeout(r, 120));
    this.controller()?.revealComment?.((c ?? { ...row.c, path: '' }) as ReviewComment);
  }

  /** 部品が受け取ったタブの値を変える（部品の中で prop を直接書き換えない） */
  patchTab<T extends Tab>(tab: T, patch: Partial<T>) {
    Object.assign(tab, patch);
  }

  /** 「ファイルまたはフォルダの選択」タブを開く（既にあればそこへ値を入れる） */
  openSelect(left = '', right = '') {
    const existing = this.tabs.find((t) => t.kind === 'select') as SelectTab | undefined;
    if (existing) {
      if (left) existing.left = left;
      if (right) existing.right = right;
      existing.version++;
      return this.activate(existing.id);
    }
    this.pushTab({
      id: newId('sel'),
      kind: 'select',
      title: tl('ファイルまたはフォルダの選択'),
      left: left || (this.selectedLeft ?? ''),
      right,
      leftReadonly: false,
      rightReadonly: false,
      filter: this.settings.folderMarkdownOnly ? 'md' : 'all',
      recursive: true,
      version: 0,
      diffIndex: -1,
      diffCount: 0,
    });
  }

  /** 選択タブの内容で比較を開始する。開始できたら選択タブを閉じる（WinMerge と同じ） */
  async runSelect(tab: SelectTab, view?: CompareView): Promise<string | null> {
    const l = tab.left.trim().replace(/^"|"$/g, '');
    const r = tab.right.trim().replace(/^"|"$/g, '');
    if (!l) return tl('左側（1 番目）のファイルまたはフォルダを指定してください');
    const [kl, kr] = await Promise.all([api.pathKind(l), r ? api.pathKind(r) : Promise.resolve('none' as const)]);
    if (kl === 'none') return tl('左側（1 番目）のパスが無効です');
    if (r && kr === 'none') return tl('右側（2 番目）のパスが無効です');
    if (r && kl !== kr) return tl('ファイルとフォルダは比較できません');
    const id = tab.id;
    if (kl === 'dir') {
      if (!r) return tl('右側（2 番目）のフォルダを指定してください');
      await this.openFolderCompare(l, r, { markdownOnly: tab.filter === 'md', recursive: tab.recursive });
    } else if (!r) {
      await this.openPreview(l);
    } else {
      await this.openCompare(l, r, view);
      const c = this.active;
      if (c?.kind === 'compare') c.readonly = { left: tab.leftReadonly, right: tab.rightReadonly };
    }
    // 開けなかったとき（読み込みの失敗など）は、選択画面を残して入力をやり直せるようにする
    if (this.activeId === id) return tl('開けませんでした。パスと、ファイルが使えるかを確かめてください');
    const idx = this.tabs.findIndex((t) => t.id === id);
    if (idx >= 0) this.tabs.splice(idx, 1);
    return null;
  }

  async openFolderCompare(left: string, right: string, opts: { markdownOnly?: boolean; recursive?: boolean } = {}) {
    const tab: FolderTab = {
      id: newId('fld'),
      kind: 'folder',
      title: `${basename(left)} ⇔ ${basename(right)}`,
      left,
      right,
      result: null,
      loading: true,
      error: '',
      selected: 0,
      show: { identical: true, different: true, leftOnly: true, rightOnly: true },
      version: 0,
      diffIndex: -1,
      diffCount: 0,
      extFilter: { mode: (opts.markdownOnly ?? this.settings.folderMarkdownOnly) ? 'md' : 'all', exts: '' },
      recursive: opts.recursive,
      base: { left, right },
    };
    this.pushTab(tab);
    this.remember('folder', [left, right]);
    await this.runFolderCompare(tab.id);
  }

  /** フォルダ比較の取得（タブごと。中止・取り直しで前の取得をやめる） */
  private folderJobs = new Map<string, GitLabJob>();

  /** フォルダ比較を中止する。画面はすぐ操作できるようにする（通信中の 1 回分の結果は捨てる） */
  cancelFolderCompare(id: string) {
    const job = this.folderJobs.get(id);
    if (!job?.cancel()) return;
    const t = this.tabs.find((x) => x.id === id) as FolderTab | undefined;
    if (!t) return;
    t.loading = false;
    t.progress = null;
    // 中身を出している途中の中止は、出せた分の一覧をそのまま残す
    if (t.expanding) t.expanding = false;
    else if (!t.result) t.error = tl('比較を中止しました（F5 で比べ直せます）');
    else this.toast(tl('比較を中止しました'), 'info', 2500);
    t.version++;
  }

  private folderOptions(t: FolderTab) {
    return {
      ...folderExtOptions(t.extFilter ?? { mode: this.settings.folderMarkdownOnly ? 'md' : 'all', exts: '' }),
      ignoreEol: this.settings.folderIgnoreEol,
      ignoreWhitespace: this.settings.ignoreWhitespace !== 'none',
      ignoreCase: this.settings.ignoreCase,
      recursive: t.recursive ?? true,
    };
  }

  /**
   * GitLab：片側にしか無いフォルダの中のファイルを一覧に足す（押したときだけ。1 フォルダずつ順に取得する）。
   * 足したファイルは「左のみ」「右のみ」として CSV にも出せる
   */
  async expandGitLabFolders(id: string, rels: string[]) {
    const t = this.tabs.find((x) => x.id === id) as FolderTab | undefined;
    if (!t?.gitlab || !t.result || t.result.complete || t.loading) return;
    if (t.demo) return this.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
    const done = new Set(t.expanded ?? []);
    const dirs = t.result.entries.filter((e) => e.isDir && (e.status === 'leftOnly' || e.status === 'rightOnly') && rels.includes(e.relPath) && !done.has(e.relPath));
    if (dirs.length === 0) return;
    const g = t.gitlab;
    const result = t.result;
    const sha = { l: rootSha(result.leftRoot), r: rootSha(result.rightRoot) };
    const options = this.folderOptions(t);
    const job = this.folderJobs.get(id) ?? createGitLabJob();
    this.folderJobs.set(id, job);
    const op = job.start();
    t.loading = true;
    t.expanding = true;
    t.error = '';
    t.progress = null;
    let added = 0;
    // 受け取ったファイルはためておき、1 秒ごとにまとめて一覧へ足す（1 フォルダごとに描き直すと、件数が多いほど遅くなる）
    const have = new Set(result.entries.map((e) => e.relPath));
    let pending: { files: FolderEntry[]; left: boolean; dir: string }[] = [];
    let flushedAt = Date.now();
    const flush = () => {
      if (pending.length === 0 || t.result !== result) return;
      result.entries = frozen(result.entries.concat(...pending.map((p) => p.files)));
      for (const p of pending) {
        if (p.left) result.summary.leftOnly += p.files.length;
        else result.summary.rightOnly += p.files.length;
      }
      t.expanded = [...(t.expanded ?? []), ...pending.map((p) => p.dir)];
      pending = [];
      flushedAt = Date.now();
      t.version++;
    };
    try {
      for (const d of dirs) {
        const left = d.status === 'leftOnly';
        const files = await api.gitlabFolderFiles(g.project, left ? sha.l : sha.r, (left ? g.path : (g.rightPath ?? g.path)).trim(), d.relPath, left, options, op, (p) => {
          if (job.isCurrent(op)) t.progress = p;
        });
        // 中止・比べ直しのあとに届いた結果は捨てる
        if (!job.isCurrent(op) || t.result !== result) return;
        const fresh = files.filter((f) => !have.has(f.relPath));
        for (const f of fresh) have.add(f.relPath);
        added += fresh.length;
        pending.push({ files: fresh, left, dir: d.relPath });
        if (Date.now() - flushedAt > 1000) flush();
      }
      flush();
      this.toast(added ? tl('{added} 件のファイルを一覧に追加しました', { added }) : tl('比べる対象のファイルはありませんでした'), 'info', 2500);
    } catch (e) {
      if (job.isCurrent(op)) this.toast(String(e).replace(/^Error: /, ''), 'error');
    } finally {
      // 中止・失敗しても、受け取れた分は一覧に残す
      flush();
      if (job.isCurrent(op)) {
        job.end(op);
        t.loading = false;
        t.progress = null;
        t.version++;
      }
      t.expanding = false;
    }
  }

  /** at：比べるコミット（フォルダを移ったとき、ブランチの最新を GitLab へ問い合わせ直さない） */
  async runFolderCompare(id: string, at?: { l: string; r: string }) {
    const t = this.tabs.find((x) => x.id === id) as FolderTab | undefined;
    if (!t) return;
    // ツアー用のサンプルは比べ直さない（通信しない）
    if (t.demo) return this.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
    t.loading = true;
    t.error = '';
    t.progress = null;
    const job = this.folderJobs.get(id) ?? createGitLabJob();
    this.folderJobs.set(id, job);
    const op = job.start();
    const onProgress = (p: LoadProgress) => {
      if (job.isCurrent(op)) t.progress = p;
    };
    try {
      const options = this.folderOptions(t);
      t.expanded = [];
      t.expanding = false;
      const g = t.gitlab;
      if (g) Object.assign(t, gitlabFolderLabels(g));
      const r = g
        ? await api.gitlabCompareFolders(g.project, at?.l || g.leftRef.trim(), at?.r || g.rightRef.trim(), g.path.trim(), g.rightPath === undefined ? null : g.rightPath.trim(), options, op, onProgress)
        : await api.compareFolders(t.left, t.right, options, op, onProgress);
      // 中止・取り直しで置き換えられた比較の結果は捨てる
      if (!job.isCurrent(op)) return;
      t.result = { ...r, entries: frozen(r.entries) };
    } catch (e) {
      if (!job.isCurrent(op)) return;
      t.error = String(e).replace(/^Error: /, '');
    } finally {
      if (job.isCurrent(op)) {
        job.end(op);
        t.loading = false;
        t.progress = null;
        t.version++;
      }
    }
  }

  /** フォルダ比較で親フォルダへ戻れるか（GitLab はリポジトリの先頭まで、ローカルはルートフォルダまで） */
  folderCanGoUp(t: FolderTab): boolean {
    // 左右で別のフォルダを比べているときは、選んだフォルダまで
    if (t.gitlab) return t.gitlab.rightPath === undefined ? t.gitlab.path !== '' : !!t.gitlab.top && t.gitlab.path !== t.gitlab.top.path;
    const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase();
    return !!t.base && norm(t.left) !== norm(t.base.left) && norm(t.right) !== norm(t.base.right);
  }

  /**
   * フォルダ比較の中で、下のフォルダ（rel：今のフォルダからの相対パス）へ入る。rel が null なら親フォルダへ戻る。
   * 新しいタブは開かず、同じタブのまま比べ直す
   */
  async moveFolderCompare(id: string, rel: string | null) {
    const t = this.tabs.find((x) => x.id === id) as FolderTab | undefined;
    if (!t || t.loading) return;
    if (t.demo) return this.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
    if (rel === null && !this.folderCanGoUp(t)) return;
    if (t.gitlab) {
      const g = t.gitlab;
      const move = (p: string) => (rel === null ? parentFolder(p) : p ? `${p}/${rel}` : rel);
      g.path = move(g.path);
      if (g.rightPath !== undefined) g.rightPath = move(g.rightPath);
      Object.assign(t, gitlabFolderLabels(g));
    } else {
      const join = (root: string) => root.replace(/[\\/]+$/, '') + '\\' + rel!.replace(/\//g, '\\');
      const up = (p: string) => dirname(p.replace(/[\\/]+$/, ''));
      t.left = rel === null ? up(t.left) : join(t.left);
      t.right = rel === null ? up(t.right) : join(t.right);
      t.title = `${basename(t.left)} ⇔ ${basename(t.right)}`;
    }
    t.selected = 0;
    const at = t.gitlab && t.result ? { l: rootSha(t.result.leftRoot), r: rootSha(t.result.rightRoot) } : undefined;
    t.result = null;
    await this.runFolderCompare(id, at);
  }

  /** GitLab の 2 つの版の同じフォルダを比べる（消えたフォルダ・増えたフォルダも 1 行で分かる） */
  async openGitLabFolderCompare(spec: GitLabFolderSpec) {
    const trim = (p: string) => p.replace(/^\/+|\/+$/g, '');
    const g: GitLabFolderSpec = { ...spec, path: trim(spec.path) };
    if (spec.rightPath !== undefined) {
      g.rightPath = trim(spec.rightPath);
      g.top = { path: g.path, rightPath: g.rightPath };
    }
    const tab: FolderTab = {
      id: newId('fld'),
      kind: 'folder',
      ...gitlabFolderLabels(g),
      result: null,
      loading: true,
      error: '',
      selected: 0,
      show: { identical: true, different: true, leftOnly: true, rightOnly: true },
      version: 0,
      diffIndex: -1,
      diffCount: 0,
      extFilter: { ...this.settings.gitlabFilter },
      gitlab: g,
    };
    this.pushTab(tab);
    await this.runFolderCompare(tab.id);
  }

  /** GitLab 画面を開く（既にあればそこへ移動） */
  openGitLab(mode?: 'file' | 'free' | 'mr') {
    const existing = this.tabs.find((t) => t.kind === 'gitlab' && !t.demo) as GitLabTab | undefined;
    if (existing) {
      if (mode) existing.mode = mode;
      return this.activate(existing.id);
    }
    this.pushTab({
      id: newId('gl'),
      kind: 'gitlab',
      title: 'GitLab',
      version: 0,
      diffIndex: -1,
      diffCount: 0,
      mode: mode ?? 'file',
      project: this.settings.gitlabProjects[0] ?? '',
      ref: '',
      filePath: '',
      leftRef: '',
      rightRef: '',
      tree: {},
      expanded: [],
      commits: [],
      commitsMore: false,
      commitsPage: 1,
      mrState: 'opened',
      mrSearch: '',
      mrs: null,
      mr: null,
    });
  }

  /** 使い方から：GitLab 画面のサンプル（読み込めたときの見た目。通信しない） */
  openGitLabSample(mode: 'file' | 'mr' = 'file') {
    let t = this.tabs.find((x) => x.kind === 'gitlab' && x.demo) as GitLabTab | undefined;
    if (!t) {
      t = sampleGitLabTab();
      this.tabs.push(t);
    }
    t.mode = mode;
    this.activeId = t.id;
  }

  /** エディタで入力したばかり（反映待ち）の内容を、すぐ文書へ反映する */
  flushEdits(t?: Tab) {
    if (t) this.controllers.get(t.id)?.flushEdits?.();
    else for (const c of this.controllers.values()) c.flushEdits?.();
  }

  async closeTab(id: string) {
    const t = this.tabs.find((x) => x.id === id);
    if (!t) return;
    this.flushEdits(t);
    if (isDocTab(t) && tabDirty(t) && !(await this.confirm(tl('保存せずに閉じますか？'), tl('「{title}」の変更は失われます', { title: t.title }), tl('保存せずに閉じる')))) return;
    if (isDocTab(t)) {
      void this.flushReview(t).then(() => {
        if (!this.tabs.some((x) => x.id === id)) {
          this.reviewBase.delete(id);
          this.reviewSaving.delete(id);
        }
      });
    }
    const idx = this.tabs.findIndex((x) => x.id === id);
    if (idx < 0) return;
    this.tabs.splice(idx, 1);
    this.controllers.delete(id);
    // 閉じたタブの GitLab 取得は要らないのでやめる
    this.folderJobs.get(id)?.cancel();
    this.folderJobs.delete(id);
    if (this.activeId === id) this.activeId = this.tabs[Math.min(idx, this.tabs.length - 1)]?.id ?? null;
  }

  async reloadActive() {
    const t = this.active;
    if (!t) return;
    if (t.kind === 'folder') {
      // 入力中のフォルダも確定して比べ直す
      const c = this.controller();
      return c?.recompare ? c.recompare() : this.runFolderCompare(t.id);
    }
    if (t.kind === 'select') return;
    if (t.kind === 'reviews') return this.loadReviewTable(t.id);
    if (t.kind === 'merge3') {
      if (t.demo) return;
      if (Object.keys(t.picks).length && !(await this.confirm(tl('衝突の選択を外して再読み込みしますか？'), tl('選んだ側（自分・相手・両方・元のまま）は外れます'), tl('再読み込み')))) return;
      for (const side of ['mine', 'base', 'theirs'] as const) {
        const d = t[side];
        if (d) t[side] = (await this.loadDoc(d.path)) ?? d;
      }
      t.picks = {};
      t.version++;
      return this.toast(tl('ファイルを再読み込みしました'), 'success', 2000);
    }
    if (t.kind === 'gitlab') {
      t.version++;
      return;
    }
    if (t.demo) return;
    this.flushEdits(t);
    if (tabDirty(t) && !(await this.confirm(tl('保存せずに再読み込みしますか？'), tl('編集した内容は失われます'), tl('再読み込み')))) return;
    if (t.kind === 'compare') {
      if (t.left) t.left = (await this.loadDoc(t.left.path)) ?? t.left;
      if (t.right) t.right = (await this.loadDoc(t.right.path)) ?? t.right;
    } else {
      t.doc = (await this.loadDoc(t.doc.path)) ?? t.doc;
    }
    t.version++;
    this.toast(tl('ファイルを再読み込みしました'), 'success', 2000);
  }

  /** 下のプレビュー差分ペインの表示／非表示を切り替える（テキスト比較は常に表示） */
  toggleDiffPane(t: CompareTab) {
    if (t.view === 'text') t.view = t.lastPane ?? (this.settings.defaultCompareView === 'inline' ? 'inline' : 'side');
    else {
      t.lastPane = t.view;
      t.view = 'text';
    }
  }

  swapSides(t: CompareTab) {
    [t.left, t.right] = [t.right, t.left];
    t.title = compareTitle(t.left, t.right);
    t.comments = t.comments.map((c) => ({ ...c, side: c.side === 'left' ? 'right' : c.side === 'right' ? 'left' : c.side }));
    t.reviewKey = `cmp:${t.left?.path ?? ''}|${t.right?.path ?? ''}`;
    t.version++;
    this.saveReviewSoon(t);
  }

  setDocText(tabId: string, side: 'left' | 'right' | 'single', text: string) {
    const t = this.tabs.find((x) => x.id === tabId);
    if (!t || !isDocTab(t)) return;
    const doc = t.kind === 'preview' ? t.doc : t[side as 'left' | 'right'];
    if (!doc) return;
    doc.text = text;
    doc.dirty = text !== doc.saved;
  }

  async saveActive() {
    const t = this.active;
    if (!isDocTab(t)) return;
    if (!this.settings.editMode) {
      this.toast(tl('編集モードが無効です（設定 → 一般 → 編集モード）'), 'warning');
      return;
    }
    // 入力したばかりの内容（エディタからの反映待ち）も保存する
    this.flushEdits(t);
    const docs = t.kind === 'preview' ? [t.doc] : [t.left, t.right];
    let saved = 0;
    for (const d of docs) {
      if (!d || !d.dirty) continue;
      if (isTourPath(d.path)) continue;
      if (isGitlabPath(d.path)) {
        this.toast(tl('GitLab のファイルは保存できません（読み取り専用）'), 'warning');
        continue;
      }
      // 開いた後にほかのアプリで変更されていたら、黙って上書きしない
      const now = await api.fileModified(d.path).catch(() => 0);
      if (d.modified && now && now !== d.modified && !(await this.confirm(tl('ほかで変更されています'), tl('「{name}」は開いた後にほかのアプリで変更されました。上書きすると、その変更は失われます（読み直すときは F5）', { name: d.name }), tl('上書き保存')))) continue;
      try {
        d.modified = await api.writeTextFile(d.path, d.text, d.encoding, d.bom, d.eol);
        d.saved = d.text;
        d.dirty = false;
        saved++;
      } catch (e) {
        this.toast(String(e), 'error', 6000);
      }
    }
    if (saved) this.toast(tl('{saved} ファイルを保存しました', { saved }), 'success', 2000);
    else this.toast(tl('保存する変更はありません'), 'info', 1800);
  }

  // ------------------------------------------------------------------ ツアー用サンプル
  /** ツアーで開いたタブと、ツアー開始時に表示していたタブ */
  private tourCtx: { prev: string | null; created: string[]; left: 'tree' | 'search' } | null = null;

  /**
   * ツアーの手順に必要な画面を用意する。比較・プレビュー・GitLab 画面を開いていなければ、
   * サンプル資料（メモリ上だけ）や GitLab 画面を開いて、実際の部品で説明できるようにする。
   * 戻り値：サンプルを使って表示しているか
   */
  tourPrepare(need: TourNeed | undefined): boolean {
    if (!this.tourCtx) this.tourCtx = { prev: this.activeId, created: [], left: this.leftView };
    const ctx = this.tourCtx;
    const a = this.active;
    if (need === 'compare') {
      if (a?.kind === 'compare' && a.left && a.right) return !!a.demo;
      let t = this.tabs.find((x) => x.kind === 'compare' && x.demo) as CompareTab | undefined;
      if (!t) {
        t = this.tourCompareTab();
        this.tabs.push(t);
        ctx.created.push(t.id);
      }
      this.activeId = t.id;
      return true;
    }
    if (need === 'preview') {
      if (a?.kind === 'preview') return !!a.demo;
      let t = this.tabs.find((x) => x.kind === 'preview' && x.demo) as PreviewTab | undefined;
      if (!t) {
        const doc = tourDoc(TOUR_RIGHT_NAME, TOUR_RIGHT);
        t = { id: newId('pv'), kind: 'preview', title: tl('サンプル：{name}', { name: doc.name }), doc, pview: 'preview', reviewKey: '', comments: [], diffIndex: -1, diffCount: 0, version: 0, demo: true };
        this.tabs.push(t);
        ctx.created.push(t.id);
      }
      this.activeId = t.id;
      return true;
    }
    if (need === 'merge3') {
      // 3 者比較のサンプル（元＝旧、自分＝新、相手＝別に直したもの）
      if (a?.kind === 'merge3' && a.mine && a.base && a.theirs) return !!a.demo;
      let t = this.tabs.find((x) => x.kind === 'merge3' && x.demo) as Merge3Tab | undefined;
      if (!t) {
        t = { id: newId('m3'), kind: 'merge3', title: '', mine: tourDoc(TOUR_RIGHT_NAME, TOUR_RIGHT), base: tourDoc(TOUR_LEFT_NAME, TOUR_LEFT), theirs: tourDoc(TOUR_THEIRS_NAME, TOUR_THEIRS), only: true, picks: {}, version: 0, diffIndex: -1, diffCount: 0, demo: true };
        t.title = tl('サンプル：{merge3Title}', { merge3Title: merge3Title(t) });
        this.tabs.push(t);
        ctx.created.push(t.id);
      }
      this.activeId = t.id;
      return true;
    }
    if (need === 'reviews') {
      // レビュー結果の一覧表のサンプル（比較のサンプルのコメントを並べる）
      let t = this.tabs.find((x) => x.kind === 'reviews' && x.demo) as ReviewTab | undefined;
      if (!t) {
        const cmp = this.tourCompareTab();
        const doc = `${TOUR_LEFT_NAME} ⇔ ${TOUR_RIGHT_NAME}`;
        const done = { ...cmp.comments[0], id: newId('c'), status: 'done' as const, response: tl('推奨と必須を書き分けました'), lineStart: 3, lineEnd: 3 };
        const rows: ReviewRow[] = [...cmp.comments, done].map((c) => ({ id: c.id, doc, where: '', open: null, from: '', c }));
        t = { id: newId('rv'), kind: 'reviews', title: tl('サンプル：レビュー一覧'), source: 'pc', folder: '', rows, loading: false, error: '', note: '', filter: emptyReviewFilter(), sort: { key: 'doc', desc: false }, version: 0, diffIndex: -1, diffCount: 0, demo: true };
        this.tabs.push(t);
        ctx.created.push(t.id);
      }
      this.activeId = t.id;
      return true;
    }
    if (need === 'gitlab-folder') {
      // GitLab のフォルダ比較のサンプル（通信しない）
      let t = this.tabs.find((x) => x.kind === 'folder' && x.demo) as FolderTab | undefined;
      if (!t) {
        const g: GitLabFolderSpec = { project: SAMPLE_PROJECT, leftRef: 'release/1.0', rightRef: 'develop', path: 'docs' };
        t = { id: newId('fld'), kind: 'folder', ...gitlabFolderLabels(g), title: tl('サンプル：フォルダ比較'), result: sampleFolderResult(), loading: false, error: '', selected: 0, show: { identical: true, different: true, leftOnly: true, rightOnly: true }, version: 0, diffIndex: -1, diffCount: 0, extFilter: { mode: 'all', exts: '' }, gitlab: g, demo: true };
        this.tabs.push(t);
        ctx.created.push(t.id);
      }
      this.activeId = t.id;
      return true;
    }
    if (need === 'gitlab-file' || need === 'gitlab-free' || need === 'gitlab-mr' || need === 'gitlab-mr-notes') {
      // GitLab に接続していなくても読み込めたときの画面を見せるため、サンプルの GitLab 画面を開く（通信しない）
      let t = this.tabs.find((x) => x.kind === 'gitlab' && x.demo) as GitLabTab | undefined;
      if (!t) {
        t = sampleGitLabTab();
        this.tabs.push(t);
        ctx.created.push(t.id);
      }
      t.mode = need === 'gitlab-file' ? 'file' : need === 'gitlab-free' ? 'free' : 'mr';
      // MR のコメント：取得したあとの「並べて読む」画面を見せる（戻ったときは変更ファイルへ）
      if (need === 'gitlab-mr-notes') {
        t.mrThreads ??= sampleMrThreads();
        t.mrView = 'comments';
      } else if (need === 'gitlab-mr') t.mrView = 'files';
      // 左右を個別に指定：ブランチもファイルも違う 2 つを選んだところを見せる
      if (need === 'gitlab-free' && !t.free) {
        t.free = { l: { ref: 'release/1.0', path: SAMPLE_FILE, sha: SAMPLE_FILE_HISTORY[2].id }, r: { ref: 'develop', path: SAMPLE_FILE, sha: SAMPLE_FILE_HISTORY[0].id } };
      }
      this.activeId = t.id;
      return true;
    }
    return false;
  }

  private tourCompareTab(): CompareTab {
    const left = tourDoc(TOUR_LEFT_NAME, TOUR_LEFT);
    const right = tourDoc(TOUR_RIGHT_NAME, TOUR_RIGHT);
    const cats = this.settings.categories;
    const now = new Date().toISOString();
    const comment = (i: number, side: 'left' | 'right', line: number, quote: string, body: string): ReviewComment => {
      const doc = side === 'left' ? left : right;
      const cat = cats[i % cats.length];
      return { id: newId('c'), side, path: doc.path, fileName: doc.name, lineStart: line, lineEnd: line, quote, categoryId: cat.id, categoryName: cat.name, author: this.settings.userName || 'reviewer', body, createdAt: now, status: 'open', origin: 'text' };
    };
    const lines = right.text.split('\n');
    const at = (s: string) => lines.findIndex((l) => l.includes(s)) + 1;
    return {
      id: newId('cmp'),
      kind: 'compare',
      title: tl('サンプル：{compareTitle}', { compareTitle: compareTitle(left, right) }),
      left,
      right,
      view: 'side',
      readonly: { left: true, right: true },
      reviewKey: '',
      comments: [
        comment(0, 'right', at('8GB'), tl('- メモリ 8GB 以上（推奨）'), tl('推奨と必須の違いを書いてください。')),
        comment(1, 'right', at('50MB'), tl('- 1 ファイルの大きさは 50MB まで'), tl('上限を上げた理由はありますか？')),
      ],
      diffIndex: -1,
      diffCount: 0,
      version: 0,
      demo: true,
    };
  }

  /** ツアーを終えたら、ツアーで開いたタブを閉じて元のタブへ戻る */
  tourCleanup() {
    // 検索のサンプルの結果を消して、前の検索を戻す
    this.endSearchDemo();
    const ctx = this.tourCtx;
    this.tourCtx = null;
    // 左の欄は、ツアーを始めたときの表示に戻す
    if (ctx) this.leftView = ctx.left;
    const created = new Set(ctx?.created ?? []);
    for (const t of this.tabs) if ((isDocTab(t) || t.kind === 'gitlab' || t.kind === 'folder' || t.kind === 'reviews' || t.kind === 'merge3') && t.demo) created.add(t.id);
    if (created.size === 0) return;
    this.tabs = this.tabs.filter((t) => !created.has(t.id));
    for (const id of created) this.controllers.delete(id);
    const prev = ctx?.prev;
    this.activeId = prev && this.tabs.some((t) => t.id === prev) ? prev : (this.tabs.at(-1)?.id ?? null);
  }

  // ------------------------------------------------------------------ 起動要求・ドロップ
  async handleLaunch(req: LaunchRequest | null) {
    if (!req) return;
    const [a, b] = req.paths;
    switch (req.kind) {
      case 'preview':
        if (a) await this.openPreview(a);
        break;
      case 'compare':
        if (a && b) await this.openCompare(a, b);
        break;
      case 'folderCompare':
        if (a && b) await this.openFolderCompare(a, b);
        break;
      case 'openFolder':
        if (a) this.update('treeRoot', a);
        break;
      case 'waitRight': {
        if (!a) break;
        // 右待ちのタブが既にあれば、そこへ右側として入れる（エクスプローラーで続けて「比較」した場合）
        const waiting = this.tabs.find((t) => t.kind === 'compare' && t.left && !t.right) as CompareTab | undefined;
        if (waiting && waiting.left?.path !== a) {
          await this.setCompareSide(waiting, 'right', a);
          this.activate(waiting.id);
        } else {
          await this.openCompare(a, null);
          this.toast(tl('右側のファイルを指定してください（ドラッグ＆ドロップ／ボタン／エクスプローラーの「比較」）'), 'info', 6000);
        }
        break;
      }
    }
  }

  async handleDrop(paths: string[], targetSide: 'left' | 'right' | Merge3Side | null) {
    if (paths.length === 0) return;
    const kinds = await Promise.all(paths.slice(0, 3).map((p) => api.pathKind(p)));
    const t = this.active;
    // 3 者比較：ドロップした欄（または空いている欄）へ入れる
    if (t?.kind === 'merge3' && !t.demo && kinds.every((k) => k === 'file')) {
      const sides = ['mine', 'base', 'theirs'] as const;
      const at = sides.find((s) => s === targetSide);
      if (at) return this.setMerge3Side(t.id, at, paths[0]);
      const empty = sides.filter((s) => !t[s]);
      for (let i = 0; i < Math.min(paths.length, empty.length); i++) await this.setMerge3Side(t.id, empty[i], paths[i]);
      if (empty.length) return;
    }
    // 3 つのファイル：3 者比較（左＝自分・中央＝元・右＝相手。違えば画面で入れ替える）
    if (paths.length === 3 && kinds.every((k) => k === 'file')) {
      await this.openMerge3(paths[0], paths[1], paths[2]);
      return this.toast(tl('3 者比較で開きました。左・中央・右の並びが違うときは、見出しの［入れ替え］で直せます'), 'info', 6000);
    }
    if (targetSide !== 'left' && targetSide !== 'right') targetSide = null;
    // 「ファイルまたはフォルダの選択」画面：ドロップした欄（または空いている欄）へ入れる
    if (t?.kind === 'select') {
      if (paths.length >= 2) [t.left, t.right] = [paths[0], paths[1]];
      else if (targetSide === 'right' || (!targetSide && t.left && !t.right)) t.right = paths[0];
      else t.left = paths[0];
      t.version++;
      return;
    }
    if (targetSide && t?.kind === 'compare' && kinds[0] === 'file') {
      return this.setCompareSide(t, targetSide, paths[0]);
    }
    if (paths.length >= 2) {
      if (kinds[0] === 'dir' && kinds[1] === 'dir') return this.openFolderCompare(paths[0], paths[1]);
      return this.openCompare(paths[0], paths[1]);
    }
    if (kinds[0] === 'dir') {
      this.update('treeRoot', paths[0]);
      this.setPane('left', true);
      return;
    }
    // 1 ファイルのみ：右待ちのタブがあれば右へ、なければリーディングモード
    const waiting = t?.kind === 'compare' && t.left && !t.right ? t : null;
    if (waiting) return this.setCompareSide(waiting, 'right', paths[0]);
    return this.openPreview(paths[0]);
  }

  // ------------------------------------------------------------------ 左側として選択
  async refreshSelectedLeft() {
    try {
      this.selectedLeft = await api.getSelectedLeft();
    } catch {
      this.selectedLeft = null;
    }
  }

  async selectLeft(path: string | null) {
    await api.setSelectedLeft(path);
    this.selectedLeft = path;
    if (path) this.toast(tl('左側として選択：{basename}（次に「比較」で右側を選びます）', { basename: basename(path) }), 'info');
  }

  async compareWithSelected(path: string) {
    await this.refreshSelectedLeft();
    const left = this.selectedLeft;
    if (!left || left === path) {
      await this.selectLeft(path);
      return;
    }
    await this.selectLeft(null);
    const [k1, k2] = await Promise.all([api.pathKind(left), api.pathKind(path)]);
    if (k1 === 'dir' && k2 === 'dir') return this.openFolderCompare(left, path);
    return this.openCompare(left, path);
  }

  // ------------------------------------------------------------------ コメント
  openCommentDialog(tabId: string, anchor: CommentAnchor, editing: ReviewComment | null = null) {
    this.contextMenu = null;
    this.commentDialog = { tabId, anchor, editing };
  }

  /** 直前に使った記入者（書記が同じ人の発言を続けて記録しやすいように。アプリ起動中のみ） */
  lastAuthor = $state('');

  /** コメント入力の記入者候補 */
  authorCandidates(t?: Tab | null): string[] {
    const fromDoc = isDocTab(t) ? t.comments.map((c) => c.author) : [];
    return [...new Set([this.settings.userName, ...this.settings.recentAuthors, ...fromDoc].map((a) => a?.trim()).filter(Boolean))];
  }

  /** 設定にない分類名のうち、この文書のコメントで使われているもの */
  extraCategoryNames(t?: Tab | null): string[] {
    if (!isDocTab(t)) return [];
    const known = new Set(this.settings.categories.map((c) => c.name));
    return [...new Set(t.comments.map((c) => c.categoryName).filter((n) => n && !known.has(n)))];
  }

  saveComment(
    tabId: string,
    anchor: CommentAnchor,
    input: { category: string; author?: string; body: string; status?: 'open' | 'done'; response?: string },
    editing: ReviewComment | null,
  ) {
    const t = this.tabs.find((x) => x.id === tabId);
    if (!isDocTab(t)) return;
    const body = input.body;
    const cat = resolveCategory(this.settings.categories, input.category, fileAlts);
    const author = input.author?.trim() || this.settings.userName;
    this.lastAuthor = author;
    if (author !== this.settings.userName && !this.settings.recentAuthors.includes(author)) {
      this.update('recentAuthors', [author, ...this.settings.recentAuthors].slice(0, 20));
    }
    if (editing) {
      const c = t.comments.find((x) => x.id === editing.id);
      if (c) {
        c.categoryId = cat.id;
        c.categoryName = cat.name;
        c.author = author;
        c.body = body;
        c.updatedAt = new Date().toISOString();
        if (input.status) c.status = input.status;
        if (input.response !== undefined && input.response !== (c.response ?? '')) {
          c.response = input.response || undefined;
          c.respondedBy = input.response ? this.settings.userName : undefined;
          c.respondedAt = input.response ? c.updatedAt : undefined;
        }
      }
    } else {
      const doc = anchor.side === 'single' && t.kind === 'preview' ? t.doc : t.kind === 'compare' ? t[anchor.side === 'left' ? 'left' : 'right'] : null;
      const c: ReviewComment = {
        id: newId('c'),
        side: anchor.side,
        path: doc?.path ?? '',
        fileName: doc?.name ?? '',
        lineStart: anchor.lineStart,
        lineEnd: anchor.lineEnd,
        quote: anchor.quote,
        categoryId: cat.id,
        categoryName: cat.name,
        author,
        body,
        createdAt: new Date().toISOString(),
        status: 'open',
        origin: anchor.origin,
      };
      t.comments.push(c);
      this.selectedCommentId = c.id;
      this.setPane('right', true);
    }
    this.saveReviewSoon(t);
  }

  deleteComment(t: DocTab, id: string) {
    this.deleteComments(t, [id]);
  }

  /** まとめて削除（一覧で複数選んだとき） */
  deleteComments(t: DocTab, ids: readonly string[]) {
    const s = new Set(ids);
    for (let i = t.comments.length - 1; i >= 0; i--) if (s.has(t.comments[i].id)) t.comments.splice(i, 1);
    if (this.selectedCommentId && s.has(this.selectedCommentId)) this.selectedCommentId = null;
    this.saveReviewSoon(t);
  }

  /** まとめて対応済み・未対応にする */
  setCommentsStatus(t: DocTab, ids: readonly string[], status: 'open' | 'done') {
    const s = new Set(ids);
    const now = new Date().toISOString();
    for (const c of t.comments) {
      if (s.has(c.id) && c.status !== status) {
        c.status = status;
        c.updatedAt = now;
      }
    }
    this.saveReviewSoon(t);
  }

  toggleDone(t: DocTab, id: string) {
    const c = t.comments.find((x) => x.id === id);
    if (c) {
      c.status = c.status === 'done' ? 'open' : 'done';
      c.updatedAt = new Date().toISOString();
    }
    this.saveReviewSoon(t);
  }

  /** 編集で行が増減したときに、コメントの行番号を動かす（TextDiffView から） */
  moveCommentLines(tabId: string, moved: readonly { id: string; lineStart: number; lineEnd: number }[]) {
    const t = this.tabs.find((x) => x.id === tabId);
    if (!isDocTab(t)) return;
    for (const m of moved) {
      const c = t.comments.find((x) => x.id === m.id);
      if (c) Object.assign(c, { lineStart: m.lineStart, lineEnd: m.lineEnd });
    }
    this.saveReviewSoon(t);
  }

  saveReviewSoon(t: DocTab) {
    if (t.demo) return;
    if (t.kind === 'compare' && (!t.left || !t.right)) return;
    const prev = this.reviewTimers.get(t.id);
    if (prev) clearTimeout(prev);
    this.reviewTimers.set(
      t.id,
      setTimeout(() => this.flushReview(t), 500),
    );
  }

  /** 保存してあるコメントとして覚える（読み込んだとき・保存したとき） */
  private setReviewBase(t: DocTab, comments: readonly ReviewComment[]) {
    this.reviewBase.set(t.id, { key: t.reviewKey, comments: new Map(comments.map((c) => [c.id, JSON.stringify(c)])) });
  }

  /**
   * コメントを保存する。足した・変えたコメントと消したコメントだけを送り、
   * ほかのウィンドウで同じ文書に付けたコメントは消さない（Rust 側で「ロック → 読み直す → 当てる → 書く」）。
   * 保存のあと、ほかのウィンドウの分も一覧に出す（その間にこちらで変えていなければ）
   */
  flushReview(t: DocTab): Promise<void> {
    const prev = this.reviewTimers.get(t.id);
    if (prev) clearTimeout(prev);
    this.reviewTimers.delete(t.id);
    if (t.demo) return Promise.resolve();
    if (t.kind === 'compare' && (!t.left || !t.right)) return Promise.resolve();
    const run = async () => {
      const key = t.reviewKey;
      const snap = $state.snapshot(t.comments) as ReviewComment[];
      const b = this.reviewBase.get(t.id);
      const base = b && b.key === key ? b.comments : new Map<string, string>();
      const ids = new Set(snap.map((c) => c.id));
      const upserts = snap.filter((c) => base.get(c.id) !== JSON.stringify(c));
      const deletes = [...base.keys()].filter((id) => !ids.has(id));
      try {
        const saved = await api.mergeReview(key, upserts, deletes);
        const live = this.tabs.find((x) => x.id === t.id);
        const same = !!live && isDocTab(live) && live.reviewKey === key && JSON.stringify($state.snapshot(live.comments)) === JSON.stringify(snap);
        if (same && live && isDocTab(live)) {
          if (JSON.stringify(saved) !== JSON.stringify(snap)) live.comments = saved;
          this.setReviewBase(live, saved);
        } else if (live && isDocTab(live) && live.reviewKey === key) {
          // 保存中にこちらで変えた分は、次の保存で送る（今回送った分だけを保存済みにする）
          this.setReviewBase(live, snap);
        }
      } catch (e) {
        this.toast(tl('コメントを保存できません：{e}', { e: String(e) }), 'error');
      }
    };
    const chain = (this.reviewSaving.get(t.id) ?? Promise.resolve()).then(run, run);
    this.reviewSaving.set(t.id, chain);
    return chain;
  }

  /** 保存待ちのコメントと設定を、すぐ書き出す（閉じる前） */
  flushAll(): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const t of this.tabs) if (isDocTab(t) && this.reviewTimers.has(t.id)) jobs.push(this.flushReview(t));
    jobs.push(...this.reviewSaving.values());
    if (this.settingsTimer) jobs.push(this.saveSettingsNow());
    jobs.push(this.settingsSaving);
    return Promise.all(jobs).then(() => undefined);
  }

  // ------------------------------------------------------------------ 差分を patch で書き出す
  /** patch に書く片側：手元の編集していないファイルはディスクから読み直す（改行コード・文字コードがファイルのまま） */
  private async patchSide(d: DocState): Promise<{ path: string; side: PatchSide }> {
    const g = parseGitlabDocPath(d.path);
    if (!g && !isTourPath(d.path) && !d.dirty) {
      const [doc, bytes] = await Promise.all([api.readTextFile(d.path), api.readFileBytes(d.path)]);
      return { path: await repoRelPath(d.path), side: { text: doc.binary ? null : doc.text, encoding: doc.encoding, bom: doc.bom, bytes } };
    }
    // GitLab のファイル・編集中の文書：表示中の文字を元の改行コード・文字コードに戻す
    const text = restoreEols(d.text, d.eol, g && !d.dirty ? d.eols : undefined);
    const bytes = await api.encodeText(text, d.encoding, d.bom);
    return { path: g ? g.filePath : isTourPath(d.path) ? d.name : await repoRelPath(d.path), side: { text, encoding: d.encoding, bom: d.bom, bytes } };
  }

  /** テキスト比較の差分（左が旧・右が新）を git diff と同じ形の patch で保存する。保存前の編集も含む */
  async exportPatch(t: CompareTab) {
    if (!t.left || !t.right) return this.toast(tl('左右のファイルを開くと、差分を書き出せます'), 'info', 2500);
    try {
      const [l, r] = await Promise.all([this.patchSide(t.left), this.patchSide(t.right)]);
      const opts = this.settings.patchBeta;
      const parts = await buildPatch([{ oldPath: l.path, newPath: r.path, old: l.side, new: r.side }], opts);
      if (!parts.length) return this.toast(opts.eol ? tl('差異はありません') : tl('差異はありません（改行コードだけの違いは含めません）'), 'info', 2500);
      const saved = await api.exportPatch(patchFileName(basename(r.path)), parts);
      if (saved) this.toast(tl('書き出しました：{saved}', { saved }), 'success', 5000);
    } catch (e) {
      this.toast(String(e), 'error');
    }
  }

  /**
   * フォルダ比較で表示中のファイルの差分をまとめて patch で保存する（手元のフォルダだけ。GitLab は通信が増えるため対象外）。
   * 差異・左のみ・右のみのファイルを 1 件ずつ読む
   */
  async exportFolderPatch(tab: FolderTab, entries: FolderEntry[]) {
    const r = tab.result;
    if (!r) return;
    if (tab.gitlab) return this.toast(tl('GitLab のフォルダ比較では書き出せません。ファイルを比較で開いて書き出してください'), 'info', 4000);
    const list = entries.filter((e) => !e.isDir && (e.status === 'different' || e.status === 'leftOnly' || e.status === 'rightOnly')).map((e) => ({ relPath: e.relPath, status: e.status }));
    const join = (root: string, rel: string) => root.replace(/[\\/]+$/, '') + '\\' + rel.replace(/\//g, '\\');
    const skipped: string[] = [];
    // 片側にしかないフォルダは 1 行で出るので、中のファイル（比べている拡張子のもの）をたどって加える
    if (tab.recursive ?? true) {
      const ext = tab.extFilter ?? { mode: this.settings.folderMarkdownOnly ? 'md' : 'all', exts: '' };
      const seen = new Set(list.map((e) => e.relPath));
      for (const e of entries) {
        if (!e.isDir || (e.status !== 'leftOnly' && e.status !== 'rightOnly')) continue;
        const root = e.status === 'leftOnly' ? r.leftRoot : r.rightRoot;
        const found = await filesUnder(e.relPath, (rel) => api.listDir(join(root, rel), true), (name) => extMatches(name, ext));
        skipped.push(...found.failed);
        for (const relPath of found.files) {
          if (seen.has(relPath)) continue;
          seen.add(relPath);
          list.push({ relPath, status: e.status });
        }
      }
    }
    const note = () => (skipped.length ? tl('。読めなかった {length} 件（大きすぎるなど）は含めていません', { length: skipped.length }) : '');
    const log = () => void (skipped.length && api.writeLog('patch の書き出し', tl('読めなかったもの：{join}', { join: skipped.join(', ') })));
    if (list.length === 0) {
      log();
      return this.toast(tl('書き出す差異がありません{note}', { note: note() }), skipped.length ? 'warning' : 'info', skipped.length ? 5000 : 1500);
    }
    if (list.length > 50) this.toast(tl('{length} 件のファイルを読んでいます…', { length: list.length }), 'info', 2500);
    const read = async (path: string): Promise<PatchSide> => {
      const [doc, bytes] = await Promise.all([api.readTextFile(path), api.readFileBytes(path)]);
      return { text: doc.binary ? null : doc.text, encoding: doc.encoding, bom: doc.bom, bytes };
    };
    const files: PatchFile[] = [];
    for (const e of list) {
      try {
        const rel = e.relPath.replace(/\\/g, '/');
        const old = e.status === 'rightOnly' ? null : await read(join(r.leftRoot, e.relPath));
        const neu = e.status === 'leftOnly' ? null : await read(join(r.rightRoot, e.relPath));
        files.push({ oldPath: rel, newPath: rel, old, new: neu });
      } catch {
        skipped.push(e.relPath);
      }
    }
    try {
      const opts = this.settings.patchBeta;
      const parts = await buildPatch(files, opts);
      if (!parts.length) {
        log();
        return this.toast(tl('書き出す差異がありません{p}{note}', { p: opts.eol ? '' : tl('（改行コードだけの違いは含めません）'), note: note() }), skipped.length ? 'warning' : 'info', skipped.length ? 5000 : 3000);
      }
      const saved = await api.exportPatch(patchFileName(basename(tab.right.replace(/[\\/]+$/, '')) || 'folder'), parts);
      if (!saved) return;
      this.toast(tl('書き出しました（{patchFileCount} ファイル）：{saved}{note}', { patchFileCount: patchFileCount(parts), saved, note: note() }), skipped.length ? 'warning' : 'success', 6000);
      log();
    } catch (e) {
      this.toast(String(e), 'error');
    }
  }
  /** コメントを Markdown で書き出す。ids を渡すと、そのコメントだけ */
  async exportComments(t: DocTab, toClipboard = false, ids?: readonly string[]) {
    const s = ids ? new Set(ids) : null;
    const all = $state.snapshot(t.comments) as ReviewComment[];
    const md = buildCommentsMarkdown(s ? all.filter((c) => s.has(c.id)) : all, {
      title: t.title,
      leftPath: t.kind === 'compare' && t.left ? displayPath(t.left.path) : undefined,
      rightPath: t.kind === 'compare' && t.right ? displayPath(t.right.path) : undefined,
      singlePath: t.kind === 'preview' ? displayPath(t.doc.path) : undefined,
      reviewer: this.settings.userName,
      categories: this.settings.categories,
    });
    if (toClipboard) {
      await navigator.clipboard.writeText(md);
      this.toast(tl('コメント一覧（Markdown）をクリップボードにコピーしました'), 'success');
      return;
    }
    try {
      const docPath = t.kind === 'preview' ? t.doc.path : (t.right ?? t.left)?.path;
      const dir = this.settings.reviewFolder || (docPath && !isGitlabPath(docPath) && !isTourPath(docPath) ? dirname(docPath) : '');
      const saved = await api.exportMarkdown(exportFileName(t.kind === 'preview' ? t.doc.name : t.title), md, dir || null);
      if (saved) this.toast(tl('書き出しました：{saved}', { saved }), 'success', 5000);
    } catch (e) {
      this.toast(String(e), 'error');
    }
  }

  // ------------------------------------------------------------------ 過去の指摘（レビュー md）の取り込み
  /** 開いたときに見つかった過去のレビュー md（タブ ID ごと。取り込むか閉じると消える） */
  reviewOffers = $state<Record<string, { path: string; name: string }[]>>({});

  /** 取り込み先の文書（比較なら side の側、プレビューなら本文） */
  private importTarget(t: DocTab, side: 'left' | 'right'): ImportTarget | null {
    if (t.kind === 'preview') return { side: 'single', path: t.doc.path, fileName: t.doc.name, text: t.doc.text };
    const d = t[side];
    return d ? { side, path: d.path, fileName: d.name, text: d.text } : null;
  }

  /**
   * 文書に対応するレビュー md（「名前_レビュー_日付.md」）を探す。新しい順。
   * 探す場所：指定したフォルダ → 設定の保存先フォルダ → 文書と同じフォルダ。
   */
  async findReviewFiles(t: DocTab, side: 'left' | 'right', dir?: string): Promise<{ path: string; name: string }[]> {
    const target = this.importTarget(t, side);
    const local = target && !isGitlabPath(target.path) && !isTourPath(target.path) ? dirname(target.path) : '';
    const docName = target?.fileName ?? '';
    const dirs = dir ? [dir] : [...new Set([this.settings.reviewFolder, local].filter(Boolean))];
    const found = new Map<string, { path: string; name: string; modified: number; own: boolean }>();
    for (const d of dirs) {
      try {
        for (const e of await api.listDir(d, true)) {
          if (e.isDir) continue;
          const own = isReviewFileFor(docName, e.name);
          // フォルダを指定したときは、ほかの文書のレビュー md も候補に出す（名前の合うものが先）
          if (own || (dir && isReviewFileName(e.name))) found.set(e.path.toLowerCase(), { path: e.path, name: e.name, modified: e.modified, own });
        }
      } catch {
        /* 見つからないフォルダは飛ばす */
      }
    }
    return [...found.values()].sort((a, b) => Number(b.own) - Number(a.own) || b.name.localeCompare(a.name) || b.modified - a.modified).map(({ path, name }) => ({ path, name }));
  }

  /** 設定がオンなら、開いた文書の過去のレビュー md を探して取り込みを提案する */
  async offerPastReviews(t: DocTab) {
    if (!this.settings.reviewImportAuto || t.demo) return;
    const files = await this.findReviewFiles(t, this.settings.reviewImportSide);
    // すでに取り込んだファイルは提案しない
    const done = new Set(t.comments.map((c) => c.importedFrom).filter(Boolean));
    const rest = files.filter((f) => !done.has(f.name));
    if (rest.length) this.reviewOffers[t.id] = rest;
  }

  dismissReviewOffer(tabId: string) {
    delete this.reviewOffers[tabId];
  }

  /** レビュー md を読み、コメントへ取り込む（同じ指摘は状態と対応内容を更新） */
  async importReviewFile(t: DocTab, path: string, side: 'left' | 'right' = this.settings.reviewImportSide) {
    const target = this.importTarget(t, side);
    if (!target) return this.toast(tl('取り込み先の文書が開かれていません'), 'warning');
    let md: string;
    try {
      md = (await api.readTextFile(path)).text;
    } catch (e) {
      return this.toast(tl('読み込めません：{e}', { e: String(e) }), 'error');
    }
    if (!looksLikeReviewMarkdown(md)) return this.toast(tl('このアプリで書き出したコメント一覧ではありません'), 'warning', 5000);
    const parsed = parseReviewMarkdown(md);
    const live = this.tabs.find((x) => x.id === t.id);
    if (!isDocTab(live)) return;
    const r = mergeImported(live.comments, parsed, target, {
      sourceName: basename(path),
      newId: () => newId('c'),
      categoryIdOf: (name) => resolveCategory(this.settings.categories, name, fileAlts).id,
    });
    this.dismissReviewOffer(t.id);
    this.saveReviewSoon(live);
    this.setPane('right', true);
    if (r.added + r.updated === 0) return this.toast(tl('新しい指摘や、状態・対応の変更はありませんでした'), 'info', 5000);
    const sideText = target.side === 'single' ? '' : target.side === 'left' ? tl('（左・旧へ）') : tl('（右・新へ）');
    const parts = [tl('追加 {added} 件{sideText}', { added: r.added, sideText }), tl('更新 {updated} 件', { updated: r.updated })];
    if (r.notFound) parts.push(tl('位置が見つからず元の行に付けた {notFound} 件', { notFound: r.notFound }));
    this.toast(tl('過去の指摘を取り込みました：{join}', { join: parts.join(tl('・')) }), 'success', 6000);
  }

  /**
   * MR のコメントを、開いているその MR の比較（左：マージ先・右：変更後）へ取り込む。
   * 同じコメントは二重に入れず、解決済み・返信の変化だけを反映する。GitLab へは何も送らない
   */
  applyMrComments(threads: GitLabMrThread[], src: MrSource & { baseSha: string }): { added: number; updated: number; tabs: number } {
    const r = { added: 0, updated: 0, tabs: 0 };
    const cat = resolveCategory(this.settings.categories, '');
    for (const t of this.tabs) {
      if (t.kind !== 'compare') continue;
      let hit = false;
      for (const side of ['left', 'right'] as const) {
        const d = t[side];
        const g = d ? parseGitlabDocPath(d.path) : null;
        if (!d || !g || g.project !== src.project || g.sha !== (side === 'left' ? src.baseSha : src.headSha)) continue;
        const parsed = toComments(threads, side, g.filePath, d.text, src, cat.name);
        if (!parsed.length) continue;
        const m = mergeImported(t.comments, parsed, { side, path: d.path, fileName: d.name, text: d.text }, {
          sourceName: mrSourceName(src.iid),
          newId: () => newId('c'),
          categoryIdOf: (name) => resolveCategory(this.settings.categories, name, fileAlts).id,
        });
        r.added += m.added;
        r.updated += m.updated;
        hit = true;
      }
      if (hit) {
        r.tabs++;
        this.saveReviewSoon(t);
      }
    }
    if (r.added) this.setPane('right', true);
    return r;
  }

  /** ファイルを選んで取り込む */
  async pickAndImportReview(t: DocTab, side?: 'left' | 'right') {
    const [p] = await api.pickPaths(false, false, tl('取り込むコメント一覧（レビュー md）を選択'));
    if (p) await this.importReviewFile(t, p, side);
  }

  // ------------------------------------------------------------------ 操作
  controller(): ViewController | undefined {
    return this.activeId ? this.controllers.get(this.activeId) : undefined;
  }

  openMenu(x: number, y: number, items: MenuItem[] | (() => MenuItem[]), anchor?: Element) {
    this.contextMenu = { x, y, items, anchor };
  }

  zoom(kind: 'code' | 'preview', delta: number | 'reset') {
    const key = kind === 'code' ? 'codeZoom' : 'previewZoom';
    const cur = this[key];
    this[key] = delta === 'reset' ? 100 : Math.min(300, Math.max(50, cur + delta));
  }

  get isTauri() {
    return isTauri;
  }
}

/** ツアー用：サンプルの GitLab 画面（読み込めたときの見た目。通信しない） */
function sampleGitLabTab(): GitLabTab {
  return {
    id: newId('gl'),
    kind: 'gitlab',
    title: tl('サンプル：GitLab'),
    version: 0,
    diffIndex: -1,
    diffCount: 0,
    mode: 'file',
    project: SAMPLE_PROJECT,
    ref: 'main',
    base: 'main',
    filePath: SAMPLE_FILE,
    leftRef: SAMPLE_FILE_HISTORY[1].id,
    rightRef: SAMPLE_FILE_HISTORY[0].id,
    tree: structuredClone(SAMPLE_TREE),
    expanded: ['docs'],
    commits: structuredClone(SAMPLE_FILE_HISTORY),
    commitsMore: false,
    commitsPage: 1,
    mrState: 'opened',
    mrSearch: '',
    mrs: structuredClone(SAMPLE_MRS),
    mr: structuredClone(SAMPLE_MR_DETAIL),
    histView: 'graph',
    graph: structuredClone(SAMPLE_COMMITS),
    graphMore: false,
    graphPage: 1,
    heads: structuredClone(SAMPLE_HEADS),
    demo: true,
  };
}

function merge3Title(t: Merge3Tab): string {
  const name = t.base?.name ?? t.mine?.name ?? t.theirs?.name;
  return name ? tl('3 者比較：{name}', { name }) : tl('3 者比較');
}

function tourDoc(name: string, text: string): DocState {
  return { path: TOUR_PREFIX + name, name, text, saved: text, encoding: 'UTF-8', bom: false, eol: 'LF', modified: 0, dirty: false };
}

/** GitLab のフォルダ比較：タブ名と、左右の表示用の文字列（プロジェクト@版:フォルダ） */
export function gitlabFolderLabels(g: GitLabFolderSpec): { title: string; left: string; right: string } {
  const rp = g.rightPath ?? g.path;
  const name = (p: string) => basename(p) || basename(g.project);
  const at = (ref: string, p: string) => `${g.project}@${ref.trim()}:${p || '/'}`;
  const title = rp === g.path ? `${name(g.path)}（GitLab）` : `${name(g.path)} ⇔ ${name(rp)}（GitLab）`;
  return { title, left: at(g.leftRef, g.path), right: at(g.rightRef, rp) };
}

export function tabDirty(t: Tab): boolean {
  if (t.kind === 'compare') return !!(t.left?.dirty || t.right?.dirty);
  if (t.kind === 'preview') return t.doc.dirty;
  return false;
}

export function compareTitle(l: DocState | null, r: DocState | null): string {
  if (l && r) return l.name === r.name ? tl('{name}（比較）', { name: l.name }) : `${l.name} ⇔ ${r.name}`;
  return tl('{p}（右側を指定）', { p: (l ?? r)?.name ?? tl('新しい比較') });
}

export const app = new AppState();

/**
 * 右クリックメニューの［辞書に追加…］。選んだ文字を表記チェックの辞書の「誤」に入れて開く
 * （選んでいないとき・長すぎるときは押せない）
 */
export function dictItem(sel: string): MenuItem {
  const s = sel.replace(/\s+/g, ' ').trim();
  const ok = !!s && s.length <= 100;
  return {
    label: ok && s.length <= 20 ? tl('「{text}」を辞書に追加…', { text: s }) : tl('選んだ文字を辞書に追加…'),
    icon: 'book',
    disabled: !ok,
    action: () => app.openDictionary(s),
  };
}
