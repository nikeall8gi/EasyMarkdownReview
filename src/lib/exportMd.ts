/** コメント一覧を Markdown 文書として書き出す（見出しは今の画面の言語。読み戻しはどの言語でもできる） */
import type { ReviewComment } from './types';
import type { Category } from './settings';
import { ft } from './fileText';
import { i18n, tk } from './i18n.svelte';

export interface ExportContext {
  title: string;
  leftPath?: string;
  rightPath?: string;
  singlePath?: string;
  reviewer: string;
  categories: Category[];
  now?: Date;
  includeDone?: boolean;
}

/** 左右の名前のキー（日本語の原文。書くときは sideLabel で今の言語にする） */
export const SIDE_LABEL: Record<string, string> = { left: tk('左（旧）'), right: tk('右（新）'), single: tk('本文') };
export const sideLabel = (side: string) => (SIDE_LABEL[side] ? ft(SIDE_LABEL[side]) : side);
/** 状態（対応済み・未対応） */
export const statusLabel = (c: Pick<ReviewComment, 'status'>) => (c.status === 'done' ? ft('対応済み') : ft('未対応'));

/** 取り込み時に「このアプリの書き出し」と分かる印（画面には表示されない） */
export const REVIEW_MARK = '<!-- emr:review v1 -->';
/** 詳細の中で、対応内容の始まりを表す行（**対応**。見出しの語は今の言語） */
export const responseHead = () => `**${ft('表の見出し：対応')}**`;
const DATA_PREFIX = '<!-- emr:comment ';

/** 取り込み用に、コメントの全項目を HTML コメント（表示されない）に入れる。`-->` が中に出ないよう < > はエスケープ */
function dataComment(c: ReviewComment): string {
  const { id, side, fileName, lineStart, lineEnd, quote, categoryId, categoryName, author, body, createdAt, updatedAt, status, origin, response, respondedBy, respondedAt } = c;
  const json = JSON.stringify({ id, side, fileName, lineStart, lineEnd, quote, categoryId, categoryName, author, body, createdAt, updatedAt, status, origin, response, respondedBy, respondedAt });
  return `${DATA_PREFIX}${json.replace(/</g, '\\u003c').replace(/>/g, '\\u003e')} -->`;
}

/** dataComment の行を読む（このアプリの書き出しでなければ null） */
export function parseDataComment(line: string): Partial<ReviewComment> | null {
  const t = line.trim();
  if (!t.startsWith(DATA_PREFIX) || !t.endsWith('-->')) return null;
  try {
    const v = JSON.parse(t.slice(DATA_PREFIX.length, -3).trim());
    return v && typeof v === 'object' ? (v as Partial<ReviewComment>) : null;
  } catch {
    return null;
  }
}

export function escapeCell(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

export function fmtDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function lineLabel(c: Pick<ReviewComment, 'lineStart' | 'lineEnd'>): string {
  return c.lineStart === c.lineEnd ? `L${c.lineStart}` : `L${c.lineStart}-${c.lineEnd}`;
}

export function sortComments(list: ReviewComment[]): ReviewComment[] {
  const order: Record<string, number> = { single: 0, left: 1, right: 2 };
  return [...list].sort(
    (a, b) => (order[a.side] ?? 9) - (order[b.side] ?? 9) || a.lineStart - b.lineStart || a.createdAt.localeCompare(b.createdAt),
  );
}

function quoteBlock(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => `> ${l}`)
    .join('\n');
}

export function buildCommentsMarkdown(comments: ReviewComment[], ctx: ExportContext): string {
  const list = sortComments(comments.filter((c) => ctx.includeDone !== false || c.status !== 'done'));
  const now = ctx.now ?? new Date();
  const out: string[] = [];
  const ja = i18n.lang === 'ja';
  // 日本語は全角の区切り・かっこ、ほかの言語は半角
  const sep = ja ? '　' : ' | ';
  const paren = (s: string) => (ja ? `（${s}）` : ` (${s})`);
  out.push(`# ${ft('レビューコメント一覧')}: ${ctx.title}`, '', REVIEW_MARK, '');
  if (ctx.singlePath) out.push(`- ${ft('表の見出し：対象')}: \`${ctx.singlePath}\``);
  if (ctx.leftPath) out.push(`- ${ft('左（旧）')}: \`${ctx.leftPath}\``);
  if (ctx.rightPath) out.push(`- ${ft('右（新）')}: \`${ctx.rightPath}\``);
  out.push(`- ${ft('出力者')}: ${ctx.reviewer}`);
  out.push(`- ${ft('出力日時')}: ${fmtDate(now)}`);

  const counts = new Map<string, number>();
  for (const c of list) counts.set(c.categoryName, (counts.get(c.categoryName) ?? 0) + 1);
  const summary = [...counts.entries()].map(([k, v]) => `${k} ${v}`).join(' / ');
  const open = list.filter((c) => c.status !== 'done').length;
  out.push(`- ${ft('件数')}: ${ft('{n} 件（未対応 {open} 件）', { n: list.length, open })}${summary ? `${sep}${ft('内訳')}: ${summary}` : ''}`, '');

  if (list.length === 0) {
    out.push(ft('コメントはありません。'), '');
    return out.join('\n');
  }

  out.push(`## ${ft('表の見出し：一覧')}`, '');
  const head = [tk('表の見出し：分類'), tk('表の見出し：対象'), tk('表の見出し：行'), tk('表の見出し：該当箇所'), tk('表の見出し：コメント'), tk('表の見出し：記入者'), tk('表の見出し：日時'), tk('表の見出し：状態'), tk('表の見出し：対応')];
  out.push(`| No | ${head.map((k) => ft(k)).join(' | ')} |`);
  out.push('|---:|---|---|---|---|---|---|---|---|---|');
  list.forEach((c, i) => {
    const quote = c.quote.length > 60 ? `${c.quote.slice(0, 60)}…` : c.quote;
    out.push(
      `| ${i + 1} | ${escapeCell(c.categoryName)} | ${sideLabel(c.side)} | ${lineLabel(c)} | ${escapeCell(quote)} | ${escapeCell(c.body)} | ${escapeCell(c.author)} | ${fmtDate(c.createdAt)} | ${statusLabel(c)} | ${escapeCell(c.response ?? '')} |`,
    );
  });
  out.push('', `## ${ft('詳細')}`, '');
  list.forEach((c, i) => {
    out.push(`### ${i + 1}. [${c.categoryName}] ${c.fileName} ${lineLabel(c)}${paren(sideLabel(c.side))}`, '', dataComment(c), '');
    const meta = [
      `${ft('表の見出し：記入者')}: ${c.author}`,
      `${ft('表の見出し：日時')}: ${fmtDate(c.createdAt)}`,
      `${ft('表の見出し：状態')}: ${statusLabel(c)}`,
      `${ft('指摘元')}: ${c.origin === 'preview' ? ft('表の見出し：プレビュー') : ft('表の見出し：テキスト')}`,
    ];
    out.push(`- ${meta.join(sep)}`, '');
    if (c.quote.trim()) out.push(quoteBlock(c.quote), '');
    out.push(c.body.trim() || ft('（本文なし）'), '');
    if (c.response?.trim()) {
      const who = [c.respondedBy, c.respondedAt ? fmtDate(c.respondedAt) : ''].filter(Boolean).join(ja ? '　' : ', ');
      out.push(`${responseHead()}${who ? paren(who) : ''}`, '', c.response.trim(), '');
    }
  });
  return out.join('\n');
}

export function exportFileName(title: string, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const base = title.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
  return ft('{base}_レビュー_{date}.md', { base, date: `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` });
}
