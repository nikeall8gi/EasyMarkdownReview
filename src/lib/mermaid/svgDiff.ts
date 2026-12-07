/**
 * Mermaid 図の差分（描画した新旧の SVG を比べる）。
 * - ノード・サブグラフ・矢印のように ID を持つ図形は ID で対応付け、ラベルが違えば「変更」、片側にしかなければ「追加」「削除」とする。
 *   ID 末尾の連番は描画ごとに変わるので取り除く
 * - シーケンス図のメッセージ・注釈、状態遷移図の矢印のラベルなど、順番で ID が振られるものは、表示されている文字を種類ごとに突き合わせる
 * - 目盛り（日付・数値）のように自動で生まれる文字は比べない
 */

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
}

interface Item {
  key: string;
  label: string;
  els: Element[];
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
  const parts: string[] = [];
  el.querySelectorAll('foreignObject, text').forEach((t) => {
    if (isText(t) && t.closest('foreignObject')) return;
    const s = norm(t.textContent);
    if (s) parts.push(s);
  });
  return parts.join(' / ');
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
    add({ key, label: labelOf(g), els: [g], edge: false });
  });
  root.querySelectorAll('path[data-id]').forEach((p) => {
    const id = p.getAttribute('data-id') ?? '';
    const e = edgeKey(id);
    if (!e) return;
    const lbl = root.querySelector(`g.label[data-id="${cssEscape(id)}"]`);
    lbl?.querySelectorAll('foreignObject, text').forEach((t) => used.add(t));
    add({ key: e.key, label: lbl ? labelOf(lbl) : '', els: lbl ? [p, lbl] : [p], edge: true, pair: e.pair });
  });
  const texts: Item[] = [];
  root.querySelectorAll('foreignObject, text').forEach((t) => {
    if (used.has(t) || t.closest(AUTO_TEXT) || (isText(t) && t.closest('foreignObject'))) return;
    const label = norm(t.textContent);
    if (!label) return;
    const role = roleOf(t);
    texts.push({ key: `${role}\u0000${label}`, label, els: targetsOf(t, root), edge: false, role });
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
  const out: MmDiff = { changes: [], oldMarks: [], newMarks: [], sameShapes: shapeCounts(oldRoot) === shapeCounts(newRoot) };
  const seen = new Set<string>();
  const change = (kind: MmKind, text: string, edge: boolean) => {
    const k = `${kind}\u0000${edge}\u0000${text}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.changes.push({ kind, text, edge });
  };
  const mark = (list: [Element, MmKind][], it: Item, kind: MmKind) => it.els.forEach((e) => list.push([e, kind]));

  for (const [k, nb] of b.keyed) {
    const na = a.keyed.get(k);
    if (!na) {
      mark(out.newMarks, nb, 'add');
      change('add', describe(nb, b), nb.edge);
    } else if (na.label !== nb.label) {
      mark(out.oldMarks, na, 'chg');
      mark(out.newMarks, nb, 'chg');
      change('chg', nb.edge ? `${describe({ ...nb, label: '' }, b)}（${na.label || 'ラベルなし'} → ${nb.label || 'ラベルなし'}）` : `${na.label} → ${nb.label}`, nb.edge);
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
      mark(out.oldMarks, removed[i], 'chg');
      mark(out.newMarks, added[i], 'chg');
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
