/**
 * Mermaid 図の差分強調。
 * 新旧のソースを行単位で比較し、変更行に含まれるノード ID・ラベルを抽出して、
 * 描画済み SVG の該当図形を赤枠・赤字（＋点滅）で示す。
 */
import { diffSeq } from '../diff/myers';

export interface MermaidTerms {
  labels: Set<string>;
  ids: Set<string>;
  edges: Set<string>;
}

const KEYWORDS = new Set([
  'graph', 'flowchart', 'subgraph', 'end', 'style', 'classdef', 'class', 'click', 'linkstyle', 'direction', 'participant', 'actor',
  'note', 'loop', 'alt', 'else', 'opt', 'par', 'and', 'rect', 'activate', 'deactivate', 'autonumber', 'title', 'section',
  'dateformat', 'axisformat', 'tb', 'td', 'bt', 'rl', 'lr', 'over', 'left', 'right', 'of', 'as', 'critical', 'break',
]);

const norm = (s: string) =>
  s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/#quot;/g, '"')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export function extractTerms(line: string, into: MermaidTerms) {
  const l = line.trim();
  if (!l || l.startsWith('%%')) return;
  for (const m of l.matchAll(/[[({>]+\s*"?([^[\](){}"|]+?)"?\s*[\])}]+/g)) {
    const t = norm(m[1]);
    if (t) into.labels.add(t);
  }
  for (const m of l.matchAll(/\|"?([^|"]+)"?\|/g)) into.labels.add(norm(m[1]));
  for (const m of l.matchAll(/"([^"]+)"/g)) into.labels.add(norm(m[1]));
  const colon = /:\s*([^:]+)$/.exec(l);
  if (colon && !l.includes(':::')) into.labels.add(norm(colon[1]));
  const part = /^(participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i.exec(l);
  if (part) {
    into.ids.add(part[2]);
    if (part[3]) into.labels.add(norm(part[3]));
  }
  for (const m of l.matchAll(/(?:^|[\s;&>-])([\p{L}\p{N}_][\p{L}\p{N}_-]*)(?=\s*(?:[[({>]|-->|---|-\.|==>|->>|-->>|$|;|&|:::|:))/gu)) {
    if (!KEYWORDS.has(m[1].toLowerCase())) into.ids.add(m[1]);
  }
  // 始点ノードに形状・ラベル（A[開始] / A("x") / A:::cls）が付いていても矢印を検出する
  const edge =
    /^([\p{L}\p{N}_]+(?:-(?!-|\.|>)[\p{L}\p{N}_]+)*)\s*(?:[[({>]+(?:"[^"]*"|[^\])}"])*[\])}]+)?(?::::[\w-]+)?\s*(?:-->|---|==>|-\.->|->>|-->>|-\.-)\s*(?:\|[^|]*\|\s*)?([\p{L}\p{N}_]+(?:-(?!-|\.|>)[\p{L}\p{N}_]+)*)/u.exec(l);
  if (edge) into.edges.add(`${edge[1]}\u0000${edge[2]}`);
}

export function diffMermaidTerms(oldSrc: string, newSrc: string): { added: MermaidTerms; removed: MermaidTerms } {
  const a = oldSrc.split('\n').map((s) => s.trim());
  const b = newSrc.split('\n').map((s) => s.trim());
  const added: MermaidTerms = { labels: new Set(), ids: new Set(), edges: new Set() };
  const removed: MermaidTerms = { labels: new Set(), ids: new Set(), edges: new Set() };
  for (const op of diffSeq(a, b)) {
    if (op.type === 'delete') a.slice(op.aStart, op.aEnd).forEach((l) => extractTerms(l, removed));
    if (op.type === 'insert') b.slice(op.bStart, op.bEnd).forEach((l) => extractTerms(l, added));
  }
  // 両方に現れる語（変更行に残っているだけの不変部分）は強調しない
  for (const key of ['labels', 'ids', 'edges'] as const) {
    for (const t of [...added[key]]) {
      if (removed[key].has(t)) {
        added[key].delete(t);
        removed[key].delete(t);
      }
    }
  }
  return { added, removed };
}

const GROUP_SEL = 'g.node, g.cluster, g.edgeLabel, g.actor, g.task, g.mindmap-node, g.section, g.classGroup, g.stateGroup, g.statediagram-state, g.er, g.entity';

function cssEscape(s: string) {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '\\$&');
}

/** SVG 内の該当図形にクラスを付ける。戻り値は付けた数 */
export function highlightSvg(root: Element, terms: MermaidTerms, cls: string): number {
  const marked = new Set<Element>();
  const mark = (el: Element | null) => {
    if (el && !marked.has(el)) {
      el.classList.add(cls);
      marked.add(el);
    }
  };
  if (terms.labels.size) {
    const labels = [...terms.labels].filter(Boolean);
    for (const el of Array.from(root.querySelectorAll('text, foreignObject, tspan'))) {
      if (el.tagName.toLowerCase() === 'tspan' && el.parentElement?.closest('text') && marked.has(el.parentElement.closest('text')!)) continue;
      const t = norm(el.textContent ?? '');
      if (!t) continue;
      const hit = labels.some((l) => l === t || (l.length >= 4 && t.includes(l)) || (t.length >= 4 && l.includes(t) && t.length >= l.length / 2));
      if (hit) mark(el.closest(GROUP_SEL) ?? el);
    }
  }
  for (const id of terms.ids) {
    const e = cssEscape(id);
    root.querySelectorAll(`g[id*="-${e}-"], g[data-id="${e}"], g[id="${e}"]`).forEach((el) => mark(el.closest(GROUP_SEL) ?? el));
  }
  for (const pair of terms.edges) {
    const [a, b] = pair.split('\u0000').map(cssEscape);
    root.querySelectorAll(`path[id^="L_${a}_${b}_"], path[id^="L-${a}-${b}"], path[data-id^="L_${a}_${b}_"]`).forEach((el) => mark(el));
  }
  return marked.size;
}
