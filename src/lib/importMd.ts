/**
 * 書き出したレビュー md（コメント一覧）を読み戻す。
 *
 * - このアプリの書き出しには、コメントごとに全項目を HTML コメントで埋め込んである（画面には出ない）。
 * - 人が md を直接直したとき（表の「状態」「対応」列）は、その内容を優先する。
 * - 埋め込みのない古い書き出しも、表と「詳細」の見出しから読める範囲で読む。
 * - 見出しはどの言語で書き出したものでも読む（日本語・英語・追加した言語パック）。
 */
import type { ReviewComment, Side } from './types';
import { parseDataComment, REVIEW_MARK, SIDE_LABEL } from './exportMd';
import { fileAlts, pickByLabel, reEscape } from './fileText';

/** md から読んだ 1 件（取り込み先が決まる前） */
export type ParsedComment = Omit<ReviewComment, 'path'> & { path?: string };

/** 左右の名前（どの言語でも）→ 左右 */
export function sideOf(label: string | undefined): Side | undefined {
  const t = label?.trim();
  if (!t) return undefined;
  for (const [side, key] of Object.entries(SIDE_LABEL)) if (fileAlts(key).includes(t)) return side as Side;
  return undefined;
}

/** 表の 1 行をセルに分ける（\| と \\ のエスケープ、<br> の改行を戻す） */
export function splitRow(line: string): string[] {
  const t = line.trim().replace(/^\|/, '');
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '\\' && (t[i + 1] === '|' || t[i + 1] === '\\')) {
      cur += t[i + 1];
      i++;
    } else if (ch === '|') {
      cells.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) cells.push(cur);
  return cells.map((c) => c.trim().replace(/<br\s*\/?>/gi, '\n'));
}

/** 「2026-12-06 22:28」→ ISO 文字列（読めなければ空） */
function parseDate(s: string): string {
  const m = /(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

function parseLines(s: string): { lineStart: number; lineEnd: number } {
  const m = /L(\d+)(?:-(\d+))?/.exec(s);
  const a = m ? Number(m[1]) : 1;
  return { lineStart: a, lineEnd: m?.[2] ? Number(m[2]) : a };
}

function isDone(s: string | undefined): boolean {
  const t = s?.trim();
  if (!t) return false;
  if (fileAlts('未対応').includes(t)) return false;
  return fileAlts('対応済み').includes(t) || (/対応済|済み|完了|done|resolved|closed/i.test(t) && !/未対応/.test(t));
}

interface TableRow {
  no: number;
  cells: Record<string, string>;
}

function readTable(lines: string[]): { rows: Map<number, TableRow>; hasResponse: boolean } {
  const rows = new Map<number, TableRow>();
  const hi = lines.findIndex((l) => /^\|\s*No\s*\|/.test(l.trim()));
  if (hi < 0) return { rows, hasResponse: false };
  const head = splitRow(lines[hi]);
  for (let i = hi + 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l.startsWith('|')) break;
    if (/^\|[\s:|-]+\|?$/.test(l)) continue;
    const cells = splitRow(l);
    const rec: Record<string, string> = {};
    head.forEach((h, j) => (rec[h] = cells[j] ?? ''));
    const no = Number(rec['No']);
    if (Number.isFinite(no) && no > 0) rows.set(no, { no, cells: rec });
  }
  return { rows, hasResponse: fileAlts('表の見出し：対応').some((a) => head.includes(a)) };
}

/** 「### 1. [指摘] 要件定義書.md L4-9（右（新））」「### 1. [Issue] spec.md L4-9 (Right (new))」の形 */
const HEAD_RE = /^###\s+(\d+)\.\s+\[(.*?)\]\s+(.*?)\s+(L\d+(?:-\d+)?)(?:（(.+)）| \((.+)\))\s*$/;

interface Section {
  no: number;
  category: string;
  fileName: string;
  lineLabel: string;
  sideLabel: string;
  data: Partial<ReviewComment> | null;
  meta: Record<string, string>;
  quote: string;
  body: string;
  response: string;
}

function readSections(lines: string[]): Section[] {
  const out: Section[] = [];
  const metaHeads = fileAlts('表の見出し：記入者').map((a) => `- ${a}:`);
  const respHeads = fileAlts('表の見出し：対応').map((a) => `**${a}**`);
  let cur: Section | null = null;
  let part: 'pre' | 'quote' | 'body' | 'resp' = 'pre';
  const bodyLines: string[] = [];
  const respLines: string[] = [];
  const quoteLines: string[] = [];
  const flush = () => {
    if (!cur) return;
    cur.quote = quoteLines.join('\n').trim();
    cur.body = bodyLines.join('\n').trim();
    cur.response = respLines.join('\n').trim();
    out.push(cur);
    bodyLines.length = respLines.length = quoteLines.length = 0;
  };
  for (const line of lines) {
    const m = HEAD_RE.exec(line);
    if (m) {
      flush();
      cur = { no: Number(m[1]), category: m[2], fileName: m[3], lineLabel: m[4], sideLabel: m[5] ?? m[6], data: null, meta: {}, quote: '', body: '', response: '' };
      part = 'pre';
      continue;
    }
    if (!cur) continue;
    if (/^#{1,3}\s/.test(line)) {
      // 次の大見出し（## など）で詳細が終わる
      flush();
      cur = null;
      continue;
    }
    const data = parseDataComment(line);
    if (data) {
      cur.data = data;
      continue;
    }
    if (part === 'pre' && metaHeads.some((h) => line.startsWith(h))) {
      for (const kv of line.slice(2).split(/[　\t]+| +\| +/)) {
        const i = kv.indexOf(':');
        if (i > 0) cur.meta[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
      }
      continue;
    }
    if ((part === 'pre' || part === 'quote') && /^>\s?/.test(line)) {
      part = 'quote';
      quoteLines.push(line.replace(/^>\s?/, ''));
      continue;
    }
    if (respHeads.some((h) => line.startsWith(h))) {
      part = 'resp';
      continue;
    }
    if (part === 'pre' && !line.trim()) continue;
    if (part === 'pre' || part === 'quote') part = 'body';
    (part === 'resp' ? respLines : bodyLines).push(line);
  }
  flush();
  return out;
}

/** このアプリの書き出し（レビュー md）らしいか */
export function looksLikeReviewMarkdown(md: string): boolean {
  return md.includes(REVIEW_MARK) || new RegExp(`^# (?:${fileAlts('レビューコメント一覧').map(reEscape).join('|')})`, 'm').test(md);
}

/** 書き出した md からコメントを読む */
export function parseReviewMarkdown(md: string): ParsedComment[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const { rows, hasResponse } = readTable(lines);
  const sections = readSections(lines);
  const out: ParsedComment[] = [];
  const used = new Set<number>();

  for (const s of sections) {
    used.add(s.no);
    const d = s.data ?? {};
    const row = rows.get(s.no)?.cells;
    const { lineStart, lineEnd } = parseLines(s.lineLabel);
    const createdAt = d.createdAt ?? parseDate(pickByLabel(s.meta, '表の見出し：日時') ?? pickByLabel(row, '表の見出し：日時') ?? '');
    const author = d.author ?? pickByLabel(s.meta, '表の見出し：記入者') ?? pickByLabel(row, '表の見出し：記入者') ?? '';
    const body = d.body ?? (fileAlts('（本文なし）').includes(s.body) ? '' : s.body);
    // 人が直した値を優先：表の状態 → 詳細の状態 → 埋め込み
    const statusText = pickByLabel(row, '表の見出し：状態') ?? pickByLabel(s.meta, '表の見出し：状態');
    const status = statusText !== undefined ? (isDone(statusText) ? 'done' : 'open') : d.status === 'done' ? 'done' : 'open';
    const response = hasResponse && row ? pickByLabel(row, '表の見出し：対応') ?? '' : s.response || d.response || '';
    out.push({
      id: d.id ?? legacyId(createdAt, author, body),
      side: d.side ?? sideOf(s.sideLabel) ?? 'single',
      fileName: d.fileName ?? s.fileName,
      lineStart: d.lineStart ?? lineStart,
      lineEnd: d.lineEnd ?? lineEnd,
      quote: d.quote ?? s.quote,
      categoryId: d.categoryId ?? '',
      categoryName: d.categoryName ?? s.category,
      author,
      body,
      createdAt: createdAt || new Date(0).toISOString(),
      updatedAt: d.updatedAt,
      status,
      origin: d.origin === 'preview' ? 'preview' : 'text',
      response: response.trim() || undefined,
      respondedBy: response.trim() ? d.respondedBy : undefined,
      respondedAt: response.trim() ? d.respondedAt : undefined,
    });
  }

  // 詳細がない行（表だけ残した md など）
  for (const [no, { cells }] of rows) {
    if (used.has(no)) continue;
    const { lineStart, lineEnd } = parseLines(pickByLabel(cells, '表の見出し：行') ?? '');
    const createdAt = parseDate(pickByLabel(cells, '表の見出し：日時') ?? '');
    const body = pickByLabel(cells, '表の見出し：コメント') ?? '';
    const author = pickByLabel(cells, '表の見出し：記入者') ?? '';
    out.push({
      id: legacyId(createdAt, author, body),
      side: sideOf(pickByLabel(cells, '表の見出し：対象')) ?? 'single',
      fileName: '',
      lineStart,
      lineEnd,
      quote: (pickByLabel(cells, '表の見出し：該当箇所') ?? '').replace(/…$/, ''),
      categoryId: '',
      categoryName: pickByLabel(cells, '表の見出し：分類') ?? '',
      author,
      body,
      createdAt: createdAt || new Date(0).toISOString(),
      status: isDone(pickByLabel(cells, '表の見出し：状態')) ? 'done' : 'open',
      origin: 'text',
      response: (pickByLabel(cells, '表の見出し：対応') ?? '').trim() || undefined,
    });
  }
  return out.filter((c) => c.body || c.quote);
}

/** ID の埋め込みがない書き出し用の、内容から作る識別子 */
function legacyId(createdAt: string, author: string, body: string): string {
  let h = 0;
  for (const ch of `${createdAt}|${author}|${body}`) h = (Math.imul(h, 31) + ch.codePointAt(0)!) | 0;
  return `md-${(h >>> 0).toString(36)}`;
}

/**
 * 指摘した箇所（引用）を新しい本文の中で探し直す。行がずれていても同じ文が見つかればそこへ付ける。
 * 見つからなければ元の行番号（本文の範囲に収める）。
 */
export function relocate(c: Pick<ReviewComment, 'quote' | 'lineStart' | 'lineEnd'>, text: string): { lineStart: number; lineEnd: number; found: boolean } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const span = Math.max(0, c.lineEnd - c.lineStart);
  const clamp = (n: number) => Math.min(Math.max(1, n), Math.max(1, lines.length));
  const first = c.quote
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (first) {
    let best = -1;
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes(first)) continue;
      if (best < 0 || Math.abs(i + 1 - c.lineStart) < Math.abs(best + 1 - c.lineStart)) best = i;
    }
    if (best >= 0) return { lineStart: best + 1, lineEnd: clamp(best + 1 + span), found: true };
  }
  const a = clamp(c.lineStart);
  return { lineStart: a, lineEnd: clamp(a + span), found: !c.quote.trim() };
}

export interface ImportTarget {
  side: Side;
  path: string;
  fileName: string;
  text: string;
}

export interface MergeResult {
  added: number;
  updated: number;
  unchanged: number;
  /** 引用が見つからず、元の行番号のまま付けた件数 */
  notFound: number;
}

/**
 * 取り込んだコメントを今のコメントへ反映する（list をその場で変更）。
 * - 同じコメント（ID か取り込み元 ID が一致）は、状態と対応内容だけを md の内容で更新する。
 * - 新しいものは取り込み先の文書に付け、引用で位置を探し直す。
 */
export function mergeImported(
  list: ReviewComment[],
  imported: ParsedComment[],
  target: ImportTarget,
  opts: { sourceName: string; newId: () => string; categoryIdOf: (name: string) => string },
): MergeResult {
  const r: MergeResult = { added: 0, updated: 0, unchanged: 0, notFound: 0 };
  for (const imp of imported) {
    const cur = list.find((x) => x.id === imp.id || x.sourceId === imp.id);
    if (cur) {
      const resp = imp.response ?? undefined;
      if (cur.status !== imp.status || (cur.response ?? undefined) !== resp) {
        cur.status = imp.status;
        if ((cur.response ?? undefined) !== resp) {
          cur.response = resp;
          cur.respondedBy = resp ? imp.respondedBy : undefined;
          cur.respondedAt = resp ? imp.respondedAt : undefined;
        }
        cur.updatedAt = new Date().toISOString();
        r.updated++;
      } else r.unchanged++;
      continue;
    }
    const pos = relocate(imp, target.text);
    if (!pos.found) r.notFound++;
    list.push({
      ...imp,
      id: opts.newId(),
      side: target.side,
      path: target.path,
      fileName: target.fileName,
      lineStart: pos.lineStart,
      lineEnd: pos.lineEnd,
      categoryId: opts.categoryIdOf(imp.categoryName),
      sourceId: imp.id,
      importedFrom: opts.sourceName,
    });
    r.added++;
  }
  return r;
}

/**
 * レビュー md の名前か（どの文書のものでも。どの言語で書き出したものでも：「_レビュー_」「_review_」…）。
 * 一覧表・フォルダ検索で、画面の言語と違う言語で書き出したものも見つけるため
 */
export function isReviewFileName(fileName: string): boolean {
  if (!/\.md$/i.test(fileName)) return false;
  return fileAlts('{base}_レビュー_{date}.md').some((pat) => {
    const mid = pat.slice(pat.indexOf('{base}') + '{base}'.length, pat.indexOf('{date}'));
    return !!mid && fileName.toLowerCase().includes(mid.toLowerCase());
  });
}

/** 文書名に対応するレビュー md の名前か（exportFileName の形：「名前_レビュー_YYYYMMDD.md」、英語は「名前_review_YYYYMMDD.md」。「 (2)」などの付いたものも可） */
export function isReviewFileFor(docName: string, fileName: string): boolean {
  const base = docName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
  if (!/\.md$/i.test(fileName)) return false;
  return fileAlts('{base}_レビュー_{date}.md').some((pat) => fileName.startsWith(pat.slice(0, pat.indexOf('{date}')).replace('{base}', base)));
}
