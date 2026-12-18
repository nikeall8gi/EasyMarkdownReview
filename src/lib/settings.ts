/** 設定項目の定義と既定値 */
import { defaultExtFilter, sanitizeExtFilter, type ExtFilter } from './fileFilter';
import { sanitizeColWidths } from './colWidths';
import { COMMA_LIMIT_RANGE, DEFAULT_NOTATION, migrateDictionary, SENTENCE_LENGTH_RANGE, type NotationOptions } from './notation';
import { tk, tl } from './i18n.svelte';

export interface Category {
  id: string;
  name: string;
  color: string;
}

export interface RecentItem {
  kind: 'compare' | 'preview' | 'folder';
  paths: string[];
  at: number;
}

export interface Settings {
  userName: string;
  categories: Category[];
  editMode: boolean;
  theme: 'system' | 'light' | 'dark';
  /** 利用者がテーマを選んだことがあるか（既定をライトに変えたとき、選んでいない人だけライトにするため） */
  themeChosen: boolean;
  uiFontFamily: string;
  /** 既定フォントの版（2＝Meiryo UI／Cascadia Mono／メイリオ） */
  fontDefaultsVer: number;
  uiFontSize: number;
  codeFontFamily: string;
  codeFontSize: number;
  previewFontFamily: string;
  previewFontSize: number;
  wordWrap: boolean;
  blinkMode: 'off' | 'finite' | 'infinite';
  diffColors: 'red' | 'redgreen';
  /** プレビュー差分で、追加した文字に下線を付けるか */
  insUnderline: boolean;
  mermaidAutoFix: boolean;
  mermaidLook: 'classic' | 'neo';
  mermaidLayout: 'dagre' | 'elk';
  ignoreWhitespace: 'none' | 'change' | 'all';
  ignoreCase: boolean;
  ignoreBlankLines: boolean;
  collapseUnchanged: boolean;
  defaultCompareView: 'text' | 'side' | 'inline';
  folderMarkdownOnly: boolean;
  /** フォルダ比較の表示：ツリー表示・空フォルダ */
  folderView: { tree: boolean; empty: boolean };
  folderIgnoreEol: boolean;
  /** 旧設定（フォルダツリーですべてのファイルを表示）。treeFilter へ移行済み */
  /** フォルダツリーの拡張子の絞り込み */
  treeFilter: ExtFilter;
  /** GitLab のフォルダツリー・変更ファイル一覧の拡張子の絞り込み */
  gitlabFilter: ExtFilter;
  treeRoot: string;
  recent: RecentItem[];
  leftPanelWidth: number;
  rightPanelWidth: number;
  showLeftPanel: boolean;
  showRightPanel: boolean;
  markdownBreaks: boolean;
  helpSeen: boolean;
  // ---- 表示メニュー（WinMerge の「表示」メニュー相当）
  /** 同じ行を折りたたむときに差分の前後へ残す行数（Diff コンテキスト） */
  diffContext: number;
  showWhitespace: boolean;
  showEol: boolean;
  /** 行内の差異（文字単位）を強調する */
  inlineDiff: boolean;
  showLineNumbers: boolean;
  syntaxHighlight: boolean;
  showMenuBar: boolean;
  showToolbar: boolean;
  showStatusBar: boolean;
  showTabBar: boolean;
  showLocationPane: boolean;
  /** コメントの記入者として最近使った名前（ユーザー名以外） */
  recentAuthors: string[];
  /** 比較画面の下のプレビュー差分ペインの高さ（比較画面に対する割合 0.15〜0.85） */
  diffPaneRatio: number;
  /** テキスト比較（差分ビュー）の左側の幅（割合 0.15〜0.85） */
  textSplitRatio: number;
  /** プレビュー差分（並列）の左側の幅（割合 0.15〜0.85）。テキスト比較とは独立 */
  previewSplitRatio: number;
  /** 1 ファイルの分割表示（ソースとプレビュー）のソース側の幅（割合 0.15〜0.85） */
  singleSplitRatio: number;
  /** プレビュー（単一・見え消し・新のみ）の本文を横いっぱいに表示する。オフなら読みやすい幅に抑えて中央に置く */
  previewWide: boolean;
  /** プレビュー差分ペインで差分のあるブロックだけを表示する */
  diffPaneDiffOnly: boolean;
  /** テキスト比較のスクロールにプレビュー差分ペインを追従させる */
  diffPaneFollow: boolean;
  // ---- GitLab 連携（トークン・パスワードはここに保存しない）
  /** GitLab の URL（例: https://gitlab.example.co.jp） */
  gitlabUrl: string;
  /** 最近使った GitLab のプロジェクト（group/repo） */
  gitlabProjects: string[];
  /** ID・パスワードでのログインに使う OAuth アプリケーション ID（管理者から指定された場合のみ） */
  gitlabClientId: string;
  /** GitLab 画面の左の欄（ツリー・マージリクエストの一覧）の幅（割合 0.15〜0.85） */
  gitlabSplitRatio: number;
  /** GitLab の履歴・ブランチの流れの列の幅（表.列 → px）。無い列は既定の幅 */
  gitlabColWidths: Record<string, number>;
  /** ブランチの流れで、今のブランチを一番左の列に置く */
  gitlabGraphPin: boolean;
  /** エクスプローラー（右クリック・ファイルを渡して起動）で開いたとき：new＝新しいウィンドウ、tab＝起動中のウィンドウのタブ */
  shellOpenWindow: 'new' | 'tab';
  /** マージリクエストの変更ファイルを選んだら、下にプレビュー差分を出す */
  gitlabMrPreview: boolean;
  /** そのプレビュー差分の表示 */
  gitlabMrPreviewMode: 'side' | 'inline' | 'new';
  /** Markdown のプレビュー差分を、見た目（preview）で出すかコード（code）で出すか。Markdown 以外はいつもコード */
  gitlabMrPreviewView: 'preview' | 'code';
  /** 変更ファイルの一覧とプレビューの境目（プレビューの高さの割合 0.15〜0.85） */
  gitlabMrPreviewRatio: number;
  /** MR のコード表示で、変わっていない行も畳まずに全体を出す（既定は差分の前後だけ） */
  gitlabMrPreviewWhole: boolean;
  /** MR のプレビューで、最後の差分から Alt+↓ を押したとき：次のファイル（next）か、同じファイルの最初の差分（top）。既定は次のファイル */
  gitlabMrDiffEnd: 'next' | 'top';
  /** MR の差分一覧・差分の箇所・カーソルのある行に、変えたコミットの件名を出す（Git を使うときだけ。既定はオン） */
  commitNotes: boolean;
  /** GitLens：変わった所の上に件名（Git CodeLens。既定はオン） */
  gitCodeLens: boolean;
  /** GitLens：カーソルのある行の行末に件名（Inline Blame。既定はオン） */
  gitInlineBlame: boolean;
  /** GitLens：カーソルのある行を灰色の枠で囲む（既定はオフ） */
  gitLineFrame: boolean;
  /** GitLens：左（旧）の件名を求めるとき、さかのぼるコミットの数（0 / 64 / 256 / 1024。0 で求めない。既定は 256） */
  gitOldDepth: number;
  /** 色分けの言語の割り当て（拡張子またはファイル名 → 言語の名前。「なし」で色分けしない） */
  syntaxMap: Record<string, string>;
  /** ブランチの流れで、今のブランチに含まれるコミットだけを出す */
  gitlabGraphOnly: boolean;
  /** ファイルの履歴で、基準のブランチに入っていないコミットだけを出す（［このブランチのみ］。既定はオン） */
  gitlabOwnOnly: boolean;
  /** ［このブランチのみ］の基準のブランチ（プロジェクト、またはプロジェクトとブランチ → 基準）。無ければ既定のブランチ */
  gitlabBases: Record<string, string>;
  /** GitLab から取得した一覧を PC に保存し、次から使う（ディスクのキャッシュ。既定はオン） */
  gitlabCache: boolean;
  /** GitLab から Git で受け取る（ブランチ・フォルダ・ファイルの中身・ブランチの流れ・フォルダ比較。既定はオン） */
  gitCompare: boolean;
  /** GitLab へ同時に送る API の要求の数（1〜3。既定は 1）。Git の受け取りは数えない */
  gitlabParallel: number;
  /** はじめての起動で、Git のダウンロードを勧めたか */
  gitAsked: boolean;
  /** patch の書き出しの β 版の機能（既定はすべて切） */
  patchBeta: { renames: boolean; binary: boolean; eol: boolean };
  /** GitLab 以外の一覧（フォルダ比較など）の列の幅（表.列 → px）。無い列は既定の幅 */
  colWidths: Record<string, number>;
  /** メモリのモード（standard: 8GB の PC 向けの上限／large: 16GB 以上の PC で上限を大きく） */
  memoryMode: 'standard' | 'large';
  /** 同時に動かす処理の数（使用 Core。1〜PC の論理 CPU の数。既定 4）。フォルダ比較・検索・GitLab の先読みに使う */
  cores: number;
  /** MR を選んだら、変更ファイルの中身を一覧の順に先読みする（Git で受け取るときだけ。既定はオン） */
  gitlabPrefetch: boolean;
  // ---- 過去の指摘（書き出したレビュー md）の取り込み
  /** 文書を開いたとき、過去のレビュー md を探して取り込みを提案する */
  reviewImportAuto: boolean;
  /** レビュー md を保存・検索するフォルダ（空なら文書と同じフォルダ） */
  reviewFolder: string;
  /** 比較のとき、過去の指摘を付ける側（left＝旧、right＝新） */
  reviewImportSide: 'left' | 'right';
  /** 画面の言語（ja・en・追加した言語パックの記号。空なら Windows の言語に合わせる） */
  language: string;
  // ---- 表記チェック
  notation: NotationOptions;
}

/** 既定のフォント（画面＝Meiryo UI、テキスト比較＝Cascadia Mono、プレビュー＝メイリオ）。いずれも Windows 標準搭載 */
export const DEFAULT_FONTS = {
  ui: '"Meiryo UI", "Segoe UI", sans-serif',
  code: '"Cascadia Mono", "BIZ UDGothic", monospace',
  preview: 'Meiryo, "Segoe UI", sans-serif',
};
export const DEFAULT_FONT_SIZES = { ui: 14, code: 15, preview: 15 };
/** 以前の既定フォント（変更していない人を新しい既定に移す） */
const OLD_DEFAULT_FONTS = {
  ui: '"Segoe UI Variable Text", "Segoe UI", "Yu Gothic UI", "Meiryo UI", sans-serif',
  code: '"BIZ UDGothic", "Cascadia Mono", Consolas, "MS Gothic", monospace',
  preview: '"BIZ UDPGothic", "Yu Gothic UI", "Segoe UI", Meiryo, sans-serif',
};

/** フォントの選択肢（いずれも Windows に入っていることが多いもの。この PC に無いものは選択画面で選べなくする） */
export interface FontChoice {
  label: string;
  value: string;
}
const ui = (fam: string) => `${fam}, "Segoe UI", sans-serif`;
const mono = (fam: string) => `${fam}, "BIZ UDGothic", monospace`;
export const FONT_CHOICES: Record<'ui' | 'code' | 'preview', FontChoice[]> = {
  ui: [
    { label: tk('Meiryo UI（標準）'), value: DEFAULT_FONTS.ui },
    { label: tk('メイリオ'), value: ui('Meiryo') },
    { label: 'Yu Gothic UI', value: ui('"Yu Gothic UI"') },
    { label: tk('游ゴシック'), value: ui('"Yu Gothic Medium", "Yu Gothic"') },
    { label: 'Segoe UI Variable', value: '"Segoe UI Variable Text", "Segoe UI", "Yu Gothic UI", sans-serif' },
    { label: tk('BIZ UDPゴシック'), value: ui('"BIZ UDPGothic"') },
    { label: 'MS UI Gothic', value: ui('"MS UI Gothic"') },
    { label: tk('MS Pゴシック'), value: ui('"MS PGothic"') },
    { label: tk('UD デジタル 教科書体 NP'), value: ui('"UD Digi Kyokasho NP-R"') },
  ],
  code: [
    { label: tk('Cascadia Mono（標準）'), value: DEFAULT_FONTS.code },
    { label: tk('Cascadia Code（合字あり）'), value: mono('"Cascadia Code"') },
    { label: tk('BIZ UDゴシック'), value: '"BIZ UDGothic", "Cascadia Mono", monospace' },
    { label: 'Consolas', value: mono('Consolas') },
    { label: tk('MS ゴシック'), value: '"MS Gothic", monospace' },
    { label: 'Courier New', value: mono('"Courier New"') },
    { label: 'Lucida Console', value: mono('"Lucida Console"') },
    { label: tk('UD デジタル 教科書体 N'), value: '"UD Digi Kyokasho N-R", "BIZ UDGothic", monospace' },
  ],
  preview: [
    { label: tk('メイリオ（標準）'), value: DEFAULT_FONTS.preview },
    { label: 'Meiryo UI', value: ui('"Meiryo UI"') },
    { label: tk('BIZ UDPゴシック'), value: '"BIZ UDPGothic", "Yu Gothic UI", "Segoe UI", sans-serif' },
    { label: 'Yu Gothic UI', value: ui('"Yu Gothic UI"') },
    { label: tk('游ゴシック'), value: ui('"Yu Gothic Medium", "Yu Gothic"') },
    { label: 'Segoe UI Variable', value: '"Segoe UI Variable Text", "Segoe UI", "Yu Gothic UI", sans-serif' },
    { label: tk('MS Pゴシック'), value: ui('"MS PGothic"') },
    { label: tk('BIZ UDP明朝'), value: '"BIZ UDPMincho", "Yu Mincho", serif' },
    { label: tk('游明朝'), value: '"Yu Mincho", "BIZ UDPMincho", serif' },
    { label: tk('MS P明朝'), value: '"MS PMincho", serif' },
    { label: tk('UD デジタル 教科書体 NP'), value: '"UD Digi Kyokasho NP-R", "BIZ UDPGothic", sans-serif' },
  ],
};


export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'issue', name: tk('指摘'), color: '#D13438' },
  { id: 'question', name: tk('質問'), color: '#0F6CBD' },
  { id: 'suggest', name: tk('提案'), color: '#107C10' },
  { id: 'typo', name: tk('誤字脱字'), color: '#CA5010' },
  { id: 'check', name: tk('要確認'), color: '#8764B8' },
];

/** GitLab 画面の左の欄の既定の幅（割合。ダブルクリックでここに戻す） */
/** 既定の分類（名前は今の言語で） */
export const defaultCategories = (): Category[] => DEFAULT_CATEGORIES.map((c) => ({ ...c, name: tl(c.name) }));

/**
 * 言語を変えたとき、名前を変えていない既定の分類を今の言語の名前にする（変えた名前はそのまま）。
 * 名前がどれかの言語の既定の名前と同じなら「変えていない」とみなす。変わらなければ null
 */
export function localizeCategories(list: Category[], namesOf: (key: string) => string[]): Category[] | null {
  let changed = false;
  const next = list.map((c) => {
    const d = DEFAULT_CATEGORIES.find((x) => x.id === c.id);
    if (!d || !namesOf(d.name).includes(c.name)) return c;
    const name = tl(d.name);
    if (name === c.name) return c;
    changed = true;
    return { ...c, name };
  });
  return changed ? next : null;
}

export const GITLAB_SPLIT_DEFAULT = 0.32;

export function defaultSettings(userName = ''): Settings {
  return {
    userName,
    categories: defaultCategories(),
    editMode: false,
    theme: 'light',
    themeChosen: false,
    uiFontFamily: DEFAULT_FONTS.ui,
    fontDefaultsVer: 2,
    uiFontSize: DEFAULT_FONT_SIZES.ui,
    codeFontFamily: DEFAULT_FONTS.code,
    codeFontSize: DEFAULT_FONT_SIZES.code,
    previewFontFamily: DEFAULT_FONTS.preview,
    previewFontSize: DEFAULT_FONT_SIZES.preview,
    wordWrap: true,
    blinkMode: 'off',
    diffColors: 'red',
    insUnderline: true,
    mermaidAutoFix: true,
    mermaidLook: 'classic',
    mermaidLayout: 'dagre',
    ignoreWhitespace: 'none',
    ignoreCase: false,
    ignoreBlankLines: false,
    collapseUnchanged: false,
    defaultCompareView: 'side',
    folderMarkdownOnly: true,
    folderView: { tree: true, empty: false },
    folderIgnoreEol: true,
    treeFilter: defaultExtFilter(),
    gitlabFilter: defaultExtFilter(),
    treeRoot: '',
    recent: [],
    leftPanelWidth: 260,
    rightPanelWidth: 320,
    showLeftPanel: true,
    showRightPanel: true,
    markdownBreaks: false,
    helpSeen: false,
    diffContext: 3,
    showWhitespace: false,
    showEol: false,
    inlineDiff: true,
    showLineNumbers: true,
    syntaxHighlight: true,
    showMenuBar: true,
    showToolbar: true,
    showStatusBar: true,
    showTabBar: true,
    showLocationPane: true,
    recentAuthors: [],
    diffPaneRatio: 0.45,
    textSplitRatio: 0.5,
    previewSplitRatio: 0.5,
    singleSplitRatio: 0.5,
    previewWide: true,
    diffPaneDiffOnly: false,
    diffPaneFollow: true,
    gitlabUrl: '',
    gitlabProjects: [],
    gitlabClientId: '',
    gitlabSplitRatio: GITLAB_SPLIT_DEFAULT,
    gitlabColWidths: {},
    gitlabGraphPin: true,
    shellOpenWindow: 'new',
    gitlabMrPreview: true,
    gitlabMrPreviewMode: 'inline',
    gitlabMrPreviewView: 'preview',
    gitlabMrPreviewRatio: 0.6,
    gitlabMrPreviewWhole: false,
    gitlabMrDiffEnd: 'next',
    commitNotes: true,
    gitCodeLens: true,
    gitInlineBlame: true,
    gitLineFrame: false,
    gitOldDepth: 256,
    syntaxMap: {},
    gitlabGraphOnly: false,
    gitlabOwnOnly: true,
    gitlabBases: {},
    colWidths: {},
    patchBeta: { renames: false, binary: false, eol: false },
    gitlabCache: true,
    gitCompare: true,
    gitlabParallel: 1,
    gitAsked: false,
    memoryMode: 'standard',
    cores: 4,
    gitlabPrefetch: true,
    reviewImportAuto: false,
    reviewFolder: '',
    reviewImportSide: 'left',
    language: '',
    notation: { ...DEFAULT_NOTATION },
  };
}

/** 保存済み設定を既定値とマージ（不正値は既定値に戻す） */
export function mergeSettings(saved: Record<string, unknown>, fallbackUser: string): Settings {
  const d = defaultSettings(fallbackUser);
  const out = { ...d } as Record<string, unknown>;
  for (const [k, v] of Object.entries(saved ?? {})) {
    if (!(k in d)) continue;
    const dv = (d as unknown as Record<string, unknown>)[k];
    if (Array.isArray(dv) ? Array.isArray(v) : typeof v === typeof dv) out[k] = v;
  }
  const s = out as unknown as Settings;
  if (!s.userName?.trim()) s.userName = fallbackUser;
  s.categories = (s.categories ?? []).filter((c) => c && typeof c.name === 'string' && c.name.trim() && typeof c.id === 'string');
  if (s.categories.length === 0) s.categories = defaultCategories();
  // 既定のフォントを変えた。以前の既定のままの人は新しい既定にする（自分で選んだフォントはそのまま）
  if (typeof saved?.fontDefaultsVer !== 'number' || saved.fontDefaultsVer < 2) {
    if (s.uiFontFamily === OLD_DEFAULT_FONTS.ui) s.uiFontFamily = DEFAULT_FONTS.ui;
    if (s.codeFontFamily === OLD_DEFAULT_FONTS.code) s.codeFontFamily = DEFAULT_FONTS.code;
    if (s.previewFontFamily === OLD_DEFAULT_FONTS.preview) {
      s.previewFontFamily = DEFAULT_FONTS.preview;
      if (s.previewFontSize === 16) s.previewFontSize = DEFAULT_FONT_SIZES.preview;
    }
  }
  s.fontDefaultsVer = 2;
  s.uiFontSize = clamp(s.uiFontSize, 10, 28);
  s.codeFontSize = clamp(s.codeFontSize, 8, 40);
  s.previewFontSize = clamp(s.previewFontSize, 8, 40);
  s.leftPanelWidth = clamp(s.leftPanelWidth, 160, 600);
  s.rightPanelWidth = clamp(s.rightPanelWidth, 200, 700);
  s.recent = s.recent.slice(0, 12);
  s.gitlabProjects = s.gitlabProjects.filter((x) => typeof x === 'string' && x.trim()).slice(0, 10);
  s.recentAuthors = s.recentAuthors.filter((x) => typeof x === 'string' && x.trim()).slice(0, 20);
  s.diffPaneRatio = clampRatio(s.diffPaneRatio, 0.45);
  s.textSplitRatio = clampRatio(s.textSplitRatio, 0.5);
  s.previewSplitRatio = clampRatio(s.previewSplitRatio, 0.5);
  s.singleSplitRatio = clampRatio(s.singleSplitRatio, 0.5);
  s.previewWide = s.previewWide !== false;
  s.gitlabSplitRatio = clampRatio(s.gitlabSplitRatio, GITLAB_SPLIT_DEFAULT);
  s.gitlabColWidths = sanitizeColWidths(s.gitlabColWidths);
  s.gitlabGraphPin = s.gitlabGraphPin !== false;
  if (!['side', 'inline', 'new'].includes(s.gitlabMrPreviewMode)) s.gitlabMrPreviewMode = 'inline';
  if (s.gitlabMrPreviewView !== 'code') s.gitlabMrPreviewView = 'preview';
  s.gitlabMrPreviewRatio = clampRatio(s.gitlabMrPreviewRatio, 0.6);
  s.syntaxMap = cleanSyntaxMap(s.syntaxMap);
  if (typeof s.gitlabMrPreviewWhole !== 'boolean') s.gitlabMrPreviewWhole = false;
  if (s.gitlabMrDiffEnd !== 'top') s.gitlabMrDiffEnd = 'next';
  s.commitNotes = s.commitNotes !== false;
  s.gitCodeLens = s.gitCodeLens !== false;
  s.gitInlineBlame = s.gitInlineBlame !== false;
  s.gitLineFrame = s.gitLineFrame === true;
  if (![0, 64, 256, 1024].includes(s.gitOldDepth)) s.gitOldDepth = 256;
  if (s.shellOpenWindow !== 'tab') s.shellOpenWindow = 'new';
  s.gitlabGraphOnly = s.gitlabGraphOnly === true;
  s.gitlabOwnOnly = s.gitlabOwnOnly !== false;
  s.gitlabBases = sanitizeBases(s.gitlabBases);
  s.colWidths = sanitizeColWidths(s.colWidths);
  const pb = (s.patchBeta ?? {}) as Partial<Settings['patchBeta']>;
  s.patchBeta = { renames: pb.renames === true, binary: pb.binary === true, eol: pb.eol === true };
  const fv = (s.folderView ?? {}) as Partial<Settings['folderView']>;
  s.folderView = { tree: fv.tree !== false, empty: fv.empty === true };
  s.gitlabCache = s.gitlabCache !== false;
  s.gitCompare = s.gitCompare !== false;
  s.gitlabParallel = typeof s.gitlabParallel === 'number' ? clamp(s.gitlabParallel, 1, 3) : 1;
  s.gitAsked = s.gitAsked === true;
  if (s.memoryMode !== 'large') s.memoryMode = 'standard';
  // 上限は PC ごとに違うので、ここでは 1〜256 にだけ収める（PC の上限は Rust 側で合わせる）
  s.cores = typeof s.cores === 'number' && Number.isFinite(s.cores) ? clamp(Math.round(s.cores), 1, 256) : 4;
  s.gitlabPrefetch = s.gitlabPrefetch !== false;
  if (s.theme !== 'system' && s.theme !== 'light' && s.theme !== 'dark') s.theme = 'light';
  // 既定のテーマを「システム設定に合わせる」から「ライト」に変えた。自分で選んでいない人はライトにする
  if (!s.themeChosen && s.theme === 'system') s.theme = 'light';
  // 旧設定 treeShowAll からの移行
  s.treeFilter = 'treeFilter' in (saved ?? {}) ? sanitizeExtFilter(s.treeFilter) : { mode: saved?.treeShowAll === true ? 'all' : 'md', exts: '' };
  s.gitlabFilter = sanitizeExtFilter(s.gitlabFilter);
  if (s.reviewImportSide !== 'left' && s.reviewImportSide !== 'right') s.reviewImportSide = 'left';
  s.language = typeof s.language === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(s.language) ? s.language : '';
  s.notation = sanitizeNotation(s.notation);
  s.diffContext = Math.min(20, Math.max(0, Math.round(Number.isFinite(s.diffContext) ? s.diffContext : 3)));
  return s;
}

/** 表記チェックの設定：真偽は真偽だけ、辞書は 2 万字まで、数は決まった幅に、用語集は文字列だけ */
function sanitizeNotation(v: unknown): NotationOptions {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof NotationOptions, unknown>>;
  const b = (k: 'variants' | 'fullwidthAlnum' | 'halfwidthKana' | 'punctuation' | 'links' | 'style' | 'readability') => (typeof o[k] === 'boolean' ? (o[k] as boolean) : DEFAULT_NOTATION[k]);
  const n = (k: 'sentenceLength' | 'commaLimit', [min, max]: readonly [number, number]) => (typeof o[k] === 'number' ? clamp(o[k] as number, min, max) : DEFAULT_NOTATION[k]);
  return {
    variants: b('variants'),
    fullwidthAlnum: b('fullwidthAlnum'),
    halfwidthKana: b('halfwidthKana'),
    punctuation: b('punctuation'),
    // 1.15.2 までの「誤 → 正」は「誤,正」に直して読む
    dictionary: typeof o.dictionary === 'string' ? migrateDictionary(o.dictionary.slice(0, 20000)) : '',
    links: b('links'),
    style: b('style'),
    readability: b('readability'),
    sentenceLength: n('sentenceLength', SENTENCE_LENGTH_RANGE),
    commaLimit: n('commaLimit', COMMA_LIMIT_RANGE),
    glossaryPath: typeof o.glossaryPath === 'string' ? o.glossaryPath.slice(0, 1000) : '',
  };
}

/** プロジェクトごとの基準のブランチ：文字列だけ・100 件まで */
function sanitizeBases(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([, b]) => typeof b === 'string' && b.trim()).slice(-100)) as Record<string, string>;
}

function clamp(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : min;
}

/** 分類名から分類を決める。設定にない名前は「その名前の分類」として記録する */
/** 画面分割の割合を 0.15〜0.85 に収める（数でなければ既定値） */
/** 拡張子の割り当てを確かめる（キーは小文字・先頭の「.」なし。空や長すぎるものは捨てる） */
export function cleanSyntaxMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    const key = k.trim().replace(/^\*?\./, '').toLowerCase();
    if (!key || key.length > 100 || typeof val !== 'string' || !val.trim() || val.length > 100) continue;
    out[key] = val.trim();
  }
  return out;
}

/** 「拡張子=言語」を 1 行ずつ書いた文を、割り当てにする */
export function parseSyntaxMap(text: string): Record<string, string> {
  const m: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) m[line.slice(0, i)] = line.slice(i + 1);
  }
  return cleanSyntaxMap(m);
}

export function formatSyntaxMap(m: Record<string, string>): string {
  return Object.entries(m)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export function clampRatio(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(0.85, Math.max(0.15, v)) : def;
}

export function resolveCategory(categories: { id: string; name: string }[], name: string, namesOf?: (key: string) => string[]): { id: string; name: string } {
  const n = name.trim();
  // 別の言語の既定の名前（英語の画面で「指摘」を取り込んだ、など）は同じ分類にする
  const def = namesOf && n ? DEFAULT_CATEGORIES.find((d) => namesOf(d.name).includes(n)) : undefined;
  const hit = categories.find((c) => c.name === n) ?? categories.find((c) => c.id === n) ?? (def && categories.find((c) => c.id === def.id));
  if (hit) return { id: hit.id, name: hit.name };
  if (!n) return { id: categories[0]?.id ?? 'other', name: categories[0]?.name ?? tl('その他') };
  return { id: 'custom:' + n, name: n };
}
