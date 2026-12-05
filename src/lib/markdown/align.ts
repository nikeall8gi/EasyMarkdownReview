/**
 * プレビュー差分：2つの文書のブロック列を対応付ける。
 * 同一ブロックは same、置き換えられたブロックは内容の類似度で modified（単語単位で差分表示）か
 * removed / added に振り分ける。
 */
import { diffSeq, similarity } from '../diff/myers';
import { tokenize } from '../diff/tokenize';
import type { MdBlock } from './render';

export type RowStatus = 'same' | 'added' | 'removed' | 'modified';

export interface Row {
  left: MdBlock | null;
  right: MdBlock | null;
  status: RowStatus;
}

const SIM_THRESHOLD = 0.3;

const tokCache = new WeakMap<MdBlock, string[]>();
function toks(b: MdBlock): string[] {
  let t = tokCache.get(b);
  if (!t) {
    t = tokenize(b.source).map((x) => x.text).filter((x) => x.trim() !== '');
    tokCache.set(b, t);
  }
  return t;
}

function compatible(a: MdBlock, b: MdBlock): boolean {
  if (a.type === b.type) return true;
  const group = (t: string) => (t === 'bullet_list' || t === 'ordered_list' ? 'list' : t);
  return group(a.type) === group(b.type);
}

export function blockSimilarity(a: MdBlock, b: MdBlock): number {
  if (!compatible(a, b)) return 0;
  return similarity(toks(a), toks(b), (x) => x);
}

/** 削除ブロック列と追加ブロック列を、順序を保ったまま類似度最大で対応付ける */
function pairRuns(dels: MdBlock[], ins: MdBlock[]): Row[] {
  const n = dels.length;
  const m = ins.length;
  if (n === 0) return ins.map((b) => ({ left: null, right: b, status: 'added' as const }));
  if (m === 0) return dels.map((b) => ({ left: b, right: null, status: 'removed' as const }));
  if (n * m > 4000) {
    // 大量の置換は位置で対応付け（計算量の上限）
    const rows: Row[] = [];
    for (let i = 0; i < Math.max(n, m); i++) {
      const l = dels[i] ?? null;
      const r = ins[i] ?? null;
      rows.push({ left: l, right: r, status: l && r ? 'modified' : l ? 'removed' : 'added' });
    }
    return rows;
  }
  const sim: number[][] = dels.map((a) => ins.map((b) => blockSimilarity(a, b)));
  const score: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      let best = Math.max(score[i + 1][j], score[i][j + 1]);
      if (sim[i][j] >= SIM_THRESHOLD) best = Math.max(best, sim[i][j] + score[i + 1][j + 1]);
      score[i][j] = best;
    }
  }
  const rows: Row[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && sim[i][j] >= SIM_THRESHOLD && score[i][j] === sim[i][j] + score[i + 1][j + 1]) {
      rows.push({ left: dels[i], right: ins[j], status: 'modified' });
      i++;
      j++;
    } else if (i < n && (j >= m || score[i][j] === score[i + 1][j])) {
      rows.push({ left: dels[i], right: null, status: 'removed' });
      i++;
    } else {
      rows.push({ left: null, right: ins[j], status: 'added' });
      j++;
    }
  }
  return rows;
}

export function alignBlocks(a: MdBlock[], b: MdBlock[]): Row[] {
  const ops = diffSeq(a, b, (x) => x.key);
  const rows: Row[] = [];
  let dels: MdBlock[] = [];
  let ins: MdBlock[] = [];
  const flush = () => {
    if (dels.length || ins.length) rows.push(...pairRuns(dels, ins));
    dels = [];
    ins = [];
  };
  for (const op of ops) {
    if (op.type === 'equal') {
      flush();
      for (let k = 0; k < op.aEnd - op.aStart; k++) rows.push({ left: a[op.aStart + k], right: b[op.bStart + k], status: 'same' });
    } else if (op.type === 'delete') {
      dels.push(...a.slice(op.aStart, op.aEnd));
    } else {
      ins.push(...b.slice(op.bStart, op.bEnd));
    }
  }
  flush();
  return rows;
}
