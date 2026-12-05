/**
 * テキスト比較の差分計算を差し替える（WinMerge の「空白を無視」「大文字小文字を無視」「空行を無視」相当）。
 * 行単位で正規化して対応付け、変化した範囲だけ文字単位の差分を計算する。
 */
import { Change, diff as cmDiff } from '@codemirror/merge';
import { diffSeq } from './myers';

export interface LineDiffOptions {
  ignoreWhitespace: 'none' | 'change' | 'all';
  ignoreCase: boolean;
  ignoreBlankLines: boolean;
}

interface LineInfo {
  orig: number;
  key: string;
}

function lineStarts(s: string): number[] {
  const starts = [0];
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

export function normalizeLine(line: string, o: LineDiffOptions): string {
  let t = line;
  if (o.ignoreWhitespace === 'all') t = t.replace(/[\s　]+/g, '');
  else if (o.ignoreWhitespace === 'change') t = t.replace(/[ \t　]+/g, ' ').trim();
  if (o.ignoreCase) t = t.toLowerCase();
  return t;
}

export function needsOverride(o: LineDiffOptions): boolean {
  return o.ignoreWhitespace !== 'none' || o.ignoreCase || o.ignoreBlankLines;
}

export function makeLineDiff(o: LineDiffOptions): (a: string, b: string) => readonly Change[] {
  return (a: string, b: string) => {
    const sa = lineStarts(a);
    const sb = lineStarts(b);
    const la = a.split('\n');
    const lb = b.split('\n');
    const seq = (lines: string[]): LineInfo[] => {
      const out: LineInfo[] = [];
      lines.forEach((l, i) => {
        const key = normalizeLine(l, o);
        if (o.ignoreBlankLines && key.trim() === '') return;
        out.push({ orig: i, key });
      });
      return out;
    };
    const A = seq(la);
    const B = seq(lb);
    const ops = diffSeq(A, B, (x) => x.key);
    const changes: Change[] = [];
    const lineEnd = (starts: number[], text: string, i: number) => (i + 1 < starts.length ? starts[i + 1] : text.length);

    let prevA = -1; // 直前に一致した元の行番号
    let prevB = -1;
    let i = 0;
    while (i < ops.length) {
      const op = ops[i];
      if (op.type === 'equal') {
        prevA = A[op.aEnd - 1].orig;
        prevB = B[op.bEnd - 1].orig;
        i++;
        continue;
      }
      // 連続する削除・追加をひとまとまりにする
      let delFrom = -1;
      let delTo = -1;
      let insFrom = -1;
      let insTo = -1;
      while (i < ops.length && ops[i].type !== 'equal') {
        const o2 = ops[i];
        if (o2.type === 'delete') {
          if (delFrom < 0) delFrom = A[o2.aStart].orig;
          delTo = A[o2.aEnd - 1].orig;
        } else {
          if (insFrom < 0) insFrom = B[o2.bStart].orig;
          insTo = B[o2.bEnd - 1].orig;
        }
        i++;
      }
      const fromA = delFrom >= 0 ? sa[delFrom] : prevA + 1 < sa.length ? sa[prevA + 1] : a.length;
      const toA = delFrom >= 0 ? lineEnd(sa, a, delTo) : fromA;
      const fromB = insFrom >= 0 ? sb[insFrom] : prevB + 1 < sb.length ? sb[prevB + 1] : b.length;
      const toB = insFrom >= 0 ? lineEnd(sb, b, insTo) : fromB;
      if (fromA === toA || fromB === toB) {
        changes.push(new Change(fromA, toA, fromB, toB));
      } else {
        for (const c of cmDiff(a.slice(fromA, toA), b.slice(fromB, toB))) {
          changes.push(new Change(c.fromA + fromA, c.toA + fromA, c.fromB + fromB, c.toB + fromB));
        }
      }
    }
    return changes;
  };
}

/** これより大きい文書は行単位で対応付けてから差分を取る（CodeMirror 標準の文字単位の差分は大きな文書で精度を諦めるため） */
export const LARGE_DOC_CHARS = 60_000;

/**
 * テキスト比較（MergeView）の diffConfig を決める。
 * - 無視設定があるとき、または大きな文書（数千行〜1 万行）では行単位の差分（makeLineDiff）
 * - それ以外は CodeMirror 標準の文字単位の差分
 */
export function chooseDiffConfig(o: LineDiffOptions, aLength: number, bLength: number): { override: (a: string, b: string) => readonly Change[] } | { scanLimit: number; timeout: number } {
  if (needsOverride(o) || aLength + bLength > LARGE_DOC_CHARS) return { override: makeLineDiff(o) };
  return { scanLimit: 5000, timeout: 1500 };
}
