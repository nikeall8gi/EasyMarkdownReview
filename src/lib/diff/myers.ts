/**
 * Myers の O(ND) 差分アルゴリズム（汎用・配列用）。
 * プレビュー差分（ブロック単位・単語単位）や空白無視時の行差分で使用する。
 *
 * 低スペック PC 向けに、差分量 D が上限を超えたら精密計算をやめて「全削除＋全追加」にフォールバックする。
 */

export type OpType = 'equal' | 'delete' | 'insert';

export interface DiffOp {
  type: OpType;
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

const MAX_D = 2000;

function toIds<T>(a: readonly T[], b: readonly T[], key: (x: T) => string | number): [Int32Array, Int32Array] {
  const map = new Map<string | number, number>();
  const id = (x: T) => {
    const k = key(x);
    let v = map.get(k);
    if (v === undefined) {
      v = map.size;
      map.set(k, v);
    }
    return v;
  };
  return [Int32Array.from(a, id), Int32Array.from(b, id)];
}

function push(ops: DiffOp[], type: OpType, aStart: number, aEnd: number, bStart: number, bEnd: number) {
  if (aStart === aEnd && bStart === bEnd) return;
  const last = ops[ops.length - 1];
  if (last && last.type === type && last.aEnd === aStart && last.bEnd === bStart) {
    last.aEnd = aEnd;
    last.bEnd = bEnd;
  } else {
    ops.push({ type, aStart, aEnd, bStart, bEnd });
  }
}

/** a[aOff..aOff+n) と b[bOff..bOff+m) の差分（中間部分） */
function myers(a: Int32Array, b: Int32Array, aOff: number, bOff: number, n: number, m: number, out: DiffOp[]) {
  if (n === 0 && m === 0) return;
  if (n === 0) return push(out, 'insert', aOff, aOff, bOff, bOff + m);
  if (m === 0) return push(out, 'delete', aOff, aOff + n, bOff, bOff);

  const max = n + m;
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  const limit = Math.min(max, MAX_D);

  outer: for (let d = 0; d <= limit; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) x = v[off + k + 1];
      else x = v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[aOff + x] === b[bOff + y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break outer;
      }
    }
  }

  if (found < 0) {
    // 差分が多すぎる：精密計算を諦める
    push(out, 'delete', aOff, aOff + n, bOff, bOff);
    push(out, 'insert', aOff + n, aOff + n, bOff, bOff + m);
    return;
  }

  const edits: number[] = []; // 0: equal, 1: delete, 2: insert（逆順）
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const snap = trace[d];
    const get = (k: number) => snap[k + d + 1];
    const k = x - y;
    const prevK = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1;
    const prevX = get(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      edits.push(0);
      x--;
      y--;
    }
    if (x === prevX) {
      edits.push(2);
      y--;
    } else {
      edits.push(1);
      x--;
    }
  }
  while (x > 0 && y > 0) {
    edits.push(0);
    x--;
    y--;
  }

  let ai = aOff;
  let bi = bOff;
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    if (e === 0) {
      push(out, 'equal', ai, ai + 1, bi, bi + 1);
      ai++;
      bi++;
    } else if (e === 1) {
      push(out, 'delete', ai, ai + 1, bi, bi);
      ai++;
    } else {
      push(out, 'insert', ai, ai, bi, bi + 1);
      bi++;
    }
  }
}

/** 2つの配列の差分を計算する。key で要素の同一性を判定する。 */
export function diffSeq<T>(a: readonly T[], b: readonly T[], key: (x: T) => string | number = (x) => String(x)): DiffOp[] {
  const [A, B] = toIds(a, b, key);
  const ops: DiffOp[] = [];
  let pre = 0;
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre++;
  let suf = 0;
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf++;
  push(ops, 'equal', 0, pre, 0, pre);
  myers(A, B, pre, pre, A.length - pre - suf, B.length - pre - suf, ops);
  push(ops, 'equal', A.length - suf, A.length, B.length - suf, B.length);
  return ops;
}

/** 類似度（0〜1）。Dice 係数 */
export function similarity<T>(a: readonly T[], b: readonly T[], key: (x: T) => string | number = (x) => String(x)): number {
  if (a.length === 0 && b.length === 0) return 1;
  let same = 0;
  for (const op of diffSeq(a, b, key)) if (op.type === 'equal') same += op.aEnd - op.aStart;
  return (2 * same) / (a.length + b.length);
}
