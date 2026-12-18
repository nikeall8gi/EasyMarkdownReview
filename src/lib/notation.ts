import { tk, tl } from './i18n.svelte';
import { ft } from './fileText';
/**
 * 表記チェック：文書の中の表記ゆれ・全角英数字・半角カナ・句読点のゆれ・辞書と用語集の言い換え・
 * 文体（です・ます／だ・である）の混在・読みにくい文（長い文・読点の多い文・二重否定）を見つける。
 * - PC の中だけで動く（どこへも送らない）
 * - コードブロック・インラインコード・URL・リンク先・HTML コメント・front matter は調べない
 */

export interface NotationOptions {
  /** 組み込みの表記ゆれ（文書の中で両方の書き方があるときだけ） */
  variants: boolean;
  /** 全角英数字 → 半角 */
  fullwidthAlnum: boolean;
  /** 半角カナ → 全角 */
  halfwidthKana: boolean;
  /** 句読点のゆれ（、と，／。と．が混ざっているとき） */
  punctuation: boolean;
  /** 辞書：1 行に「誤,正」（タブ区切りも可。3 列目は説明。# で始まる行はメモ。→ や = は語の一部として使える） */
  dictionary: string;
  /** リンクと画像の切れ（ファイル・見出しが見つからない） */
  links: boolean;
  /** 文体の混在（です・ます と だ・である が混ざっているとき、少ない方を出す） */
  style: boolean;
  /** 読みにくい文（長い文・読点の多い文・二重否定） */
  readability: boolean;
  /** この字数より長い文を「長い文」とする */
  sentenceLength: number;
  /** 1 文の読点がこの数以上なら「読点が多い」とする */
  commaLimit: number;
  /** 用語集（CSV）のファイル。空なら使わない */
  glossaryPath: string;
}

export const DEFAULT_NOTATION: NotationOptions = {
  variants: true,
  fullwidthAlnum: true,
  halfwidthKana: true,
  punctuation: true,
  dictionary: '',
  links: true,
  style: true,
  readability: true,
  sentenceLength: 100,
  commaLimit: 4,
  glossaryPath: '',
};

/** 長い文・読点の数の決まり（設定で選べる幅） */
export const SENTENCE_LENGTH_RANGE = [40, 300] as const;
export const COMMA_LIMIT_RANGE = [2, 10] as const;

export type NotationKind = 'variant' | 'dictionary' | 'glossary' | 'fullwidth' | 'halfkana' | 'punct' | 'style' | 'long' | 'commas' | 'negative' | 'link';

/** 言い換えの 1 組（辞書・用語集） */
export interface TermPair {
  from: string;
  to: string;
  /** 用語集の説明（コメントに添える） */
  note?: string;
}

/** 見つかった 1 か所 */
export interface NotationHit {
  /** 1 から */
  line: number;
  /** 行の中の位置（0 から、UTF-16 の文字数） */
  from: number;
  to: number;
  text: string;
  suggestion: string;
  /** 長い文・読点の多い文：その文の字数・読点の数など（コメントに添える） */
  note?: string;
}

/** 同じ直し方のまとまり（「サーバ → サーバー」など） */
export interface NotationIssue {
  key: string;
  kind: NotationKind;
  text: string;
  suggestion: string;
  /** 表記ゆれのとき：推した書き方が文書の中で何か所あるか */
  majorityCount?: number;
  /** リンク切れのとき：見つからないもの（直し方の代わりに出す） */
  note?: string;
  hits: NotationHit[];
}

/**
 * 組み込みの表記ゆれ。先頭を推す書き方にする（同数のとき）。
 * 片方の書き方しか使っていない文書では何も出さない（揃っていれば、どちらでもよい）。
 */
export const VARIANT_GROUPS: string[][] = [
  ['サーバー', 'サーバ'],
  ['ユーザー', 'ユーザ'],
  ['コンピューター', 'コンピュータ'],
  ['フォルダー', 'フォルダ'],
  ['ブラウザー', 'ブラウザ'],
  ['プリンター', 'プリンタ'],
  ['メモリー', 'メモリ'],
  ['パラメーター', 'パラメータ'],
  ['ドライバー', 'ドライバ'],
  ['フィルター', 'フィルタ'],
  ['ヘッダー', 'ヘッダ'],
  ['フッター', 'フッタ'],
  ['マネージャー', 'マネージャ', 'マネジャー'],
  ['カテゴリー', 'カテゴリ'],
  ['エディター', 'エディタ'],
  ['モニター', 'モニタ'],
  ['センサー', 'センサ'],
  ['ルーター', 'ルータ'],
  ['アダプター', 'アダプタ'],
  ['コネクター', 'コネクタ'],
  ['スキャナー', 'スキャナ'],
  ['エンジニア', 'エンジニヤ'],
  ['インターフェース', 'インタフェース', 'インターフェイス'],
  ['ウィンドウ', 'ウインドウ', 'ウィンドー'],
  ['ベンダー', 'ベンダ'],
  ['ディレクトリ', 'ディレクトリー'],
  ['バッファー', 'バッファ'],
  ['コンテナー', 'コンテナ'],
  ['できる', '出来る'],
  ['できない', '出来ない'],
  ['できます', '出来ます'],
  ['ください', '下さい'],
  ['すべて', '全て'],
  ['さまざま', '様々'],
  ['あらかじめ', '予め'],
  ['すでに', '既に'],
  ['または', '又は'],
  ['および', '及び'],
  ['ただし', '但し'],
  ['いただく', '頂く'],
  ['いただき', '頂き'],
  ['いたします', '致します'],
  ['よろしく', '宜しく'],
  ['ぜひ', '是非'],
  ['行う', '行なう'],
  ['行います', '行ないます'],
  ['分かる', 'わかる', '解る'],
  ['分かり', 'わかり', '解り'],
  ['問い合わせ', '問合せ', '問い合せ', '問合わせ'],
  ['申し込み', '申込み', '申込'],
  ['取り消し', '取消し', '取消'],
  ['打ち合わせ', '打合せ', '打ち合せ'],
];

/**
 * 表記ゆれの語が、動詞として活用している所か（「取消して」の「取消し」、「取消す」の「取消」など）。
 * 名詞の書き方（取消し・取消）と混ぜて数えると、「取消て」のような直し方を勧めてしまう
 */
export function verbUse(w: string, after: string): boolean {
  return /[ぁ-ん]$/.test(w) ? /^(?:て|た|ま[すせし]|ながら|たい|つつ)/.test(after) : /^[さしすせそまみむめ]/.test(after);
}

const KATA = /[ァ-ヺー]/;
const isKatakanaWord = (w: string) => /^[ァ-ヺー]+$/.test(w);

/**
 * Mermaid の図の 1 行から、図に文字として出る所（ノードの名前・矢印の文字・メッセージ・題名など）だけを残し、
 * ほかの書き方（ノードの ID・矢印・キーワード）は空白にする（位置はそのまま）
 */
export function mermaidLabels(s: string): string {
  if (/^\s*%%/.test(s)) return s.replace(/[^\s]/g, ' ');
  const keep = new Uint8Array(s.length);
  const mark = (a: number, b: number) => b > a && keep.fill(1, a, b);
  // [名前]・(名前)・{名前}・|矢印の文字|・"文字"
  for (const re of [/\[([^\]]*)\]/g, /\(([^()]*)\)/g, /\{([^{}]*)\}/g, /\|([^|]*)\|/g, /"([^"]*)"/g]) for (const m of s.matchAll(re)) mark(m.index + 1, m.index + m[0].length - 1);
  // シーケンス図のメッセージとメモ（A->>B: 文字、Note right of A: 文字）
  const msg = /^(\s*(?:note\b[^:]*|[^:]*(?:--?>>?|--?[x)]|-->?)[^:]*)):(.*)$/i.exec(s);
  if (msg) mark(msg[1].length + 1, s.length);
  // 日本語などの文字のまとまり（題名・セクション・タスク名・participant の別名など）
  for (const m of s.matchAll(/[^\x00-\x7f]+(?:[ \t]+[^\x00-\x7f]+)*/g)) mark(m.index, m.index + m[0].length);
  let out = '';
  for (let i = 0; i < s.length; i++) out += keep[i] || /\s/.test(s[i]) ? s[i] : ' ';
  return out;
}

/**
 * front matter・コードブロック・HTML コメント・インラインコードを空白で塗った行（位置はそのまま）。
 * diagrams のときは、Mermaid の図（```mermaid）の名前やメッセージだけは残す（辞書・用語集などの語のチェック用）
 */
export function maskCode(text: string, diagrams = false): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let fence: string | null = null;
  let mermaid = false;
  let comment = false;
  let front = lines[0] === '---';
  const blank = (s: string) => s.replace(/[^\s]/g, ' ');
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    if (front) {
      out.push(blank(s));
      if (i > 0 && (s === '---' || s === '...')) front = false;
      continue;
    }
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(s);
    if (fence) {
      const end = f && f[1][0] === fence[0] && f[1].length >= fence.length && !s.slice(f[0].length).trim();
      out.push(mermaid && !end ? mermaidLabels(s) : blank(s));
      if (end) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      mermaid = diagrams && /^mermaid\b/i.test(s.slice(f[0].length).trim());
      out.push(blank(s));
      continue;
    }
    // HTML コメント（行をまたぐものも）
    let r = '';
    let k = 0;
    while (k < s.length) {
      if (comment) {
        const e = s.indexOf('-->', k);
        const end = e < 0 ? s.length : e + 3;
        r += blank(s.slice(k, end));
        k = end;
        if (e >= 0) comment = false;
      } else {
        const b = s.indexOf('<!--', k);
        if (b < 0) {
          r += s.slice(k);
          break;
        }
        r += s.slice(k, b);
        k = b;
        comment = true;
      }
    }
    out.push(r.replace(/(`+)[\s\S]*?\1/g, blank));
  }
  return out;
}

/**
 * 表記を調べない所を空白で伏せる（位置は変えない）。
 * front matter・コードブロック・HTML コメント・インラインコード（maskCode）に加え、URL・リンク先・画像の場所・HTML タグ。
 * diagrams のときは Mermaid の図の名前やメッセージを残す
 */
export function maskMarkdown(text: string, diagrams = false): string[] {
  const blank = (s: string) => s.replace(/[^\s]/g, ' ');
  return maskCode(text, diagrams).map((s) =>
    s
      .replace(/\]\([^)]*\)/g, (m) => ']' + blank(m.slice(1)))
      .replace(/<https?:[^>]*>/g, blank)
      .replace(/https?:\/\/[^\s)>\]]+/g, blank)
      .replace(/<\/?[A-Za-z][^>]*>/g, blank)
      .replace(/^\s{0,3}\[[^\]]+\]:\s*\S+.*$/, blank),
  );
}

/**
 * 辞書の行を読む。1 行に「誤,正」か、表から貼った「誤<タブ>正」。3 列目があれば説明。
 * , を含む語は "…" でくくる。→ や = は区切りにしないので、語の一部として使える。# の行と空行は飛ばす
 */
export function parseDictionary(src: string): TermPair[] {
  return dictionaryEntries(src).map(({ from, to, note }) => (note ? { from, to, note } : { from, to }));
}

/** 辞書の 1 組と、辞書の文字列の中の行の番号（0 から） */
export interface DictionaryEntry extends TermPair {
  line: number;
}

/** 辞書の組を、書いてある行の番号と一緒に読む（一覧で直したり消したりするため） */
export function dictionaryEntries(src: string): DictionaryEntry[] {
  const out: DictionaryEntry[] = [];
  src.split(/\r?\n/).forEach((raw, line) => {
    const s = raw.trim();
    if (!s || s.startsWith('#')) return;
    const [f, t, n] = parseCsv(s)[0] ?? [];
    const from = (f ?? '').trim();
    const to = (t ?? '').trim();
    const note = (n ?? '').trim();
    if (from && to && from !== to) out.push(note ? { line, from, to, note } : { line, from, to });
  });
  return out;
}

/** 辞書の 1 行を書く（, や " を含む語は "…" でくくる） */
export function dictionaryLine(p: TermPair): string {
  const q = (v: string) => (/[",\t]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v);
  return [p.from, p.to, ...(p.note?.trim() ? [p.note.trim()] : [])].map(q).join(',');
}

/**
 * 辞書の文字列に 1 組を入れる・直す・消す。line を渡せばその行を、無ければ同じ「誤」の行を直し、それも無ければ末尾に足す。
 * p が null ならその行を消す。メモの行・空行・ほかの行はそのまま残す
 */
export function putDictionaryEntry(src: string, p: TermPair | null, line?: number): string {
  const nl = src.includes('\r\n') ? '\r\n' : '\n';
  const lines = src ? src.split(/\r?\n/) : [];
  const at = line ?? (p ? dictionaryEntries(src).find((e) => e.from === p.from.trim())?.line : undefined);
  if (at !== undefined && at >= 0 && at < lines.length) {
    if (p) lines[at] = dictionaryLine(p);
    else lines.splice(at, 1);
  } else if (p) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    lines.push(dictionaryLine(p));
  }
  return lines.join(nl);
}

/**
 * 1.15.2 までの辞書の書き方（「誤 → 正」「誤 => 正」「誤 -> 正」「誤 = 正」）を「誤,正」に直す。
 * , もタブも無い行だけを直す（今の書き方の行はそのまま）。直す所が無ければ同じ文字列を返す
 */
export function migrateDictionary(src: string): string {
  const q = (v: string) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return src
    .split(/(\r?\n)/)
    .map((line) => {
      const s = line.trim();
      if (!s || s.startsWith('#') || /[,\t]/.test(s)) return line;
      const m = /^(.+?)\s*(?:→|=>|->|＝|=)\s*(.+)$/.exec(s);
      return m ? `${q(m[1].trim())},${q(m[2].trim())}` : line;
    })
    .join('');
}

/** 調べる文（塗った行をつないだもの）と、行の先頭の位置。位置から行を二分探索で求める */
class Doc {
  readonly text: string;
  private readonly starts: number[] = [0];
  /** すでに別の指摘で使った文字（同じ所を二度出さない） */
  readonly covered: Uint8Array;
  constructor(lines: string[]) {
    this.text = lines.join('\n');
    for (let i = 0; i < this.text.length; i++) if (this.text.charCodeAt(i) === 10) this.starts.push(i + 1);
    this.covered = new Uint8Array(this.text.length);
  }
  hit(at: number, len: number, suggestion = ''): NotationHit {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.starts[m] <= at) lo = m;
      else hi = m - 1;
    }
    const from = at - this.starts[lo];
    return { line: lo + 1, from, to: from + len, text: this.text.slice(at, at + len), suggestion };
  }
  free(at: number, len: number): boolean {
    for (let k = at; k < at + len; k++) if (this.covered[k]) return false;
    return true;
  }
  take(at: number, len: number) {
    this.covered.fill(1, at, at + len);
  }
}

/** 語の位置（文全体での位置）をすべて探す。カタカナ語は、前後がカタカナや「ー」のときは別の語なので数えない */
function findWord(doc: Doc, word: string): number[] {
  const out: number[] = [];
  const t = doc.text;
  const kata = isKatakanaWord(word);
  for (let at = t.indexOf(word); at >= 0; at = t.indexOf(word, at + word.length)) {
    const b = at + word.length;
    if (kata && ((at > 0 && KATA.test(t[at - 1])) || (b < t.length && KATA.test(t[b])))) continue;
    out.push(at);
  }
  return out;
}

/**
 * 言い換えの組（辞書・用語集）を探す。組を頭の文字ごとに分けておき、文を 1 回なめるだけで探す
 * （用語集が何千組あっても重くならないように）。同じ頭の文字では長い組から当てる。
 * カタカナの語は、前後がカタカナや「ー」のときは別の語なので当てない。
 */
function findTerms(doc: Doc, pairs: TermPair[], kind: 'dictionary' | 'glossary', out: NotationIssue[]) {
  if (!pairs.length) return;
  const byHead = new Map<string, TermPair[]>();
  for (const p of pairs) {
    const l = byHead.get(p.from[0]);
    if (l) l.push(p);
    else byHead.set(p.from[0], [p]);
  }
  for (const l of byHead.values()) l.sort((a, b) => b.from.length - a.from.length);
  const groups = new Map<string, NotationIssue>();
  const t = doc.text;
  for (let i = 0; i < t.length; i++) {
    const l = byHead.get(t[i]);
    if (!l) continue;
    for (const p of l) {
      const n = p.from.length;
      if (!t.startsWith(p.from, i)) continue;
      if (isKatakanaWord(p.from) && ((i > 0 && KATA.test(t[i - 1])) || (i + n < t.length && KATA.test(t[i + n])))) continue;
      if (!doc.free(i, n)) continue;
      doc.take(i, n);
      const key = `${kind}:${p.from}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { key, kind, text: p.from, suggestion: p.to, note: p.note, hits: [] }));
      g.hits.push(doc.hit(i, n, p.to));
      i += n - 1;
      break;
    }
  }
  out.push(...groups.values());
}

/** CSV を読む（"…" の中の , と改行、"" を扱う。先頭の BOM は外す） */
export function parseCsv(src: string): string[][] {
  const s = src.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * 用語集のテンプレート（見出しと見本の行）。Excel でそのまま開けるよう BOM 付きの UTF-8・改行は CRLF。
 * 使わない書き方が 2 つある語は 2 行に分けた見本と、# で始まるメモの行を入れる
 */
export function glossaryTemplate(): string {
  // 見出しとメモは今の言語。見本の語は日本語の文書の表記チェック用なので日本語のまま
  const rows = [
    [ft('表の見出し：使わない書き方'), ft('表の見出し：正しい書き方'), ft('表の見出し：説明')],
    [ft('# この行はメモ（# で始まる行は読まない）'), '', ''],
    ['ユーザ', 'ユーザー', '長音を付ける'],
    ['問合せ', '問い合わせ', '送り仮名をそろえる'],
    ['問い合せ', '問い合わせ', '送り仮名をそろえる'],
    ['下さい', 'ください', '補助動詞はひらがな'],
  ];
  return '\ufeff' + rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
}

/** 用語集に入れられる組の数（これより多い分は読まない） */
export const GLOSSARY_MAX = 20000;

/**
 * 用語集（CSV・タブ区切り）を読む。1 行に「使わない書き方, 正しい書き方, 説明」。
 * 1 行目が見出し（「誤」「正」「説明」など）なら、その列を使う。区切りは辞書と同じく , とタブだけで、
 * 「、」「／」「|」「;」「→」なども語の一部として読む。使わない書き方が複数あるときは 1 行に 1 組ずつ書く
 * （Excel のセルの中の改行 Alt+Enter は、行を分けたのと同じに扱う）
 */
export function parseGlossary(src: string): { pairs: TermPair[]; skipped: number } {
  const rows = parseCsv(src).filter((r) => r.some((c) => c.trim()));
  let [fi, ti, ni] = [0, 1, 2];
  if (rows.length) {
    const head = rows[0].map((c) => c.trim());
    const f = head.findIndex((c) => /誤|NG|使わない|禁止|非推奨|正しくない|ゆれ|揺れ|置換前|変更前|旧|^(avoid|wrong|incorrect|don'?t use|from|before|old)\b/i.test(c));
    const t = head.findIndex((c, k) => k !== f && /^(正|OK|推奨|統一|使う|置換後|変更後|標準|新|use\b|correct|preferred|to\b|after|new)/i.test(c));
    if (f >= 0 && t >= 0) {
      [fi, ti] = [f, t];
      const n = head.findIndex((c, k) => k !== f && k !== t && /説明|備考|メモ|理由|注|^(note|notes|description|reason|comment)\b/i.test(c));
      ni = n;
      rows.shift();
    }
  }
  const pairs: TermPair[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const r of rows) {
    const to = (r[ti] ?? '').trim();
    const note = ni >= 0 ? (r[ni] ?? '').trim() : '';
    const froms = (r[fi] ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
    if (r[0]?.trim().startsWith('#')) continue;
    if (!to || !froms.length) {
      skipped++;
      continue;
    }
    for (const from of froms) {
      // 正しい書き方の一部になる語は、正しい所にも当たるので入れない（カタカナの語は前後で見分けられるので入れる）
      if (from === to || seen.has(from) || (to.includes(from) && !isKatakanaWord(from))) continue;
      if (pairs.length >= GLOSSARY_MAX) return { pairs, skipped: skipped + 1 };
      seen.add(from);
      pairs.push(note ? { from, to, note } : { from, to });
    }
  }
  return { pairs, skipped };
}

/** 文の範囲（文書全体での位置）。見出し・表・コードは入れない */
interface Sentence {
  at: number;
  end: number;
  /** 句点（。！？）で終わる */
  closed: boolean;
  /** 箇条書きの中の文 */
  list: boolean;
}

const BLOCK_START = /^\s{0,3}(?:[-*+]\s+|\d+[.)]\s+|>\s?)/;
const SKIP_LINE = /^\s{0,3}(?:#{1,6}(?:\s|$)|\||[-*_](?:\s*[-*_]){2,}\s*$)|^\s*(?:=+|-+)\s*$/;

/** 文に分ける。段落の中の改行はつなぎ、句点か段落・項目の切れ目で区切る */
function sentences(doc: Doc): Sentence[] {
  const t = doc.text;
  const out: Sentence[] = [];
  let start = -1;
  let last = -1;
  let list = false;
  const flush = () => {
    if (start >= 0 && last > start) out.push({ at: start, end: last, closed: false, list });
    start = -1;
  };
  let off = 0;
  for (const line of t.split('\n')) {
    const blank = !line.trim();
    const skip = SKIP_LINE.test(line);
    const block = BLOCK_START.exec(line);
    if (blank || skip || block) flush();
    if (block) list = !/^\s{0,3}>/.test(block[0]);
    else if (blank || skip) list = false;
    if (!blank && !skip) {
      for (let i = block ? block[0].length : 0; i < line.length; i++) {
        const c = line[i];
        if (start < 0) {
          if (/\s/.test(c)) continue;
          start = off + i;
        }
        if (!/\s/.test(c)) last = off + i + 1;
        if (/[。！？!?]/.test(c)) {
          let e = i + 1;
          while (e < line.length && /[」』）)"'”’】]/.test(line[e])) e++;
          out.push({ at: start, end: off + e, closed: true, list });
          start = -1;
          i = e - 1;
        }
      }
    }
    off += line.length + 1;
  }
  flush();
  return out;
}

const DESU = /(?:です|でした|ます|ました|ません|ませんでした|ましょう|でしょう|ください|ございます)(?:か|ね|よ)?$/;
const DEARU = /(?:である|であった|であろう|だった|だろう|ではない|ではなかった|でない|なかった|ない|だ|た|い|ず|[うくぐすつぬぶむる])$/;

/** 文の終わりの言い方（です・ます／だ・である／どちらでもない） */
function endingOf(doc: Doc, s: Sentence): { type: 'desu' | 'dearu'; at: number; len: number } | null {
  let e = s.end;
  const t = doc.text;
  while (e > s.at && /[。！？!?」』）)"'”’】\s]/.test(t[e - 1])) e--;
  const body = t.slice(s.at, e);
  const m = DESU.exec(body) ?? DEARU.exec(body);
  if (!m) return null;
  const type = DESU.test(body) ? 'desu' : 'dearu';
  // 短い終わり（「る」「た」など）は前の字も入れて、どこか分かるようにする
  let at = s.at + m.index;
  while (e - at < 4 && at > s.at && t[at - 1] !== '\n' && /[ぁ-ゖ一-龯々ァ-ヺー]/.test(t[at - 1])) at--;
  return { type, at, len: e - at };
}

const STYLE_NAME = { desu: 'です・ます', dearu: 'だ・である' } as const;

/** 文体の混在：本文と箇条書きを別に数え、両方の言い方があれば少ない方を出す（同数なら です・ます に揃える） */
function checkStyle(doc: Doc, list: Sentence[], out: NotationIssue[]) {
  for (const inList of [false, true]) {
    const found = { desu: [] as NotationHit[], dearu: [] as NotationHit[] };
    for (const s of list) {
      if (!s.closed || s.list !== inList) continue;
      const e = endingOf(doc, s);
      if (e) found[e.type].push(doc.hit(e.at, e.len));
    }
    if (!found.desu.length || !found.dearu.length) continue;
    const major = found.desu.length >= found.dearu.length ? 'desu' : 'dearu';
    const minor = major === 'desu' ? 'dearu' : 'desu';
    const where = inList ? tl('箇条書き') : tl('本文');
    out.push({
      key: `style:${inList ? 'list' : 'body'}`,
      kind: 'style',
      text: STYLE_NAME[minor],
      suggestion: STYLE_NAME[major],
      majorityCount: found[major].length,
      note: where,
      hits: found[minor].map((h) => ({ ...h, suggestion: STYLE_NAME[major] })),
    });
  }
}

/** 二重否定（ないわけではない・なくはない・ないとは限らない など。です・ます の形も） */
const DOUBLE_NEGATIVE =
  /(?:ない|無い)(?:こと|わけ|訳)(?:は|も|では|でも|じゃ)(?:ない|無い|ありません|ございません)|なく(?:は|も)(?:ない|ありません)|ないで(?:は|も)(?:ない|ありません)|ない(?:とは|と)(?:限らない|かぎらない|限りません|かぎりません|言えない|いえない|言えません|いえません)|ずに(?:は)?いられ(?:ない|ません)|ざるを得(?:ない|ません)/g;

/** 読みにくい文：長い文・読点の多い文・二重否定 */
function checkReadability(doc: Doc, list: Sentence[], opt: NotationOptions, out: NotationIssue[]) {
  const t = doc.text;
  const long: NotationHit[] = [];
  const commas: NotationHit[] = [];
  for (const s of list) {
    const body = t.slice(s.at, s.end);
    // 見せる所は文の最初の行の中だけ（行をまたぐ印は付けられない）
    const nl = body.indexOf('\n');
    const len1 = nl < 0 ? body.length : nl;
    const chars = body.replace(/\s/g, '').length;
    if (chars > opt.sentenceLength) long.push({ ...doc.hit(s.at, len1), note: tl('{chars} 字', { chars }) });
    const n = (body.match(/[、，]/g) ?? []).length;
    if (n >= opt.commaLimit) commas.push({ ...doc.hit(s.at, len1), note: tl('読点 {n} 個', { n }) });
  }
  const neg = new Map<string, NotationIssue>();
  DOUBLE_NEGATIVE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DOUBLE_NEGATIVE.exec(t))) {
    let g = neg.get(m[0]);
    if (!g) neg.set(m[0], (g = { key: `negative:${m[0]}`, kind: 'negative', text: m[0], suggestion: '', hits: [] }));
    g.hits.push(doc.hit(m.index, m[0].length));
  }
  out.push(...neg.values());
  if (long.length) out.push({ key: 'long', kind: 'long', text: tl('{sentenceLength} 字より長い文', { sentenceLength: opt.sentenceLength }), suggestion: '', hits: long });
  if (commas.length) out.push({ key: 'commas', kind: 'commas', text: tl('読点が {commaLimit} 個以上の文', { commaLimit: opt.commaLimit }), suggestion: '', hits: commas });
}

const toHalf = (s: string) => s.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

const HALF_KANA: Record<string, string> = Object.fromEntries(
  [...'ｦｧｨｩｪｫｬｭｮｯｰｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ'].map((c, i) => [c, 'ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン'[i]]),
);
const DAKU: Record<string, string> = { ｶ: 'ガ', ｷ: 'ギ', ｸ: 'グ', ｹ: 'ゲ', ｺ: 'ゴ', ｻ: 'ザ', ｼ: 'ジ', ｽ: 'ズ', ｾ: 'ゼ', ｿ: 'ゾ', ﾀ: 'ダ', ﾁ: 'ヂ', ﾂ: 'ヅ', ﾃ: 'デ', ﾄ: 'ド', ﾊ: 'バ', ﾋ: 'ビ', ﾌ: 'ブ', ﾍ: 'ベ', ﾎ: 'ボ', ｳ: 'ヴ' };
const HANDAKU: Record<string, string> = { ﾊ: 'パ', ﾋ: 'ピ', ﾌ: 'プ', ﾍ: 'ペ', ﾎ: 'ポ' };
export function toFullKana(s: string): string {
  let r = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const n = s[i + 1];
    if (n === 'ﾞ' && DAKU[c]) {
      r += DAKU[c];
      i++;
    } else if (n === 'ﾟ' && HANDAKU[c]) {
      r += HANDAKU[c];
      i++;
    } else r += HALF_KANA[c] ?? (c === 'ﾞ' ? '゛' : c === 'ﾟ' ? '゜' : c === '｡' ? '。' : c === '､' ? '、' : c === '｢' ? '「' : c === '｣' ? '」' : c === '･' ? tl('・') : c);
  }
  return r;
}

/** 正規表現で当たった所を、同じ直し方ごとにまとめる */
function byPattern(doc: Doc, re: RegExp, fix: (s: string) => string, kind: NotationKind, out: NotationIssue[]) {
  const groups = new Map<string, NotationIssue>();
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(doc.text))) {
    if (!doc.free(m.index, m[0].length)) continue;
    doc.take(m.index, m[0].length);
    const key = `${kind}:${m[0]}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, kind, text: m[0], suggestion: fix(m[0]), hits: [] }));
    g.hits.push(doc.hit(m.index, m[0].length, g.suggestion));
  }
  out.push(...groups.values());
}

/**
 * 文書を調べる。並びは：辞書 → 用語集 → 表記ゆれ → 句読点 → 全角英数字 → 半角カナ → 文体 → 二重否定 → 長い文 → 読点
 * （各まとまりの中は最初に出る行の順）。glossary は読み込んだ用語集（parseGlossary）
 */
export function checkNotation(text: string, opt: NotationOptions, glossary: TermPair[] = []): NotationIssue[] {
  // 語のチェックは Mermaid の図の名前も調べる。文のチェック（文体・読みにくい文）は図を除く
  const doc = new Doc(maskMarkdown(text, true));
  const out: NotationIssue[] = [];

  // 辞書が先、用語集が後（同じ所を二度出さない）
  findTerms(doc, parseDictionary(opt.dictionary), 'dictionary', out);
  findTerms(doc, glossary, 'glossary', out);

  if (opt.variants) {
    for (const group of VARIANT_GROUPS) {
      // 長い書き方から探して、短い書き方が長い書き方の一部として数えられないようにする
      const mine: [number, number][] = [];
      const inMine = (p: number, n: number) => mine.some(([a, l]) => p < a + l && a < p + n);
      // 名詞として使っている所（''）と、動詞として活用している所（'v:' ＋ 送り仮名の最後の字）を分けて数える。
      // 動詞は送り仮名が同じ書き方どうしだけで比べる（取り消して ⇔ 取消して。取消して → 取消て、にはしない）
      const classes = new Map<string, Map<string, number[]>>();
      for (const w of [...group].sort((a, b) => b.length - a.length)) {
        if (!doc.text.includes(w)) continue;
        const at = findWord(doc, w).filter((p) => doc.free(p, w.length) && !inMine(p, w.length));
        for (const p of at) {
          mine.push([p, w.length]);
          const c = verbUse(w, doc.text.slice(p + w.length, p + w.length + 3)) ? `v:${w.slice(-1)}` : '';
          let found = classes.get(c);
          if (!found) classes.set(c, (found = new Map()));
          found.set(w, [...(found.get(w) ?? []), p]);
        }
      }
      for (const [c, found] of classes) {
        if (found.size < 2) continue;
        // 多い方に揃える（同数なら表の先頭の書き方）
        const best = [...found.entries()].sort((a, b) => b[1].length - a[1].length || group.indexOf(a[0]) - group.indexOf(b[0]))[0][0];
        for (const [w, at] of found) {
          if (w === best) continue;
          for (const p of at) doc.take(p, w.length);
          out.push({ key: `variant:${w}${c ? `:${c}` : ''}`, kind: 'variant', text: w, suggestion: best, majorityCount: found.get(best)!.length, hits: at.map((p) => doc.hit(p, w.length, best)) });
        }
      }
    }
  }

  if (opt.punctuation) {
    for (const [a, b] of [
      ['、', '，'],
      ['。', '．'],
    ]) {
      const ha = findWord(doc, a);
      const hb = findWord(doc, b);
      if (!ha.length || !hb.length) continue;
      const [minor, major, from, to] = ha.length >= hb.length ? [hb, ha, b, a] : [ha, hb, a, b];
      const at = minor.filter((p) => doc.free(p, 1));
      if (!at.length) continue;
      for (const p of at) doc.take(p, 1);
      out.push({ key: `punct:${from}`, kind: 'punct', text: from, suggestion: to, majorityCount: major.length, hits: at.map((p) => doc.hit(p, 1, to)) });
    }
  }

  if (opt.fullwidthAlnum) byPattern(doc, /[Ａ-Ｚａ-ｚ０-９]+/g, toHalf, 'fullwidth', out);
  if (opt.halfwidthKana) byPattern(doc, /[ｦ-ﾟ｡-･]+/g, toFullKana, 'halfkana', out);

  if (opt.style || opt.readability) {
    const sdoc = new Doc(maskMarkdown(text));
    sdoc.covered.set(doc.covered);
    const list = sentences(sdoc);
    if (opt.style) checkStyle(sdoc, list, out);
    if (opt.readability) checkReadability(sdoc, list, opt, out);
  }

  const order: NotationKind[] = ['dictionary', 'glossary', 'variant', 'punct', 'fullwidth', 'halfkana', 'style', 'negative', 'long', 'commas'];
  return out.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || x.hits[0].line - y.hits[0].line || x.hits[0].from - y.hits[0].from);
}

export const KIND_LABEL: Record<NotationKind, string> = {
  dictionary: tk('辞書'),
  glossary: tk('用語集'),
  variant: tk('表記ゆれ'),
  punct: tk('句読点'),
  fullwidth: tk('全角英数字'),
  halfkana: tk('半角カナ'),
  link: tk('リンク切れ'),
  style: tk('文体'),
  negative: tk('二重否定'),
  long: tk('長い文'),
  commas: tk('読点'),
};

/** 文の書き方の指摘（直す語が決まっていないもの） */
export const isSentenceKind = (k: NotationKind) => k === 'long' || k === 'commas' || k === 'negative';

/** コメントの本文。長い文・読点は、その文の字数・読点の数（h.note）を入れる */
export function notationCommentBody(i: Pick<NotationIssue, 'kind' | 'text' | 'suggestion' | 'majorityCount' | 'note'>, h?: Pick<NotationHit, 'note'>): string {
  if (i.kind === 'link') return tl('リンク先「{text}」：{p}', { text: i.text, p: i.note ? tl(i.note) : tl('見つかりません') });
  if (i.kind === 'long') return tl('長い文です{p}：2 つ以上に分けると読みやすくなります', { p: h?.note ? `（${h.note}）` : '' });
  if (i.kind === 'commas') return tl('読点の多い文です{p}：文を分けるか、読点を減らしてください', { p: h?.note ? `（${h.note}）` : '' });
  if (i.kind === 'negative') return tl('二重否定「{text}」：言い切る形にすると伝わりやすくなります', { text: i.text });
  if (i.kind === 'style') return tl('文体を「{suggestion}」に揃えてください（この文書の{p}は「{suggestion}」が {majorityCount} 文）', { suggestion: i.suggestion, p: i.note ?? tl('本文'), majorityCount: i.majorityCount });
  const base = `「${i.text}」→「${i.suggestion}」`;
  if (i.kind === 'variant' || i.kind === 'punct') return tl('{base}：表記を揃えてください（この文書では「{suggestion}」が {majorityCount} か所）', { base, suggestion: i.suggestion, majorityCount: i.majorityCount });
  if (i.kind === 'dictionary') return tl('{base}：辞書の表記に揃えてください{p}', { base, p: i.note ? `（${i.note}）` : '' });
  if (i.kind === 'glossary') return tl('{base}：用語集の表記に揃えてください{p}', { base, p: i.note ? `（${i.note}）` : '' });
  if (i.kind === 'fullwidth') return tl('{base}：英数字は半角にしてください', { base });
  return tl('{base}：カタカナは全角にしてください', { base });
}

/** 当たった所を目立たせて見せる、行の抜き出し（前後を少し） */
export function snippet(line: string, from: number, to: number, around = 14): { pre: string; hit: string; post: string } {
  const a = Math.max(0, from - around);
  const b = Math.min(line.length, to + around);
  return { pre: (a > 0 ? '…' : '') + line.slice(a, from).trimStart(), hit: line.slice(from, to), post: line.slice(to, b).trimEnd() + (b < line.length ? '…' : '') };
}
