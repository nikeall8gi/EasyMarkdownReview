/**
 * 描画済みブロック（DOM）同士の単語単位差分。
 * 書式（太字・表・リンク等）を保ったまま、テキストノードを分割して <ins> / <del> で囲む。
 *
 * - side  : 左（旧）の削除部分を <del>、右（新）の追加部分を <ins>
 * - inline: 右（新）に <ins> を付け、削除された文字列を <del> として該当位置へ挿入（見え消し）
 */
import { diffSeq } from '../diff/myers';
import { tokenize } from '../diff/tokenize';

const SKIP_SELECTOR = '.mermaid-block, .task-box, .emr-del, .emr-ins';

interface TokRef {
  node: Text;
  start: number;
  end: number;
  text: string;
}

export function collectTokens(root: Element): TokRef[] {
  const out: TokRef[] = [];
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* SHOW_TEXT */, {
    acceptNode: (n) => (n.parentElement?.closest(SKIP_SELECTOR) ? 2 /* REJECT */ : 1 /* ACCEPT */),
  });
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = n as Text;
    for (const tok of tokenize(t.data)) out.push({ node: t, start: tok.start, end: tok.end, text: tok.text });
  }
  return out;
}

interface Span {
  start: number;
  end: number;
}

/** 同じテキストノード内で連続するトークンをまとめ、空白だけの範囲は除く */
function groupByNode(tokens: TokRef[]): Map<Text, Span[]> {
  const map = new Map<Text, Span[]>();
  for (const t of tokens) {
    let spans = map.get(t.node);
    if (!spans) map.set(t.node, (spans = []));
    const last = spans[spans.length - 1];
    if (last && last.end === t.start) last.end = t.end;
    else spans.push({ start: t.start, end: t.end });
  }
  for (const [node, spans] of map) {
    map.set(
      node,
      spans.filter((s) => node.data.slice(s.start, s.end).trim() !== ''),
    );
  }
  return map;
}

function mk(doc: Document, tag: 'ins' | 'del'): HTMLElement {
  const el = doc.createElement(tag);
  el.className = `emr-${tag}`;
  return el;
}

function wrapRange(node: Text, start: number, end: number, tag: 'ins' | 'del') {
  const mid = node.splitText(start);
  mid.splitText(end - start);
  const el = mk(node.ownerDocument, tag);
  mid.parentNode!.insertBefore(el, mid);
  el.appendChild(mid);
}

function applyWraps(tokens: TokRef[], tag: 'ins' | 'del') {
  for (const [node, spans] of groupByNode(tokens)) {
    for (const s of [...spans].sort((a, b) => b.start - a.start)) wrapRange(node, s.start, s.end, tag);
  }
}

export interface InlineDiffResult {
  changed: boolean;
  insertedChars: number;
  deletedChars: number;
}

export function markModified(oldEl: Element, newEl: Element, mode: 'side' | 'inline'): InlineDiffResult {
  const A = collectTokens(oldEl);
  const B = collectTokens(newEl);
  const ops = diffSeq(A, B, (t) => t.text);
  const delToks: TokRef[] = [];
  const insToks: TokRef[] = [];
  const inserts: { node: Text | null; at: number; text: string }[] = [];
  let insertedChars = 0;
  let deletedChars = 0;

  for (const op of ops) {
    if (op.type === 'delete') {
      const run = A.slice(op.aStart, op.aEnd);
      delToks.push(...run);
      const text = run.map((t) => t.text).join('');
      deletedChars += text.trim().length;
      if (mode === 'inline' && text.trim() !== '') {
        const before = B[op.bStart];
        const after = B[op.bStart - 1];
        if (before) inserts.push({ node: before.node, at: before.start, text });
        else if (after) inserts.push({ node: after.node, at: after.end, text });
        else inserts.push({ node: null, at: 0, text });
      }
    } else if (op.type === 'insert') {
      const run = B.slice(op.bStart, op.bEnd);
      insToks.push(...run);
      insertedChars += run.map((t) => t.text).join('').trim().length;
    }
  }

  if (mode === 'side') {
    applyWraps(delToks, 'del');
    applyWraps(insToks, 'ins');
  } else {
    // 同じテキストノードへの操作を後ろから順に適用（位置がずれないように）
    type NodeOp = { kind: 'wrap'; start: number; end: number } | { kind: 'insert'; at: number; text: string };
    const perNode = new Map<Text, NodeOp[]>();
    for (const [node, spans] of groupByNode(insToks)) {
      perNode.set(node, spans.map((s) => ({ kind: 'wrap' as const, ...s })));
    }
    const orphan: string[] = [];
    for (const ins of inserts) {
      if (!ins.node) {
        orphan.push(ins.text);
        continue;
      }
      let ops2 = perNode.get(ins.node);
      if (!ops2) perNode.set(ins.node, (ops2 = []));
      ops2.push({ kind: 'insert', at: ins.at, text: ins.text });
    }
    for (const [node, list] of perNode) {
      list.sort((x, y) => {
        const px = x.kind === 'wrap' ? x.start : x.at;
        const py = y.kind === 'wrap' ? y.start : y.at;
        if (px !== py) return py - px;
        return x.kind === 'wrap' ? -1 : 1;
      });
      for (const o of list) {
        if (o.kind === 'wrap') wrapRange(node, o.start, o.end, 'ins');
        else {
          const after = node.splitText(Math.min(o.at, node.length));
          const del = mk(node.ownerDocument, 'del');
          del.textContent = o.text;
          after.parentNode!.insertBefore(del, after);
        }
      }
    }
    for (const text of orphan) {
      const del = mk(newEl.ownerDocument, 'del');
      del.textContent = text;
      newEl.appendChild(del);
    }
  }
  return { changed: insertedChars + deletedChars > 0, insertedChars, deletedChars };
}
