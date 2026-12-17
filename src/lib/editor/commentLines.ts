/**
 * 編集で行が増えたり減ったりしたとき、コメントの行番号を本文に合わせて動かす
 * （印と書き出しが、元の文の行を指し続けるように）
 */
import type { ChangeDesc, Text } from '@codemirror/state';
import type { ReviewComment, Side } from '../types';

export interface MovedLines {
  id: string;
  lineStart: number;
  lineEnd: number;
}

/** 動いたコメントだけを返す */
export function mapCommentLines(comments: readonly ReviewComment[], side: Side, before: Text, after: Text, changes: ChangeDesc): MovedLines[] {
  const out: MovedLines[] = [];
  for (const c of comments) {
    if (c.side !== side || c.lineStart < 1 || c.lineStart > before.lines) continue;
    const from = before.line(c.lineStart).from;
    const to = before.line(Math.min(before.lines, Math.max(c.lineStart, c.lineEnd))).to;
    // 行の頭に入れた改行は、コメントの行を下へ押す（assoc 1）。行の終わりに足した行は含めない（assoc -1）
    const lineStart = after.lineAt(changes.mapPos(from, 1)).number;
    const lineEnd = Math.max(lineStart, after.lineAt(changes.mapPos(to, -1)).number);
    if (lineStart !== c.lineStart || lineEnd !== c.lineEnd) out.push({ id: c.id, lineStart, lineEnd });
  }
  return out;
}
