/**
 * Mermaid 図の差分（描画した新旧の SVG を比べる）。
 * - ノード・サブグラフ・矢印のように ID を持つ図形は ID で対応付け、ラベルが違えば「変更」、片側にしかなければ「追加」「削除」とする。
 *   ID 末尾の連番は描画ごとに変わるので取り除く
 * - シーケンス図のメッセージ・注釈、状態遷移図の矢印のラベルなど、順番で ID が振られるものは、表示されている文字を種類ごとに突き合わせる
 * - 目盛り（日付・数値）のように自動で生まれる文字は比べない
 */

import { diffSeq, type DiffOp } from '../diff/myers';
import { tokenize } from '../diff/tokenize';
import { tl } from '../i18n.svelte';

export type MmKind = 'add' | 'del' | 'chg';

export interface MmChange {
  kind: MmKind;
  /** 一覧に出す説明（変更は「旧 → 新」） */
  text: string;
  edge: boolean;
}

export interface MmDiff {
  changes: MmChange[];
  /** 図形に付ける印（旧・新それぞれの SVG の要素） */
  oldMarks: [Element, MmKind][];
  newMarks: [Element, MmKind][];
  /** 描かれている図形の数が新旧で同じか（変更点が見つからないとき、本当に同じ図かを示す） */
  sameShapes: boolean;
  /** 文字が変わった図形の、新旧の文字の要素（変わった文字だけに印を付けるのに使う） */
  textPairs: TextPair[];
}

export interface TextPair {
  old: Element[];
  new: Element[];
}

interface Item {
  key: string;
  label: string;
  els: Element[];
  /** 文字の要素（foreignObject・text） */
  texts: Element[];
  edge: boolean;
  /** 文字で対応付けるときの種類（messageText など） */
  role?: string;
  /** 矢印の両端を表す ID の組（例：A_B） */
  pair?: string;
}

interface Side {
  keyed: Map<string, Item>;
  texts: Item[];
}

/** 描画ごとに付く ID の頭（engine.ts の emr-mm-番号） */
const RENDER_PREFIX = /^emr-mm-\d+-/;
/** 自動で生まれる文字（軸の目盛り・格子） */
const AUTO_TEXT = '.tick, .grid, [class*="axis"]';
const NODE_PREFIX = /^(flowchart|classId|state|entity)-(.+)-\d+$/;

const norm = (s: string | null | undefined) =>
  (s ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '') // 自動修正で補う見えない文字
    .replace(/\s+/g, ' ')
    .trim();
const isText = (e: Element) => e.tagName.toLowerCase() === 'text';
const SHAPES = new Set(['rect', 'polygon', 'circle', 'ellipse', 'path']);
const cssEscape = (s: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));

/** 図形の中の文字（複数行は「 / 」でつなぐ） */
function labelOf(el: Element): string {
  return textEls(el)
    .map((t) => norm(t.textContent))
    .filter(Boolean)
    .join(' / ');
}

/** 図形の中の文字の要素（foreignObject の中の予備の text は除く） */
function textEls(el: Element): Element[] {
  return Array.from(el.querySelectorAll('foreignObject, text')).filter((t) => !(isText(t) && t.closest('foreignObject')));
}

/** 矢印の ID から、対応付けのキーと両端の組を作る。順番で振られる ID（edge0・i0）は null */
function edgeKey(dataId: string): { key: string; pair?: string } | null {
  const s = dataId.replace(RENDER_PREFIX, '');
  if (/^(edge|i)\d+$/.test(s)) return null;
  let m = /^L_(.+)_\d+$/.exec(s);
  if (m) return { key: `L_${m[1]}`, pair: m[1] };
  m = /^id_(.+)_\d+$/.exec(s);
  if (m) {
    // ER 図は両端の ID にも連番が付く（entity-CUSTOMER-0）
    const pair = m[1].replace(/(entity-.+?)-\d+(?=_|$)/g, '$1');
    return { key: `id_${pair}`, pair };
  }
  return { key: s };
}

function roleOf(t: Element): string {
  const own = t.getAttribute('class')?.split(/\s+/).find(Boolean);
  if (own) return own;
  const g = t.closest('g[class]');
  return g?.getAttribute('class')?.split(/\s+/).find(Boolean) ?? t.tagName.toLowerCase();
}

/** 文字に印を付けるときの対象（枠のある図形の中なら枠ごと） */
function targetsOf(t: Element, root: ParentNode): Element[] {
  const g = t.parentElement;
  const out: Element[] = [];
  if (g && g.tagName.toLowerCase() === 'g' && Array.from(g.children).some((c) => SHAPES.has(c.tagName.toLowerCase()))) out.push(g);
  else out.push(t);
  // ガントのタスクは文字（id-text）と棒（id）が別の要素
  const id = t.getAttribute('id');
  if (id?.endsWith('-text')) {
    const bar = root.querySelector(`[id="${cssEscape(id.slice(0, -5))}"]`);
    if (bar) out.push(bar);
  }
  return out;
}

function collect(root: ParentNode): Side {
  const keyed = new Map<string, Item>();
  const used = new Set<Element>();
  const add = (it: Item) => {
    let k = it.key;
    for (let n = 1; keyed.has(k); n++) k = `${it.key}#${n}`;
    it.key = k;
    keyed.set(k, it);
  };
  root.querySelectorAll('g.node[id], g.cluster[id]').forEach((g) => {
    const raw = g.id.replace(RENDER_PREFIX, '');
    const key = g.classList.contains('cluster') ? `cluster-${raw}` : raw.replace(NODE_PREFIX, '$1-$2');
    g.querySelectorAll('foreignObject, text').forEach((t) => used.add(t));
    add({ key, label: labelOf(g), els: [g], texts: textEls(g), edge: false });
  });
  root.querySelectorAll('path[data-id]').forEach((p) => {
    const id = p.getAttribute('data-id') ?? '';
    const e = edgeKey(id);
    if (!e) return;
    const lbl = root.querySelector(`g.label[data-id="${cssEscape(id)}"]`);
    lbl?.querySelectorAll('foreignObject, text').forEach((t) => used.add(t));
    add({ key: e.key, label: lbl ? labelOf(lbl) : '', els: lbl ? [p, lbl] : [p], texts: lbl ? textEls(lbl) : [], edge: true, pair: e.pair });
  });
  const texts: Item[] = [];
  /** 1 つの枠（注釈の箱など）に入った複数行の文字は、まとめて 1 つにする（行が増えても枠ごと「追加」にしない） */
  const byFrame = new Map<Element, Item>();
  root.querySelectorAll('foreignObject, text').forEach((t) => {
    if (used.has(t) || t.closest(AUTO_TEXT) || (isText(t) && t.closest('foreignObject'))) return;
    const label = norm(t.textContent);
    if (!label) return;
    const role = roleOf(t);
    const els = targetsOf(t, root);
    const g = els[0] !== t && els.length === 1 ? els[0] : null;
    const one = g && Array.from(g.children).filter((c) => SHAPES.has(c.tagName.toLowerCase())).length === 1;
    const same = one ? byFrame.get(g) : undefined;
    if (same && same.role === role) {
      same.label += ` / ${label}`;
      same.key = `${role}\u0000${same.label}`;
      same.texts.push(t);
      return;
    }
    const it: Item = { key: `${role}\u0000${label}`, label, els, texts: [t], edge: false, role };
    if (one) byFrame.set(g, it);
    texts.push(it);
  });
  return { keyed, texts };
}

/** 一覧に出す名前（矢印は両端のノード名） */
function describe(it: Item, side: Side): string {
  if (!it.edge) return it.label || it.key.replace(/^(flowchart|classId|state|entity|cluster)-/, '').replace(/#\d+$/, '');
  const name = (id: string) => {
    for (const k of [id, `flowchart-${id}`, `classId-${id}`, `state-${id}`]) {
      const n = side.keyed.get(k);
      // クラス図などはメンバーも並ぶので、1 行目（名前）だけを使う
      if (n && !n.edge) return n.label.split(' / ')[0] || id.replace(/^entity-/, '');
    }
    return null;
  };
  if (it.pair) {
    // ID に _ が含まれることがあるので、両端とも見つかる区切りを探す
    for (let i = it.pair.indexOf('_'); i > 0; i = it.pair.indexOf('_', i + 1)) {
      const a = name(it.pair.slice(0, i));
      const b = name(it.pair.slice(i + 1));
      if (a && b) return `${a} → ${b}${it.label ? `（${it.label}）` : ''}`;
    }
  }
  return it.label || it.key.replace(/#\d+$/, '');
}

/** 描かれている図形の数（種類ごと）。文字のない線の追加のように、対応付けで特定できない変更を見逃さないために使う */
function shapeCounts(root: ParentNode): string {
  const n = new Map<string, number>();
  root.querySelectorAll('path, line, rect, polygon, circle, ellipse, text, foreignObject').forEach((e) => {
    if (e.closest('defs, marker') || e.closest(AUTO_TEXT)) return;
    const t = e.tagName.toLowerCase();
    n.set(t, (n.get(t) ?? 0) + 1);
  });
  return [...n.keys()].sort().map((k) => `${k}:${n.get(k)}`).join(',');
}

export function diffMermaidSvg(oldRoot: ParentNode, newRoot: ParentNode): MmDiff {
  const a = collect(oldRoot);
  const b = collect(newRoot);
  const out: MmDiff = { changes: [], oldMarks: [], newMarks: [], sameShapes: shapeCounts(oldRoot) === shapeCounts(newRoot), textPairs: [] };
  const seen = new Set<string>();
  const change = (kind: MmKind, text: string, edge: boolean) => {
    const k = `${kind}\u0000${edge}\u0000${text}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.changes.push({ kind, text, edge });
  };
  const mark = (list: [Element, MmKind][], it: Item, kind: MmKind) => it.els.forEach((e) => list.push([e, kind]));
  /** 文字が変わった図形：枠（線）にだけ印を付け、文字は変わったところだけを後で印にする（applyTextDiff） */
  const frame = (it: Item) => it.els.filter((e) => !isText(e) && e.tagName.toLowerCase() !== 'foreignobject');
  const changed = (na: Item, nb: Item) => {
    frame(na).forEach((e) => out.oldMarks.push([e, 'chg']));
    frame(nb).forEach((e) => out.newMarks.push([e, 'chg']));
    out.textPairs.push({ old: na.texts, new: nb.texts });
  };

  for (const [k, nb] of b.keyed) {
    const na = a.keyed.get(k);
    if (!na) {
      mark(out.newMarks, nb, 'add');
      change('add', describe(nb, b), nb.edge);
    } else if (na.label !== nb.label) {
      changed(na, nb);
      change('chg', nb.edge ? `${describe({ ...nb, label: '' }, b)}（${na.label || tl('ラベルなし')} → ${nb.label || tl('ラベルなし')}）` : `${na.label} → ${nb.label}`, nb.edge);
    }
  }
  for (const [k, na] of a.keyed) {
    if (b.keyed.has(k)) continue;
    mark(out.oldMarks, na, 'del');
    change('del', describe(na, a), na.edge);
  }

  // 文字で対応付けるもの：種類ごとに同じ文字を打ち消し、残りを順に組にして「変更」、余りを「追加」「削除」とする
  const roles = new Set([...a.texts, ...b.texts].map((t) => t.role ?? ''));
  for (const role of roles) {
    const olds = a.texts.filter((t) => t.role === role);
    const news = b.texts.filter((t) => t.role === role);
    const pool = new Map<string, number>();
    for (const t of olds) pool.set(t.label, (pool.get(t.label) ?? 0) + 1);
    const added = news.filter((t) => {
      const n = pool.get(t.label) ?? 0;
      if (n > 0) pool.set(t.label, n - 1);
      return n === 0;
    });
    const removed = olds.filter((t) => {
      const n = pool.get(t.label) ?? 0;
      if (n > 0) pool.set(t.label, n - 1);
      return n > 0;
    });
    const pairs = Math.min(added.length, removed.length);
    for (let i = 0; i < pairs; i++) {
      changed(removed[i], added[i]);
      change('chg', `${removed[i].label} → ${added[i].label}`, false);
    }
    for (const t of added.slice(pairs)) {
      mark(out.newMarks, t, 'add');
      change('add', t.label, false);
    }
    for (const t of removed.slice(pairs)) {
      mark(out.oldMarks, t, 'del');
      change('del', t.label, false);
    }
  }
  const order: Record<MmKind, number> = { chg: 0, add: 1, del: 2 };
  out.changes.sort((x, y) => order[x.kind] - order[y.kind]);
  return out;
}

export const MARK_CLASS: Record<MmKind, string> = { add: 'emr-mm-add', del: 'emr-mm-del', chg: 'emr-mm-chg' };

/** 印（クラス）を付ける。戻り値は付けた数 */
export function applyMarks(marks: [Element, MmKind][]): number {
  for (const [el, k] of marks) el.classList.add(MARK_CLASS[k]);
  return marks.length;
}

/** 描画済みの SVG 文字列を、比べるための要素にする（画面には入れない） */
export function parseSvg(svg: string): Element | null {
  const doc = new DOMParser().parseFromString(`<div>${svg}</div>`, 'text/html');
  return doc.querySelector('svg');
}

/* ---- 図形の中の文字の差分（変わった文字だけに印を付ける） ---- */

export const TEXT_MARK_CLASS = { ins: 'emr-mm-tins', del: 'emr-mm-tdel' } as const;

type Range = [number, number];

/** 印を付けない文字（空白・見えない文字だけの範囲） */
const BLANK = /^[\s​-‍⁠﻿]*$/;

/** 差分の操作を「変わったところ」のまとまりごとに呼ぶ */
function eachHunk(ops: DiffOp[], fn: (as: number, ae: number, bs: number, be: number) => void) {
  let run: [number, number, number, number] | null = null;
  for (const op of ops) {
    if (op.type === 'equal') {
      if (run) fn(...run);
      run = null;
    } else if (!run) run = [op.aStart, op.aEnd, op.bStart, op.bEnd];
    else run = [run[0], op.aEnd, run[2], op.bEnd];
  }
  if (run) fn(...run);
}

/** 範囲の端の空白を除いて追加する（空白・見えない文字だけなら追加しない） */
function pushRange(out: Range[], s: string, from: number, to: number) {
  while (from < to && /\s/.test(s[from])) from++;
  while (from < to && /\s/.test(s[to - 1])) to--;
  if (from < to && !BLANK.test(s.slice(from, to))) out.push([from, to]);
}

/** 消えた文字と、新しい文字列の中でそれがあった位置（見え消しで取り消し線つきで差し込む） */
export interface DelAt {
  pos: number;
  text: string;
}

function pushDelAt(out: DelAt[], pos: number, text: string) {
  const t = text.trim();
  if (t && !BLANK.test(t)) out.push({ pos, text: t });
}

/** 1 行（または数行のまとまり）の中を単語で突き合わせる。off は文字列全体での位置 */
function wordRanges(a: string, b: string, offA: number, offB: number, del: Range[], ins: Range[], A: string, B: string, delAt: DelAt[]) {
  const ta = tokenize(a);
  const tb = tokenize(b);
  const ops = diffSeq(
    ta.map((t) => t.text),
    tb.map((t) => t.text),
  );
  eachHunk(ops, (as, ae, bs, be) => {
    let s1 = as < ta.length ? ta[as].start : a.length;
    let e1 = as < ae ? ta[ae - 1].end : s1;
    let s2 = bs < tb.length ? tb[bs].start : b.length;
    let e2 = bs < be ? tb[be - 1].end : s2;
    // 前後の同じ文字は変わっていない（「受付」→「受付済」の「受付」など）
    while (s1 < e1 && s2 < e2 && a[s1] === b[s2]) s1++, s2++;
    while (s1 < e1 && s2 < e2 && a[e1 - 1] === b[e2 - 1]) e1--, e2--;
    pushRange(del, A, offA + s1, offA + e1);
    pushRange(ins, B, offB + s2, offB + e2);
    pushDelAt(delAt, offB + s2, a.slice(s1, e1));
  });
}

/**
 * 旧・新の文字列のうち、変わった文字の範囲（[始め, 終わり)）。行で突き合わせ、変わった行の中は単語で、さらに前後の同じ文字を除いて細かくする。
 * delAt は消えた文字と、新しい文字列の中の位置
 */
export function textDiffRanges(a: string, b: string): { del: Range[]; ins: Range[]; delAt: DelAt[] } {
  const del: Range[] = [];
  const ins: Range[] = [];
  const delAt: DelAt[] = [];
  const la = a.split('\n');
  const lb = b.split('\n');
  const starts = (ls: string[]) => {
    const r: number[] = [];
    let p = 0;
    for (const l of ls) r.push(p), (p += l.length + 1);
    return r;
  };
  const sa = starts(la);
  const sb = starts(lb);
  eachHunk(diffSeq(la, lb), (as, ae, bs, be) => {
    // まるごと増えた・消えた行は行ごと
    if (as === ae) for (let i = bs; i < be; i++) pushRange(ins, b, sb[i], sb[i] + lb[i].length);
    else if (bs === be) {
      for (let i = as; i < ae; i++) pushRange(del, a, sa[i], sa[i] + la[i].length);
      // 消えた行は、新しい文字列の次の行の頭（最後なら末尾）に置く
      pushDelAt(delAt, bs < lb.length ? sb[bs] : b.length, la.slice(as, ae).join(' '));
    } else {
      const ea = sa[ae - 1] + la[ae - 1].length;
      const eb = sb[be - 1] + lb[be - 1].length;
      wordRanges(a.slice(sa[as], ea), b.slice(sb[bs], eb), sa[as], sb[bs], del, ins, a, b, delAt);
    }
  });
  return { del, ins, delAt };
}

interface TextRun {
  node: Text;
  start: number;
}

/** 文字の要素の中の文字（ノードごとの位置つき）。要素・ノードの間は改行でつなぐ */
function textRuns(els: Element[]): { text: string; runs: TextRun[] } {
  let text = '';
  const runs: TextRun[] = [];
  for (const el of els) {
    const doc = el.ownerDocument;
    const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const p = n.parentElement;
      if (!p || p.closest('style, title, desc') || (p.closest('foreignObject') && p.closest('text'))) continue;
      if (BLANK.test(n.data)) continue;
      if (text) text += '\n';
      runs.push({ node: n, start: text.length });
      text += n.data;
    }
  }
  return { text, runs };
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 文字の範囲を印の要素（SVG の文字なら tspan、HTML なら span）で包む。
 * dels があれば、消えた文字をその位置に取り消し線の印で差し込む（見え消し）
 */
function wrapRanges(runs: TextRun[], ranges: Range[], cls: string, dels: DelAt[] = [], delCls = ''): number {
  let n = 0;
  // 消えた文字は、その位置を含む（または末尾に接する）最初の文字のかたまりに置く
  const home = dels.map((d) => {
    const i = runs.findIndex((r) => d.pos <= r.start + r.node.data.length);
    return i < 0 ? runs.length - 1 : i;
  });
  runs.forEach(({ node, start }, ri) => {
    const end = start + node.data.length;
    type Piece = { s: number; e: number; del?: string };
    const local: Piece[] = ranges
      .map(([s, e]) => ({ s: Math.max(s, start) - start, e: Math.min(e, end) - start }))
      .filter(({ s, e }) => s < e && !BLANK.test(node.data.slice(s, e)));
    dels.forEach((d, i) => {
      if (home[i] !== ri) return;
      const p = Math.min(Math.max(d.pos - start, 0), node.data.length);
      local.push({ s: p, e: p, del: d.text });
    });
    if (!local.length) return;
    // 同じ位置では、消えた文字を先に（~~旧~~新 の順）
    local.sort((x, y) => x.s - y.s || (x.del !== undefined ? -1 : 0) - (y.del !== undefined ? -1 : 0));
    const parent = node.parentNode as Element | null;
    if (!parent) return;
    const doc = node.ownerDocument;
    const svg = parent.namespaceURI === SVG_NS;
    const frag = doc.createDocumentFragment();
    const mark = (text: string, c: string) => {
      const w = svg ? doc.createElementNS(SVG_NS, 'tspan') : doc.createElement('span');
      w.setAttribute('class', c);
      w.textContent = text;
      frag.append(w);
      n++;
    };
    let pos = 0;
    for (const pc of local) {
      if (pc.s > pos) frag.append(doc.createTextNode(node.data.slice(pos, pc.s)));
      pos = Math.max(pos, pc.s);
      if (pc.del !== undefined) mark(pc.del, delCls);
      else if (pc.e > pos) {
        mark(node.data.slice(pos, pc.e), cls);
        pos = pc.e;
      }
    }
    if (pos < node.data.length) frag.append(doc.createTextNode(node.data.slice(pos)));
    parent.replaceChild(frag, node);
  });
  return n;
}

/**
 * 文字が変わった図形の、変わった文字だけに印を付ける（side の側の図に付ける）。戻り値は付けた数。
 * showDeleted（見え消し）なら、新しい図に消えた文字も取り消し線で差し込む
 */
export function applyTextDiff(pairs: TextPair[], side: 'old' | 'new', showDeleted = false): number {
  let n = 0;
  for (const p of pairs) {
    const a = textRuns(p.old);
    const b = textRuns(p.new);
    const r = textDiffRanges(a.text, b.text);
    if (side === 'old') n += wrapRanges(a.runs, r.del, TEXT_MARK_CLASS.del);
    else n += wrapRanges(b.runs, r.ins, TEXT_MARK_CLASS.ins, showDeleted ? r.delAt : [], TEXT_MARK_CLASS.del);
  }
  return n;
}
