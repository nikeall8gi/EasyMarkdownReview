import { tk, tl } from '../i18n.svelte';
/**
 * Mermaid 構文の自動修正（プレビュー表示用。元ファイルは変更しない）。
 *
 * 同梱している Mermaid は 1 バージョンのみのため、古い版・新しい版向けに書かれた図や、
 * よくある書き間違い（全角記号、ラベル内の括弧、`end` ノード等）を表示前に補正する。
 * 解析に成功した元コードには一切手を加えない。修正した場合は内容を一覧で返し、画面に明示する。
 */

export interface FixStep {
  id: string;
  message: string;
}

/** 解析関数：成功なら null、失敗ならエラーメッセージ */
export type ParseFn = (code: string) => Promise<string | null>;

export interface FixResult {
  ok: boolean;
  code: string;
  steps: FixStep[];
  error?: string;
}

/** 既知のダイアグラム種別（小文字 → 正式表記） */
const KNOWN_TYPES: Record<string, string> = Object.fromEntries(
  [
    'graph', 'flowchart', 'flowchart-elk', 'flowchart-v2', 'sequenceDiagram', 'classDiagram', 'classDiagram-v2', 'stateDiagram',
    'stateDiagram-v2', 'erDiagram', 'gantt', 'pie', 'journey', 'gitGraph', 'mindmap', 'timeline', 'quadrantChart',
    'requirementDiagram', 'C4Context', 'C4Container', 'C4Component', 'C4Dynamic', 'C4Deployment', 'sankey', 'sankey-beta',
    'xychart', 'xychart-beta', 'block', 'block-beta', 'packet', 'packet-beta', 'architecture', 'architecture-beta', 'radar',
    'radar-beta', 'treemap', 'treemap-beta', 'kanban', 'info', 'zenuml', 'venn', 'venn-beta', 'ishikawa', 'ishikawa-beta',
    'usecase', 'swimlane', 'cynefin-beta', 'railroad-beta', 'treeView-beta', 'agentflow', 'agentflow-beta', 'requirement',
  ].map((k) => [k.toLowerCase(), k]),
);

/** -beta の付け外しで互換を取る種別（版によって表記が異なる） */
const BETA_CAPABLE = new Set([
  'xychart', 'sankey', 'block', 'packet', 'architecture', 'radar', 'treemap', 'venn', 'ishikawa', 'agentflow', 'treeview', 'cynefin', 'railroad', 'kanban', 'usecase', 'swimlane',
]);

const FLOW_DIRECTIONS = new Set(['TB', 'TD', 'BT', 'RL', 'LR']);

export function splitLines(code: string): string[] {
  return code.split('\n');
}

/** ヘッダー行（ダイアグラム種別を書く行）の位置。フロントマター・コメント・ディレクティブは飛ばす */
export function findHeader(lines: string[]): number {
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;
  if (lines[i]?.trim() === '---') {
    i++;
    while (i < lines.length && lines[i].trim() !== '---') i++;
    i++;
  }
  for (; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t === '' || t.startsWith('%%')) continue;
    return i;
  }
  return -1;
}

export function frontmatterEnd(lines: string[]): number {
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;
  if (lines[i]?.trim() !== '---') return 0;
  i++;
  while (i < lines.length && lines[i].trim() !== '---') i++;
  return Math.min(i + 1, lines.length);
}

export function headerKeyword(code: string): string {
  const lines = splitLines(code);
  const h = findHeader(lines);
  if (h < 0) return '';
  return (lines[h].trim().split(/[\s:;{]/)[0] ?? '').toLowerCase();
}

function isFlowchart(kw: string) {
  return kw === 'graph' || kw.startsWith('flowchart');
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** 引用符・ラベル（[] () {} || の中）以外の部分にだけ変換を適用する */
export function mapOutsideLabels(line: string, fn: (s: string) => string): string {
  let out = '';
  let buf = '';
  let depth = 0;
  let quote = false;
  let pipe = false;
  const flush = () => {
    out += fn(buf);
    buf = '';
  };
  for (const ch of line) {
    if (quote) {
      out += ch;
      if (ch === '"') quote = false;
      continue;
    }
    if (pipe) {
      out += ch;
      if (ch === '|') pipe = false;
      continue;
    }
    if (depth > 0) {
      out += ch;
      if (ch === '"') quote = true;
      else if ('[({'.includes(ch)) depth++;
      else if ('])}'.includes(ch)) depth--;
      continue;
    }
    if (ch === '"') {
      flush();
      out += ch;
      quote = true;
    } else if ('[({'.includes(ch)) {
      flush();
      out += ch;
      depth = 1;
    } else if (ch === '|') {
      flush();
      out += ch;
      pipe = true;
    } else buf += ch;
  }
  flush();
  return out;
}

function mapBodyLines(code: string, fn: (line: string) => string): string {
  const lines = splitLines(code);
  const h = findHeader(lines);
  return lines.map((l, i) => (i <= h || l.trim().startsWith('%%') ? l : fn(l))).join('\n');
}

// ---------------------------------------------------------------------------
// 個別ルール
// ---------------------------------------------------------------------------

interface Rule {
  id: string;
  message: string;
  /** normalize: 変更を採用して次へ / trial: 解析が成功したときだけ採用 */
  kind: 'normalize' | 'trial';
  when?: (kw: string, error: string) => boolean;
  apply: (code: string) => string;
}

const ID = String.raw`[\p{L}\p{N}_][\p{L}\p{N}_\-]*`;
const OPENERS: [string, string][] = [
  ['(((', ')))'], ['((', '))'], ['([', '])'], ['[[', ']]'], ['[(', ')]'], ['{{', '}}'], ['[', ']'], ['(', ')'], ['{', '}'],
];
const AFTER_SHAPE = /^\s*($|;|:::|&|@\{|[-=.<ox~]{2,}|--|==|-\.|\s)/;

function needsQuote(label: string): boolean {
  const t = label.trim();
  if (/^".*"$/s.test(t)) return false;
  return /[()[\]{}|"]/.test(t);
}

/** フローチャートのノードラベルに括弧などの記号があれば "..." で囲む */
export function quoteNodeLabels(line: string): string {
  const idRe = new RegExp(ID, 'uy');
  let out = '';
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '"') {
      const j = line.indexOf('"', i + 1);
      const end = j < 0 ? line.length : j + 1;
      out += line.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '|') {
      const j = line.indexOf('|', i + 1);
      const end = j < 0 ? line.length : j + 1;
      out += line.slice(i, end);
      i = end;
      continue;
    }
    idRe.lastIndex = i;
    const prev = i > 0 ? line[i - 1] : ' ';
    const m = /[\p{L}\p{N}_]/u.test(prev) ? null : idRe.exec(line);
    if (m) {
      const id = m[0];
      const p = i + id.length;
      const opener = OPENERS.find(([o]) => line.startsWith(o, p));
      if (opener) {
        const [o, c] = opener;
        let search = p + o.length;
        let found = -1;
        while (true) {
          const k = line.indexOf(c, search);
          if (k < 0) break;
          if (AFTER_SHAPE.test(line.slice(k + c.length))) {
            found = k;
            break;
          }
          search = k + 1;
        }
        if (found >= 0) {
          let label = line.slice(p + o.length, found);
          if (needsQuote(label)) label = `"${label.replace(/"/g, '#quot;')}"`;
          out += id + o + label + c;
          i = found + c.length;
          continue;
        }
      }
      out += id;
      i = p;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const RULES: Rule[] = [
  {
    id: 'invisible',
    message: tk('不可視文字・全角スペースのインデント・改行コードを正規化しました'),
    kind: 'normalize',
    apply: (c) =>
      c
        .replace(/\r\n?/g, '\n')
        .replace(/[﻿​-‍⁠]/g, '')
        .replace(/ /g, ' ')
        .replace(/^[　\t ]*　[　\t ]*/gm, (m) => m.replace(/　/g, '  ')),
  },
  {
    id: 'fences',
    message: tk('コードブロック記号（```）や <div class="mermaid"> の混入を取り除きました'),
    kind: 'normalize',
    apply: (c) =>
      c
        .split('\n')
        .filter((l) => !/^\s*(`{3,}|~{3,})\s*(mermaid)?\s*$/i.test(l) && !/^\s*<\/?div(\s+class=["']?mermaid["']?)?\s*>\s*$/i.test(l))
        .join('\n'),
  },
  {
    id: 'quotes',
    message: tk('全角の引用符（“ ” ‘ ’）を半角に直しました'),
    kind: 'normalize',
    apply: (c) => c.replace(/[“”„‟〝〞＂]/g, '"').replace(/[‘’]/g, "'"),
  },
  {
    id: 'header',
    message: tk('ダイアグラム種別の表記（大文字小文字・綴り・向き指定）を補正しました'),
    kind: 'normalize',
    apply: (c) => {
      const lines = splitLines(c);
      const h = findHeader(lines);
      if (h < 0) return c;
      const m = /^(\s*)([^\s:;{]+)(:?)(.*)$/.exec(lines[h]);
      if (!m) return c;
      const [, indent, kwRaw, colon, rest] = m;
      const lower = kwRaw.toLowerCase();
      let kw = KNOWN_TYPES[lower];
      if (!kw) {
        let best = '';
        let bestD = 3;
        for (const k of Object.keys(KNOWN_TYPES)) {
          const d = levenshtein(lower, k);
          if (d < bestD && k.length > 3) {
            bestD = d;
            best = k;
          }
        }
        kw = best ? KNOWN_TYPES[best] : kwRaw;
      }
      let tail = rest;
      if (isFlowchart(kw.toLowerCase())) {
        tail = rest.replace(/^(\s+)([a-zA-Z]{2})\b/, (all, sp: string, dir: string) =>
          FLOW_DIRECTIONS.has(dir.toUpperCase()) ? sp + dir.toUpperCase() : all,
        );
      }
      // gitGraph: のような旧表記のコロンは除去
      const keepColon = colon && !['gitgraph', 'pie', 'gantt', 'journey'].includes(kw.toLowerCase()) ? colon : '';
      lines[h] = `${indent}${kw}${keepColon}${tail}`;
      return lines.join('\n');
    },
  },
  {
    id: 'beta',
    message: tk('ダイアグラム種別の -beta 表記をアプリ内の Mermaid に合わせました（バージョンによる表記の違いを吸収）'),
    kind: 'trial',
    apply: (c) => {
      const lines = splitLines(c);
      const h = findHeader(lines);
      if (h < 0) return c;
      const m = /^(\s*)([^\s:;{]+)(.*)$/.exec(lines[h]);
      if (!m) return c;
      const [, indent, kw, rest] = m;
      const lower = kw.toLowerCase();
      let next = kw;
      if (lower.endsWith('-beta')) next = kw.slice(0, -5);
      else if (BETA_CAPABLE.has(lower)) next = `${kw}-beta`;
      if (next === kw) return c;
      lines[h] = `${indent}${next}${rest}`;
      return lines.join('\n');
    },
  },
  {
    id: 'elk',
    message: tk('flowchart-elk / flowchart-v2 を flowchart として表示しました'),
    kind: 'trial',
    when: (kw) => kw === 'flowchart-elk' || kw === 'flowchart-v2',
    apply: (c) => c.replace(/^(\s*)flowchart-(elk|v2)\b/im, '$1flowchart'),
  },
  {
    id: 'fullwidth',
    message: tk('全角の記号（矢印・括弧・縦線・コロン）を半角に直しました'),
    kind: 'normalize',
    apply: (c) => {
      const kw = headerKeyword(c);
      return mapBodyLines(c, (line) => {
        let l = line
          .replace(new RegExp(`(${ID})\\s*［([^［］]*)］`, 'gu'), '$1[$2]')
          .replace(new RegExp(`(${ID})\\s*（([^（）]*)）`, 'gu'), '$1($2)')
          .replace(new RegExp(`(${ID})\\s*｛([^｛｝]*)｝`, 'gu'), '$1{$2}')
          .replace(/｜([^｜]*)｜/g, '|$1|')
          .replace(/；\s*$/, ';');
        if (isFlowchart(kw)) {
          l = mapOutsideLabels(l, (s) => s.replace(/[－ー―‐]{2,}[＞>]/g, '-->').replace(/[＝]{2,}[＞>]/g, '==>').replace(/→/g, '-->'));
        } else if (kw === 'sequencediagram') {
          l = l.replace(/→/g, '->>').replace(/^(\s*[^:：]+?(?:->>|-->>|->|-->|-x|--x|-\)|--\))\s*[^:：]+?)：/, '$1:');
        }
        return l;
      });
    },
  },
  {
    id: 'end-node',
    message: tk('ノード名 end（予約語）を End に置き換えました'),
    kind: 'normalize',
    when: (kw) => isFlowchart(kw),
    apply: (c) =>
      mapBodyLines(c, (line) => {
        if (/^\s*end\s*;?\s*$/.test(line)) return line; // subgraph の終端はそのまま
        return mapOutsideLabels(line, (s) => s.replace(/(^|[\s;&>-])end(?=\s*($|[\[({>;&]|-->|---|-\.|==|:::|\s))/g, '$1End'));
      }),
  },
  {
    id: 'arrows',
    message: tk('矢印の書き間違い（-> / => / -->> など）を --> 形式に直しました'),
    kind: 'normalize',
    when: (kw) => isFlowchart(kw),
    apply: (c) =>
      mapBodyLines(c, (line) =>
        mapOutsideLabels(line, (s) =>
          s
            .replace(/(^|[^-=.<])->(?=[\s\p{L}\p{N}_|])/gu, '$1-->')
            .replace(/(^|[^=])=>(?=[\s\p{L}\p{N}_|])/gu, '$1==>')
            .replace(/-->>/g, '-->'),
        ),
      ),
  },
  {
    id: 'quote-labels',
    message: tk('ラベル内の括弧・記号を "..." で囲みました'),
    kind: 'normalize',
    when: (kw) => isFlowchart(kw),
    apply: (c) => mapBodyLines(c, (line) => quoteNodeLabels(line)),
  },
  {
    id: 'quote-edge-labels',
    message: tk('矢印ラベル（|...|）内の記号を "..." で囲みました'),
    kind: 'normalize',
    when: (kw) => isFlowchart(kw),
    apply: (c) => mapBodyLines(c, (line) => line.replace(/\|([^|"]*[()[\]{}][^|"]*)\|/g, (_m, t: string) => `|"${t.replace(/"/g, '#quot;')}"|`)),
  },
  {
    // requirementDiagram の名前・値は英数字しか書けないため、日本語は "..." で囲む（v10 / v11 / 現行で共通）
    id: 'requirement-names',
    message: tk('requirementDiagram の名前・値（日本語など）を "..." で囲みました'),
    kind: 'normalize',
    when: (kw) => kw === 'requirementdiagram',
    apply: (c) => {
      const q = (s: string) => (/^".*"$/.test(s) || !/[^\x00-\x7f]|\s/.test(s) ? s : `"${s.replace(/"/g, '')}"`);
      return mapBodyLines(c, (l) => {
        // requirement 名 { / element 名 {
        let m = l.match(/^(\s*(?:requirement|functionalRequirement|interfaceRequirement|performanceRequirement|physicalRequirement|designConstraint|element)\s+)(.+?)(\s*\{\s*)$/);
        if (m) return m[1] + q(m[2].trim()) + m[3];
        // text: / type: / docref: の値
        m = l.match(/^(\s*(?:text|type|docref|docRef)\s*:\s*)(.+?)\s*$/);
        if (m) return m[1] + q(m[2]);
        // 関係： A - satisfies -> B / A <- copies - B
        m = l.match(/^(\s*)(.+?)(\s+-\s+\w+\s+->\s+|\s+<-\s+\w+\s+-\s+)(.+?)\s*$/);
        if (m) return m[1] + q(m[2].trim()) + m[3] + q(m[4].trim());
        return l;
      });
    },
  },
  {
    // radar の軸・系列の ID は英数字のみ。日本語は ID＋ラベル（a1["使いやすさ"]）の形にする
    id: 'radar-names',
    message: tk('radar の軸・系列名（日本語など）を ID とラベルの形に直しました'),
    kind: 'normalize',
    when: (kw) => kw === 'radar-beta' || kw === 'radar',
    apply: (c) => {
      let n = 0;
      const label = (name: string, prefix: string) => {
        const t = name.trim();
        if (!t || !/[^\x00-\x7f]/.test(t) || /\[".*"\]$/.test(t)) return t;
        return `${prefix}${++n}["${t.replace(/^"|"$/g, '')}"]`;
      };
      return mapBodyLines(c, (l) => {
        const ax = l.match(/^(\s*axis\s+)(.+)$/);
        if (ax) return ax[1] + ax[2].split(',').map((x) => label(x, 'ax')).join(', ');
        const cv = l.match(/^(\s*curve\s+)([^{]+?)(\s*\{.*)$/);
        if (cv) return cv[1] + label(cv[2], 'cv') + cv[3];
        return l;
      });
    },
  },
  {
    id: 'gitgraph-names',
    message: tk('gitGraph のブランチ名（日本語など）を "..." で囲みました'),
    kind: 'normalize',
    when: (kw) => kw === 'gitgraph',
    apply: (c) => mapBodyLines(c, (l) => l.replace(/^(\s*(?:branch|checkout|switch|merge)\s+)([^\s"]*[^\x00-\x7f][^\s"]*)/, '$1"$2"')),
  },
  {
    id: 'sequence',
    message: tk('シーケンス図のメッセージ（: が無い行・=> 矢印）を補正しました'),
    kind: 'normalize',
    when: (kw) => kw === 'sequencediagram',
    apply: (c) =>
      mapBodyLines(c, (line) => {
        let l = line.replace(/^(\s*[^\s:]+\s*)=>>?(\s*[^\s:]+)/, '$1->>$2');
        if (/^\s*[^\s:]+\s*(-{1,2}>>?|-{1,2}x|-{1,2}\)|<<-{1,2}>>)\s*[+-]?[^\s:]+\s*$/.test(l)) l = `${l.replace(/\s+$/, '')}: `;
        return l;
      }),
  },
  {
    id: 'directive',
    message: tk('解釈できない %%{init: ...}%% ディレクティブを無視しました'),
    kind: 'trial',
    apply: (c) => c.replace(/^\s*%%\{[\s\S]*?\}%%\s*$/gm, ''),
  },
];

export function errorLine(error: string): number | null {
  const m = /line\s+(\d+)/i.exec(error) ?? /行\s*(\d+)/.exec(error);
  return m ? Number(m[1]) : null;
}

function commentOut(code: string, lineNo: number): { code: string; text: string; lineNo: number } | null {
  const lines = splitLines(code);
  const base = frontmatterEnd(lines);
  const idx = base + lineNo - 1;
  const header = findHeader(lines);
  if (idx < 0 || idx >= lines.length || idx === header || lines[idx].trim() === '' || lines[idx].trim().startsWith('%%')) return null;
  const text = lines[idx].trim();
  lines[idx] = `%% [EasyMarkdownReview] ${text}`;
  return { code: lines.join('\n'), text, lineNo: idx + 1 };
}

const truncate = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * 解析に失敗した Mermaid コードを段階的に修正する。
 * 元コードが解析できる場合は何も変更しない。
 */
export async function autoFix(code: string, parse: ParseFn, maxCommentOut = 3): Promise<FixResult> {
  const firstErr = await parse(code);
  if (firstErr === null) return { ok: true, code, steps: [] };

  let cur = code;
  let err = firstErr;
  const steps: FixStep[] = [];
  for (const rule of RULES) {
    if (rule.when && !rule.when(headerKeyword(cur), err)) continue;
    const next = rule.apply(cur);
    if (next === cur) continue;
    const e = await parse(next);
    if (rule.kind === 'trial') {
      if (e === null) {
        steps.push({ id: rule.id, message: rule.message });
        return { ok: true, code: next, steps };
      }
      continue;
    }
    cur = next;
    steps.push({ id: rule.id, message: rule.message });
    if (e === null) return { ok: true, code: cur, steps };
    err = e;
  }

  // 最終手段：エラー行を一時的に無効化（最大 maxCommentOut 行）
  let tmp = cur;
  const tmpSteps = [...steps];
  for (let k = 0; k < maxCommentOut; k++) {
    const n = errorLine(err);
    if (n === null) break;
    const r = commentOut(tmp, n);
    if (!r) break;
    tmp = r.code;
    tmpSteps.push({ id: 'comment-out', message: tl('{lineNo}行目「{text}」を表示のため無効化しました（構文エラー）', { lineNo: r.lineNo, text: truncate(r.text) }) });
    const e = await parse(tmp);
    if (e === null) return { ok: true, code: tmp, steps: tmpSteps };
    err = e;
  }
  return { ok: false, code, steps: [], error: firstErr };
}
