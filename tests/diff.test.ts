import { describe, it, expect } from 'vitest';
import { diffSeq, similarity, type DiffOp } from '../src/lib/diff/myers';
import { tokenize } from '../src/lib/diff/tokenize';
import { makeLineDiff, needsOverride, normalizeLine, type LineDiffOptions } from '../src/lib/diff/lineDiff';

/** 差分を適用して b を再構成できるか（正しさの検査） */
function apply<T>(a: T[], b: T[], ops: DiffOp[]): T[] {
  const out: T[] = [];
  for (const op of ops) {
    if (op.type === 'equal') out.push(...a.slice(op.aStart, op.aEnd));
    else if (op.type === 'insert') out.push(...b.slice(op.bStart, op.bEnd));
  }
  return out;
}

function editCount(ops: DiffOp[]): number {
  return ops.reduce((n, op) => n + (op.type === 'delete' ? op.aEnd - op.aStart : op.type === 'insert' ? op.bEnd - op.bStart : 0), 0);
}

describe('diffSeq（Myers 差分）', () => {
  it('同一列は equal 1 つ', () => {
    const ops = diffSeq(['a', 'b', 'c'], ['a', 'b', 'c']);
    expect(ops).toEqual([{ type: 'equal', aStart: 0, aEnd: 3, bStart: 0, bEnd: 3 }]);
  });

  it('空の列', () => {
    expect(diffSeq([], [])).toEqual([]);
    expect(diffSeq([], ['x'])).toEqual([{ type: 'insert', aStart: 0, aEnd: 0, bStart: 0, bEnd: 1 }]);
    expect(diffSeq(['x'], [])).toEqual([{ type: 'delete', aStart: 0, aEnd: 1, bStart: 0, bEnd: 0 }]);
  });

  it('最小編集で b を再構成できる', () => {
    const a = 'ABCABBA'.split('');
    const b = 'CBABAC'.split('');
    const ops = diffSeq(a, b);
    expect(apply(a, b, ops)).toEqual(b);
    expect(editCount(ops)).toBe(5); // 既知の最短編集距離
  });

  it('ランダムな列でも常に b を再構成できる', () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let k = 0; k < 200; k++) {
      const a = Array.from({ length: Math.floor(rnd() * 30) }, () => 'abcd'[Math.floor(rnd() * 4)]);
      const b = Array.from({ length: Math.floor(rnd() * 30) }, () => 'abcd'[Math.floor(rnd() * 4)]);
      const ops = diffSeq(a, b);
      expect(apply(a, b, ops)).toEqual(b);
      // a 側の範囲が連続して全体を覆う
      let ai = 0;
      for (const op of ops) {
        expect(op.aStart).toBe(ai);
        ai = op.aEnd;
      }
      expect(ai).toBe(a.length);
    }
  });

  it('キー関数で比較する', () => {
    const ops = diffSeq([{ v: 1 }, { v: 2 }], [{ v: 1 }, { v: 3 }], (x) => x.v);
    expect(ops.map((o) => o.type)).toEqual(['equal', 'delete', 'insert']);
  });

  it('大きな入力でも短時間で終わる', () => {
    const a = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
    const b = a.map((l, i) => (i % 50 === 0 ? `${l} changed` : l));
    const t = performance.now();
    const ops = diffSeq(a, b);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(apply(a, b, ops)).toEqual(b);
  });

  it('similarity', () => {
    expect(similarity(['a', 'b'], ['a', 'b'])).toBe(1);
    expect(similarity(['a'], ['b'])).toBe(0);
    const s = similarity(['a', 'b', 'c', 'd'], ['a', 'b', 'x', 'd']);
    expect(s).toBeGreaterThan(0.5);
    expect(s).toBeLessThan(1);
  });
});

describe('tokenize', () => {
  it('位置情報が元の文字列と一致する', () => {
    const s = 'Hello, 世界！ これはテストです。abc_123';
    const toks = tokenize(s);
    expect(toks.map((t) => t.text).join('')).toBe(s);
    for (const t of toks) expect(s.slice(t.start, t.end)).toBe(t.text);
  });

  it('日本語を 1 文字ずつではなく語の単位に分ける', () => {
    const toks = tokenize('東京都の天気').map((t) => t.text);
    expect(toks.length).toBeLessThan('東京都の天気'.length);
  });
});

describe('行差分（空白・大文字小文字・空行の無視）', () => {
  const none: LineDiffOptions = { ignoreWhitespace: 'none', ignoreCase: false, ignoreBlankLines: false };

  it('normalizeLine', () => {
    expect(normalizeLine('  A  b\tC ', { ...none, ignoreWhitespace: 'change' })).toBe('A b C');
    expect(normalizeLine('  A  b\tC　', { ...none, ignoreWhitespace: 'all' })).toBe('AbC');
    expect(normalizeLine('ABC', { ...none, ignoreCase: true })).toBe('abc');
  });

  it('needsOverride', () => {
    expect(needsOverride(none)).toBe(false);
    expect(needsOverride({ ...none, ignoreCase: true })).toBe(true);
    expect(needsOverride({ ...none, ignoreBlankLines: true })).toBe(true);
  });

  it('空白の違いだけの行は差分にならない', () => {
    const diff = makeLineDiff({ ...none, ignoreWhitespace: 'all' });
    expect(diff('a b\nc\n', 'a  b\nc\n')).toEqual([]);
    expect(diff('a b\nc\n', 'a b\nd\n').length).toBeGreaterThan(0);
  });

  it('大文字小文字だけの違いは差分にならない', () => {
    const diff = makeLineDiff({ ...none, ignoreCase: true });
    expect(diff('Hello\nWorld', 'hello\nWORLD')).toEqual([]);
  });

  it('空行の追加・削除は差分にならない', () => {
    const diff = makeLineDiff({ ...none, ignoreBlankLines: true });
    expect(diff('a\nb\n', 'a\n\n\nb\n')).toEqual([]);
  });

  it('変更箇所の位置が正しい', () => {
    const diff = makeLineDiff({ ...none, ignoreCase: true });
    const a = 'one\ntwo\nthree\n';
    const b = 'ONE\n2\nthree\n';
    const ch = diff(a, b);
    expect(ch.length).toBeGreaterThan(0);
    for (const c of ch) {
      expect(a.slice(c.fromA, c.toA)).not.toContain('one');
      expect(a.slice(c.fromA, c.toA)).not.toContain('three');
    }
    expect(ch.some((c) => a.slice(c.fromA, c.toA).includes('two') || b.slice(c.fromB, c.toB).includes('2'))).toBe(true);
  });
});
