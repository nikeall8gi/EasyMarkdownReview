/**
 * 3 者比較（diff3）：元の版と、そこから別々に直した 2 つの版（自分・相手）を比べる。
 * - 元→自分、元→相手の行の差分を取り、元の行の位置で重なる変更を 1 つのまとまりにする
 * - まとまりごとに「自分だけ」「相手だけ」「両方が同じ変更」「衝突（両方が違う変更）」に分ける
 * - 変わっていない所は「同じ」として、まとめて畳めるようにする
 * - 結果の文書（マージ結果）も作れる。衝突は選んだ側を使い、選んでいなければ Git と同じ印を入れる
 */
import { diffSeq } from './myers';
import { tokenize } from './tokenize';

export type Merge3Kind = 'stable' | 'mine' | 'theirs' | 'same' | 'conflict';

/** 行の範囲（0 から、終わりは含まない） */
export type Range = [number, number];

export interface Merge3Chunk {
  kind: Merge3Kind;
  base: Range;
  mine: Range;
  theirs: Range;
}

/** 衝突のまとまりで使う側（未定なら印を入れる） */
export type Merge3Pick = 'mine' | 'theirs' | 'both' | 'base';

interface Hunk {
  bStart: number;
  bEnd: number;
  oStart: number;
  oEnd: number;
  side: 'mine' | 'theirs';
}

function hunks(base: readonly string[], other: readonly string[], side: Hunk['side'], key: (s: string) => string): Hunk[] {
  const out: Hunk[] = [];
  for (const op of diffSeq(base, other, key)) {
    if (op.type === 'equal') continue;
    const last = out[out.length - 1];
    // 続いた削除と追加は 1 つの変更にする
    if (last && last.bEnd === op.aStart && last.oEnd === op.bStart) {
      last.bEnd = op.aEnd;
      last.oEnd = op.bEnd;
    } else out.push({ bStart: op.aStart, bEnd: op.aEnd, oStart: op.bStart, oEnd: op.bEnd, side });
  }
  return out;
}

/** 文字列を行に分ける（末尾の改行の後ろは行にしない） */
export function splitLines(text: string): string[] {
  const s = text.replace(/\r\n?/g, '\n');
  if (!s) return [];
  const lines = s.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * 3 つの版の行を比べて、まとまりの並びを返す。
 * key：行を比べるときの形（空白や大文字小文字を無視するとき）
 */
export function merge3(base: readonly string[], mine: readonly string[], theirs: readonly string[], key: (s: string) => string = (s) => s): Merge3Chunk[] {
  const all = [...hunks(base, mine, 'mine', key), ...hunks(base, theirs, 'theirs', key)].sort((a, b) => a.bStart - b.bStart || a.bEnd - b.bEnd || (a.side === 'mine' ? -1 : 1));
  const out: Merge3Chunk[] = [];
  const off = { mine: 0, theirs: 0 };
  let done = 0;
  const stable = (to: number) => {
    if (to > done) out.push({ kind: 'stable', base: [done, to], mine: [done + off.mine, to + off.mine], theirs: [done + off.theirs, to + off.theirs] });
  };
  let i = 0;
  while (i < all.length) {
    const lo = all[i].bStart;
    let hi = all[i].bEnd;
    const group = [all[i++]];
    // 重なる変更・すき間の無い変更は同じまとまりにする（挿入どうしが同じ位置のときも）
    while (i < all.length && (all[i].bStart < hi || all[i].bStart === lo || (all[i].bStart === hi && group.some((g) => g.side !== all[i].side)))) {
      hi = Math.max(hi, all[i].bEnd);
      group.push(all[i++]);
    }
    stable(lo);
    const range = (side: Hunk['side']): Range => {
      const hs = group.filter((h) => h.side === side);
      if (!hs.length) return [lo + off[side], hi + off[side]];
      return [hs[0].oStart - (hs[0].bStart - lo), hs[hs.length - 1].oEnd + (hi - hs[hs.length - 1].bEnd)];
    };
    const m = range('mine');
    const t = range('theirs');
    const sides = new Set(group.map((h) => h.side));
    let kind: Merge3Kind = sides.size === 2 ? 'conflict' : sides.has('mine') ? 'mine' : 'theirs';
    if (kind === 'conflict' && m[1] - m[0] === t[1] - t[0] && mine.slice(m[0], m[1]).every((s, k) => key(s) === key(theirs[t[0] + k]))) kind = 'same';
    out.push({ kind, base: [lo, hi], mine: m, theirs: t });
    off.mine = m[1] - hi;
    off.theirs = t[1] - hi;
    done = hi;
  }
  stable(base.length);
  return out;
}

/** 数（自分の変更・相手の変更・同じ変更・衝突） */
export function merge3Counts(chunks: readonly Merge3Chunk[]): Record<Exclude<Merge3Kind, 'stable'>, number> {
  const c = { mine: 0, theirs: 0, same: 0, conflict: 0 };
  for (const x of chunks) if (x.kind !== 'stable') c[x.kind]++;
  return c;
}

export interface Merge3Labels {
  mine: string;
  base: string;
  theirs: string;
}

/**
 * マージ結果の文書を作る。衝突は picks（まとまりの番号 → 使う側）に従い、選んでいなければ Git と同じ印を入れる。
 * eol：改行（元の文書に合わせる）
 */
export function mergeResult(base: readonly string[], mine: readonly string[], theirs: readonly string[], chunks: readonly Merge3Chunk[], picks: Readonly<Record<number, Merge3Pick>>, labels: Merge3Labels, eol = '\n'): { text: string; unresolved: number } {
  const out: string[] = [];
  let unresolved = 0;
  const take = (lines: readonly string[], r: Range) => out.push(...lines.slice(r[0], r[1]));
  chunks.forEach((c, i) => {
    if (c.kind === 'stable') return take(base, c.base);
    if (c.kind === 'mine' || c.kind === 'same') return take(mine, c.mine);
    if (c.kind === 'theirs') return take(theirs, c.theirs);
    const p = picks[i];
    if (p === 'mine') return take(mine, c.mine);
    if (p === 'theirs') return take(theirs, c.theirs);
    if (p === 'base') return take(base, c.base);
    if (p === 'both') {
      take(mine, c.mine);
      return take(theirs, c.theirs);
    }
    unresolved++;
    out.push(`<<<<<<< ${labels.mine}`);
    take(mine, c.mine);
    out.push(`||||||| ${labels.base}`);
    take(base, c.base);
    out.push('=======');
    take(theirs, c.theirs);
    out.push(`>>>>>>> ${labels.theirs}`);
  });
  return { text: out.length ? out.join(eol) + eol : '', unresolved };
}

/** 1 行の中の変わった部分（元の行と比べて、この行で違う所） */
export function changedSpans(baseLine: string, line: string): { text: string; changed: boolean }[] {
  if (baseLine === line) return [{ text: line, changed: false }];
  const a = tokenize(baseLine);
  const b = tokenize(line);
  // トークンが多すぎるときは、行全体を変わったものとして扱う（重くしない）
  if (a.length * b.length > 400_000) return [{ text: line, changed: true }];
  const out: { text: string; changed: boolean }[] = [];
  for (const op of diffSeq(a, b, (t) => t.text)) {
    if (op.bStart === op.bEnd) continue;
    const text = line.slice(b[op.bStart].start, b[op.bEnd - 1].end);
    const changed = op.type !== 'equal';
    const last = out[out.length - 1];
    if (last && last.changed === changed) last.text += text;
    else out.push({ text, changed });
  }
  return out;
}
