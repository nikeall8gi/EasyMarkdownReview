/**
 * コミットメッセージの表示（MR の差分一覧・差分の箇所・カーソルのある行）。
 * 新しい側（右）は、Git で比べる範囲（分岐点..変更後）の中だけを求める。範囲より前からある行には何も出さない。
 * 古い側（左）は、その版から過去 256 コミット（設定 gitOldDepth）の中で求める（昔のコミット → 新しいコミットと見比べられる）。
 * Git が使えない・設定がオフのときは null（何も出さない）。
 * 一度求めたものは覚えておき、同じ範囲・同じファイルでは GitLab に取りに行かない。
 */
import { api, NULL_SHA, parseGitlabDocPath } from './api';
import { app, type MenuItem } from './state/app.svelte';
import { i18n, tk, tl } from './i18n.svelte';
import type { GitLabCommit } from './types';

/** 範囲の中のコミットと、ファイルごとの最後のコミット */
export interface RangeNotes {
  /** パス → そのファイルを最後に変えたコミット */
  files: Map<string, GitLabCommit>;
}

/** 行ごとのコミット（lines[行番号 - 1] が commits の番号。範囲より前からある行は -1） */
export interface BlameNotes {
  commits: GitLabCommit[];
  lines: number[];
}

/** 左右の行ごとのコミット（a：古い側＝左、b：新しい側＝右。分からなければ null） */
export interface SideNotes {
  a: BlameNotes | null;
  b: BlameNotes | null;
}

/** 比べる範囲（project の from..to） */
export interface NoteRange {
  project: string;
  from: string;
  to: string;
}

/** 表示するか（設定「コミットメッセージ」がオンで、Git で受け取る設定のとき） */
export const notesOn = () => app.settings.commitNotes && app.settings.gitCompare;

/** コードに出すもの（設定［GitLens］：Git CodeLens・Inline Blame・カーソル行の枠） */
export const lensOpts = () => ({ lens: app.settings.gitCodeLens, blame: app.settings.gitInlineBlame, frame: app.settings.gitLineFrame });

/** ツールバーのメニューに出す、設定［GitLens］の切り替え（設定画面と同じ名前・同じ順） */
export function gitLensItems(): MenuItem[] {
  const s = app.settings;
  const off = !s.commitNotes;
  const flip = (k: 'commitNotes' | 'gitCodeLens' | 'gitInlineBlame' | 'gitLineFrame') => () => app.update(k, !app.settings[k]);
  return [
    { label: tl('コミットメッセージ'), checked: s.commitNotes, action: flip('commitNotes') },
    { label: 'Git CodeLens', checked: s.gitCodeLens, disabled: off, action: flip('gitCodeLens') },
    { label: 'Inline Blame', checked: s.gitInlineBlame, disabled: off, action: flip('gitInlineBlame') },
    { label: tl('カーソル行の枠'), checked: s.gitLineFrame, disabled: off, action: flip('gitLineFrame') },
    { separator: true },
    { label: tl('GitLens の設定…'), icon: 'settings', action: () => app.openSettings('gitlens') },
  ];
}

const ranges = new Map<string, Promise<RangeNotes | null>>();
const blames = new Map<string, Promise<BlameNotes | null>>();
const oldBlames = new Map<string, Promise<BlameNotes | null>>();
/** MR の変更後 → 分岐点（追加されたファイルの比較は左が「なし」なので、範囲の始まりをここから引く） */
const bases = new Map<string, string>();

/** 覚えておく数（行ごとのコミットは行数ぶんの配列を持つので、多く開いても増え続けないように古いものから捨てる） */
const MAX_RANGES = 50;
const MAX_BLAMES = 200;
const MAX_BASES = 500;

/** 覚える。上限を超えたら、いちばん長く使っていないものから捨てる */
function keep<V>(map: Map<string, V>, key: string, v: V, max: number) {
  map.delete(key);
  map.set(key, v);
  while (map.size > max) map.delete(map.keys().next().value as string);
}

/** MR の範囲を覚える（追加されたファイルの比較で使う） */
export function rememberRange(project: string, base: string, head: string) {
  keep(bases, `${project}|${head}`, base, MAX_BASES);
}

/** 失敗は覚えない（次に開いたときにもう一度試す。自動では取り直さない）。max 件を超えたら古いものから捨てる */
export function once<T>(map: Map<string, Promise<T | null>>, key: string, get: () => Promise<T | null>, max: number): Promise<T | null> {
  let p = map.get(key);
  if (!p) {
    p = get().catch(() => {
      if (map.get(key) === p) map.delete(key);
      return null;
    });
  }
  keep(map, key, p, max);
  return p;
}

/** 範囲の中のファイルごとの最後のコミット */
export function rangeNotes(r: NoteRange): Promise<RangeNotes | null> {
  if (!notesOn()) return Promise.resolve(null);
  return once(ranges, `${r.project}|${r.from}|${r.to}`, async () => {
    const got = await api.gitlabRangeLog(r.project, r.from, r.to);
    if (!got) return null;
    const files = new Map<string, GitLabCommit>();
    for (const [path, i] of got.files) {
      const c = got.commits[i];
      if (c) files.set(path, c);
    }
    return { files };
  }, MAX_RANGES);
}

/** 変更後のファイル path の行ごとのコミット。oldPath：範囲の中で名前が変わったときの変更前の名前 */
export function blameNotes(r: NoteRange, path: string, oldPath?: string | null): Promise<BlameNotes | null> {
  if (!notesOn()) return Promise.resolve(null);
  return once(blames, `${r.project}|${r.from}|${r.to}|${path}|${oldPath ?? ''}`, () => api.gitlabBlame(r.project, r.from, r.to, path, oldPath ?? null), MAX_BLAMES);
}

/** 古い側（左）をさかのぼるコミットの数（設定［GitLens］。0 で求めない） */
export const OLD_DEPTHS = [0, 64, 256, 1024] as const;
export const oldDepth = () => (notesOn() && app.settings.gitCodeLens ? app.settings.gitOldDepth : 0);

/** 古い側（from の版のファイル path）の行ごとのコミット（from から過去 gitOldDepth コミットの中） */
export function blameOldNotes(project: string, from: string, path: string): Promise<BlameNotes | null> {
  const depth = oldDepth();
  if (!depth) return Promise.resolve(null);
  return once(oldBlames, `${project}|${from}|${path}|${depth}`, () => api.gitlabBlameOld(project, from, path, depth), MAX_BLAMES);
}

/**
 * 左右の行ごとのコミットを求め、両方そろってから set へ渡す（右だけ先に出すと、左と行の見え方がずれるため）。
 * 片方が分からなければ、分かった側だけ渡す。どちらも分からなければ渡さない。戻り値は渡したか
 * oldPath：古い側のファイル名（名前が変わっていれば変更前の名前）。added：MR で足したファイル（古い側が無い）
 */
export async function loadSideNotes(r: NoteRange, path: string, oldPath: string | null, added: boolean, set: (n: SideNotes) => void): Promise<boolean> {
  const [a, b] = await Promise.all([added ? null : blameOldNotes(r.project, r.from, oldPath || path), blameNotes(r, path, oldPath && oldPath !== path ? oldPath : null)]);
  if (!a && !b) return false;
  set({ a, b });
  return true;
}

/** 比較の左右（GitLab の文書）から範囲を求める。GitLab の同じプロジェクトどうしでなければ null */
export function rangeOfPaths(leftPath: string | null | undefined, rightPath: string | null | undefined): { range: NoteRange; path: string; oldPath: string; added: boolean } | null {
  const r = rightPath ? parseGitlabDocPath(rightPath) : null;
  const l = leftPath ? parseGitlabDocPath(leftPath) : null;
  if (!r || !l || r.project !== l.project || r.sha === NULL_SHA) return null;
  const from = l.sha === NULL_SHA ? bases.get(`${r.project}|${r.sha}`) : l.sha;
  if (!from || from === r.sha || from.length !== 40 || r.sha.length !== 40) return null;
  return { range: { project: r.project, from, to: r.sha }, path: r.filePath, oldPath: l.filePath, added: l.sha === NULL_SHA };
}

/** rangeOfPaths の結果が同じ比較か（求めている間に別のファイルへ移っていたら、届いたものを使わない） */
export function sameRange(a: ReturnType<typeof rangeOfPaths>, b: ReturnType<typeof rangeOfPaths>): boolean {
  return !!a && !!b && a.range.project === b.range.project && a.range.from === b.range.from && a.range.to === b.range.to && a.path === b.path && a.oldPath === b.oldPath;
}

/**
 * n 単位前の言い方。日本語は訳の表のとおり、ほかの言語は Intl.RelativeTimeFormat で
 * その言語の単数・複数に合わせる（英語は 1 day ago / 2 days ago）。対応していない言語は訳の表
 */
function before(n: number, unit: Intl.RelativeTimeFormatUnit, key: string): string {
  if (i18n.lang !== 'ja') {
    try {
      return new Intl.RelativeTimeFormat(i18n.lang, { numeric: 'always' }).format(-n, unit);
    } catch {
      /* 対応していない言語の記号 */
    }
  }
  return tl(key, { n });
}

/** 「何日前」などの短い日時 */
export function ago(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return tl('たった今');
  const m = Math.round(s / 60);
  if (m < 60) return before(m, 'minute', tk('{n} 分前'));
  const h = Math.round(m / 60);
  if (h < 24) return before(h, 'hour', tk('{n} 時間前'));
  const d = Math.round(h / 24);
  if (d < 30) return before(d, 'day', tk('{n} 日前'));
  const mo = Math.round(d / 30);
  if (mo < 12) return before(mo, 'month', tk('{n} か月前'));
  return before(Math.round(d / 365), 'year', tk('{n} 年前'));
}

/** 1 行の表示：件名 · 作成者 · 何日前 */
export function noteText(c: GitLabCommit): string {
  return [c.title || c.shortId, c.authorName, ago(c.committedDate)].filter(Boolean).join(' · ');
}

/** マウスを載せたときの説明 */
export function noteTitle(c: GitLabCommit): string {
  return `${c.title}\n${c.authorName}  ${c.committedDate.replace('T', ' ').replace(/([+-]\d\d:\d\d|Z)$/, '')}\n${c.shortId || c.id.slice(0, 8)}`;
}

/** 行 from〜to（1 から・両端を含む）を変えたコミット（新しい順・重なりなし） */
export function commitsOfLines(b: BlameNotes, from: number, to: number): GitLabCommit[] {
  // 形の違うもの（作り直しの途中など）が来ても落ちない
  if (!Array.isArray(b?.lines)) return [];
  const seen = new Set<number>();
  for (let n = from; n <= to; n++) {
    const i = b.lines[n - 1];
    if (i !== undefined && i >= 0) seen.add(i);
  }
  return [...seen].map((i) => b.commits[i]).filter(Boolean).sort((a, c) => c.committedDate.localeCompare(a.committedDate));
}

/** ブロックの見出しの文：いちばん新しいコミット（ほかにもあれば「ほか n 件」） */
export function blockText(list: GitLabCommit[]): string {
  if (!list.length) return '';
  return list.length === 1 ? noteText(list[0]) : tl('{text}（ほか {n} 件）', { text: noteText(list[0]), n: list.length - 1 });
}
