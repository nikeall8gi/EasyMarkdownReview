/**
 * 表記チェック：文書の中の表記ゆれ・全角英数字・半角カナ・句読点のゆれ・辞書の言い換えを見つける。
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
  /** 辞書：1 行に「誤 → 正」（→ の代わりに => や = も可。# で始まる行は説明） */
  dictionary: string;
  /** リンクと画像の切れ（ファイル・見出しが見つからない） */
  links: boolean;
}

export const DEFAULT_NOTATION: NotationOptions = { variants: true, fullwidthAlnum: true, halfwidthKana: true, punctuation: true, dictionary: '', links: true };

export type NotationKind = 'variant' | 'dictionary' | 'fullwidth' | 'halfkana' | 'punct' | 'link';

/** 見つかった 1 か所 */
export interface NotationHit {
  /** 1 から */
  line: number;
  /** 行の中の位置（0 から、UTF-16 の文字数） */
  from: number;
  to: number;
  text: string;
  suggestion: string;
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

const KATA = /[ァ-ヺー]/;
const isKatakanaWord = (w: string) => /^[ァ-ヺー]+$/.test(w);

/** front matter・コードブロック・HTML コメント・インラインコードを空白で塗った行（位置はそのまま） */
export function maskCode(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let fence: string | null = null;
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
      out.push(blank(s));
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !s.slice(f[0].length).trim()) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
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
 * front matter・コードブロック・HTML コメント・インラインコード（maskCode）に加え、URL・リンク先・画像の場所・HTML タグ
 */
export function maskMarkdown(text: string): string[] {
  const blank = (s: string) => s.replace(/[^\s]/g, ' ');
  return maskCode(text).map((s) =>
    s
      .replace(/\]\([^)]*\)/g, (m) => ']' + blank(m.slice(1)))
      .replace(/<https?:[^>]*>/g, blank)
      .replace(/https?:\/\/[^\s)>\]]+/g, blank)
      .replace(/<\/?[A-Za-z][^>]*>/g, blank)
      .replace(/^\s{0,3}\[[^\]]+\]:\s*\S+.*$/, blank),
  );
}

/** 辞書の行を読む（「誤 → 正」「誤 => 正」「誤 = 正」。# の行と空行は飛ばす） */
export function parseDictionary(src: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const raw of src.split(/\r?\n/)) {
    const s = raw.trim();
    if (!s || s.startsWith('#')) continue;
    const m = /^(.+?)\s*(?:→|=>|->|＝|=)\s*(.+)$/.exec(s);
    if (!m) continue;
    const from = m[1].trim();
    const to = m[2].trim();
    if (from && from !== to) out.push({ from, to });
  }
  return out;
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
    } else r += HALF_KANA[c] ?? (c === 'ﾞ' ? '゛' : c === 'ﾟ' ? '゜' : c === '｡' ? '。' : c === '､' ? '、' : c === '｢' ? '「' : c === '｣' ? '」' : c === '･' ? '・' : c);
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

/** 文書を調べる。並びは：辞書 → 表記ゆれ → 句読点 → 全角英数字 → 半角カナ（各まとまりの中は最初に出る行の順） */
export function checkNotation(text: string, opt: NotationOptions): NotationIssue[] {
  const doc = new Doc(maskMarkdown(text));
  const out: NotationIssue[] = [];

  // 辞書（長い語から。同じ所を二度出さない）
  const dict = parseDictionary(opt.dictionary).sort((a, b) => b.from.length - a.from.length);
  for (const d of dict) {
    const at = findWord(doc, d.from).filter((p) => doc.free(p, d.from.length));
    if (!at.length) continue;
    for (const p of at) doc.take(p, d.from.length);
    out.push({ key: `dictionary:${d.from}`, kind: 'dictionary', text: d.from, suggestion: d.to, hits: at.map((p) => doc.hit(p, d.from.length, d.to)) });
  }

  if (opt.variants) {
    for (const group of VARIANT_GROUPS) {
      // 長い書き方から探して、短い書き方が長い書き方の一部として数えられないようにする
      const mine: [number, number][] = [];
      const inMine = (p: number, n: number) => mine.some(([a, l]) => p < a + l && a < p + n);
      const found = new Map<string, number[]>();
      for (const w of [...group].sort((a, b) => b.length - a.length)) {
        if (!doc.text.includes(w)) continue;
        const at = findWord(doc, w).filter((p) => doc.free(p, w.length) && !inMine(p, w.length));
        for (const p of at) mine.push([p, w.length]);
        if (at.length) found.set(w, at);
      }
      if (found.size < 2) continue;
      // 多い方に揃える（同数なら表の先頭の書き方）
      const best = [...found.entries()].sort((a, b) => b[1].length - a[1].length || group.indexOf(a[0]) - group.indexOf(b[0]))[0][0];
      for (const [w, at] of found) {
        if (w === best) continue;
        for (const p of at) doc.take(p, w.length);
        out.push({ key: `variant:${w}`, kind: 'variant', text: w, suggestion: best, majorityCount: found.get(best)!.length, hits: at.map((p) => doc.hit(p, w.length, best)) });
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

  const order: NotationKind[] = ['dictionary', 'variant', 'punct', 'fullwidth', 'halfkana'];
  return out.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || x.hits[0].line - y.hits[0].line || x.hits[0].from - y.hits[0].from);
}

export const KIND_LABEL: Record<NotationKind, string> = {
  dictionary: '辞書',
  variant: '表記ゆれ',
  punct: '句読点',
  fullwidth: '全角英数字',
  halfkana: '半角カナ',
  link: 'リンク切れ',
};

/** コメントの本文 */
export function notationCommentBody(i: Pick<NotationIssue, 'kind' | 'text' | 'suggestion' | 'majorityCount' | 'note'>): string {
  if (i.kind === 'link') return `リンク先「${i.text}」：${i.note ?? '見つかりません'}`;
  const base = `「${i.text}」→「${i.suggestion}」`;
  if (i.kind === 'variant' || i.kind === 'punct') return `${base}：表記を揃えてください（この文書では「${i.suggestion}」が ${i.majorityCount} か所）`;
  if (i.kind === 'dictionary') return `${base}：辞書の表記に揃えてください`;
  if (i.kind === 'fullwidth') return `${base}：英数字は半角にしてください`;
  return `${base}：カタカナは全角にしてください`;
}

/** 当たった所を目立たせて見せる、行の抜き出し（前後を少し） */
export function snippet(line: string, from: number, to: number, around = 14): { pre: string; hit: string; post: string } {
  const a = Math.max(0, from - around);
  const b = Math.min(line.length, to + around);
  return { pre: (a > 0 ? '…' : '') + line.slice(a, from).trimStart(), hit: line.slice(from, to), post: line.slice(to, b).trimEnd() + (b < line.length ? '…' : '') };
}
