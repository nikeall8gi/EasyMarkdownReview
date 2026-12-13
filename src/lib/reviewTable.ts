/**
 * レビュー結果の一覧表：いくつもの文書のコメントを 1 つの表にまとめる。
 *
 * - この PC に保存したコメント（文書ごとの保存データ）
 * - フォルダのレビュー md（各自が書き出した「名前_レビュー_日付.md」）
 */
import type { ReviewComment, ReviewData } from './types';
import { basename, isTourPath, parseGitlabDocPath, shortName } from './api';
import { fmtDate, lineLabel, sideLabel, statusLabel } from './exportMd';
import { looksLikeReviewMarkdown, parseReviewMarkdown, type ParsedComment } from './importMd';
import { csvCell } from './gitlabCsv';
import { fileAlts, ft, reEscape } from './fileText';
import { tl } from './i18n.svelte';

/** 行から開く文書 */
export type ReviewOpen = { kind: 'compare'; left: string; right: string } | { kind: 'preview'; path: string };

export interface ReviewRow {
  /** 表の中で一意 */
  id: string;
  /** 文書の名前（比較なら「旧 ⇔ 新」） */
  doc: string;
  /** 文書の場所（表示用） */
  where: string;
  /** 開ける文書（GitLab の版・見つからない場所は null） */
  open: ReviewOpen | null;
  /** 読み込み元（この PC のときは空、レビュー md のときはそのファイル名） */
  from: string;
  c: ParsedComment;
}

export type ReviewStatusFilter = 'all' | 'open' | 'done';
export interface ReviewFilter {
  status: ReviewStatusFilter;
  category: string;
  author: string;
  text: string;
}
export type ReviewSortKey = 'doc' | 'category' | 'author' | 'date' | 'status';

export const emptyReviewFilter = (): ReviewFilter => ({ status: 'all', category: '', author: '', text: '' });

/** Windows の場所か（GitLab の版やツアーのサンプルは開き直せない） */
const isLocal = (p: string) => /^([A-Za-z]:[\\/]|\\\\)/.test(p);

function docName(paths: string[]): string {
  const names = paths.filter(Boolean).map((p) => (parseGitlabDocPath(p) ? shortName(p) : basename(p)));
  return [...new Set(names)].join(' ⇔ ') || tl('（名前なし）');
}

/** この PC に保存したコメント（キーは「cmp:旧|新」か「doc:場所」） */
export function rowsFromStored(list: Partial<ReviewData>[]): ReviewRow[] {
  const out: ReviewRow[] = [];
  for (const r of list) {
    const key = r.key ?? '';
    let paths: string[];
    let open: ReviewOpen | null;
    if (key.startsWith('cmp:')) {
      const [left = '', right = ''] = key.slice(4).split('|');
      paths = [left, right];
      open = left && right ? { kind: 'compare', left, right } : null;
    } else if (key.startsWith('doc:')) {
      paths = [key.slice(4)];
      open = { kind: 'preview', path: paths[0] };
    } else continue;
    if (paths.some((p) => isTourPath(p))) continue;
    const doc = docName(paths);
    const where = paths.filter(Boolean).join(' ⇔ ');
    for (const c of r.comments ?? []) out.push({ id: `${key}#${c.id}`, doc, where, open, from: '', c });
  }
  return out;
}

/** レビュー md の見出しに書いた対象（書き出しの「- 対象:」「- 左（旧）:」「- 右（新）:」） */
export function readReviewTargets(md: string): { title: string; single: string; left: string; right: string } {
  const any = (key: string) => `(?:${fileAlts(key).map(reEscape).join('|')})`;
  const get = (key: string) => new RegExp(`^- ${any(key)}: \`(.+)\`\\s*$`, 'm').exec(md)?.[1] ?? '';
  const title = new RegExp(`^# ${any('レビューコメント一覧')}: (.+)$`, 'm').exec(md)?.[1]?.trim() ?? '';
  return { title, single: get('表の見出し：対象'), left: get('左（旧）'), right: get('右（新）') };
}

/**
 * フォルダのレビュー md。同じ文書を何度も書き出したときは、新しいファイルの内容を使う
 * （同じ指摘が日付違いのファイルに重ねて出ないように）。
 */
export function rowsFromMarkdown(files: { name: string; text: string; modified: number }[]): { rows: ReviewRow[]; skipped: string[] } {
  const rows: ReviewRow[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const f of [...files].sort((a, b) => b.modified - a.modified || b.name.localeCompare(a.name))) {
    if (!looksLikeReviewMarkdown(f.text)) {
      skipped.push(f.name);
      continue;
    }
    const t = readReviewTargets(f.text);
    const paths = t.single ? [t.single] : [t.left, t.right];
    const where = paths.filter(Boolean).join(' ⇔ ');
    const open: ReviewOpen | null = t.single
      ? isLocal(t.single) ? { kind: 'preview', path: t.single } : null
      : isLocal(t.left) && isLocal(t.right) ? { kind: 'compare', left: t.left, right: t.right } : null;
    const doc = where ? docName(paths) : t.title || f.name;
    for (const c of parseReviewMarkdown(f.text)) {
      const k = `${where || f.name}#${c.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      rows.push({ id: `${f.name}#${c.id}`, doc, where, open, from: f.name, c });
    }
  }
  return { rows, skipped };
}

export function filterReviewRows(rows: ReviewRow[], f: ReviewFilter): ReviewRow[] {
  const q = f.text.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.status === 'all' || r.c.status === f.status) &&
      (!f.category || r.c.categoryName === f.category) &&
      (!f.author || r.c.author === f.author) &&
      (!q || [r.doc, r.c.quote, r.c.body, r.c.response ?? ''].some((s) => s.toLowerCase().includes(q))),
  );
}

const SIDE_ORDER: Record<string, number> = { single: 0, left: 1, right: 2 };
/** 並べ替え（同じ値の中は文書 → 旧・新 → 行の順） */
export function sortReviewRows(rows: ReviewRow[], key: ReviewSortKey = 'doc', desc = false): ReviewRow[] {
  const base = (a: ReviewRow, b: ReviewRow) => a.doc.localeCompare(b.doc, 'ja') || (SIDE_ORDER[a.c.side] ?? 9) - (SIDE_ORDER[b.c.side] ?? 9) || a.c.lineStart - b.c.lineStart;
  const by: Record<ReviewSortKey, (a: ReviewRow, b: ReviewRow) => number> = {
    doc: () => 0,
    category: (a, b) => a.c.categoryName.localeCompare(b.c.categoryName, 'ja'),
    author: (a, b) => a.c.author.localeCompare(b.c.author, 'ja'),
    date: (a, b) => a.c.createdAt.localeCompare(b.c.createdAt),
    status: (a, b) => Number(a.c.status === 'done') - Number(b.c.status === 'done'),
  };
  const sign = desc ? -1 : 1;
  return [...rows].sort((a, b) => sign * (by[key](a, b) || (key === 'doc' ? base(a, b) : 0)) || base(a, b));
}

/** 分類・記入者の選択肢（件数の多い順） */
export function reviewChoices(rows: ReviewRow[], pick: (c: ParsedComment) => string): { value: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = pick(r.c);
    if (v) m.set(v, (m.get(v) ?? 0) + 1);
  }
  return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ja'));
}

export const statusText = (c: Pick<ReviewComment, 'status'>) => statusLabel(c);
export const sideText = (c: Pick<ReviewComment, 'side'>) => sideLabel(c.side);

/** 表示中の行を CSV にする（Excel でそのまま開けるよう BOM 付きの UTF-8・改行は CRLF） */
export function reviewTableCsv(rows: ReviewRow[]): string {
  const head = ['No', ft('表の見出し：文書'), ft('表の見出し：対象'), ft('表の見出し：行'), ft('表の見出し：分類'), ft('表の見出し：該当箇所'), ft('表の見出し：コメント'), ft('表の見出し：記入者'), ft('表の見出し：日時'), ft('表の見出し：状態'), ft('表の見出し：対応'), ft('表の見出し：文書の場所'), ft('表の見出し：読み込み元')];
  const body = rows.map((r, i) => [i + 1, r.doc, sideText(r.c), lineLabel(r.c), r.c.categoryName, r.c.quote, r.c.body, r.c.author, r.c.createdAt ? fmtDate(r.c.createdAt) : '', statusText(r.c), r.c.response ?? '', r.where, r.from || ft('この PC')]);
  return '\uFEFF' + [head, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function reviewCsvFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return ft('レビュー一覧_{date}.csv', { date: `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` });
}
