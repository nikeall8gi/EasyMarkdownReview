/**
 * 差分を git diff と同じ形の patch（unified diff）にする。
 * - 見出し：diff --git・new/deleted file mode・index（git と同じ blob のハッシュ）・---/+++
 * - @@ の後ろに、git の既定と同じ決め方の関数名（その上で最も近い、英字・_・$ で始まる行。80 バイトまで）
 * - 本文はファイルの文字コード・改行コードのまま（Shift_JIS のファイルにもそのまま git apply で当てられる）
 * - パスは git と同じく、ASCII 以外を "\343\201\202" の形にする
 * β 版（設定 → patch）：名前の変更の検出・バイナリの中身（GIT binary patch）・改行コードだけの違い
 * 比較の「無視する差分」の設定は使わない。計算はすべて PC の中で行い、通信しない
 */
import { diffSeq } from './diff/myers';

export const PATCH_CONTEXT = 3;

export interface PatchOptions {
  /** 名前の変更を検出する（中身の似ている削除と追加を組にする） */
  renames: boolean;
  /** バイナリの中身も書く（GIT binary patch。git diff --binary と同じ） */
  binary: boolean;
  /** 改行コードだけの違いも差分にする */
  eol: boolean;
}

export const NO_BETA: PatchOptions = { renames: false, binary: false, eol: false };

export interface PatchSide {
  /** 文字（改行コードはファイルのまま）。バイナリなら null */
  text: string | null;
  encoding: string;
  bom: boolean;
  /** ファイルの中身（git のハッシュ・バイナリの差分に使う） */
  bytes: Uint8Array;
}

/** 1 つのファイル。old・new の片方が null なら追加・削除 */
export interface PatchFile {
  oldPath: string;
  newPath: string;
  old: PatchSide | null;
  new: PatchSide | null;
}

/** 書き出す内容の一部（encoding の文字コードでバイトにする） */
export interface PatchPart {
  text: string;
  encoding: string;
}

const UTF8 = 'UTF-8';

// ------------------------------------------------------------------ 行
interface Line {
  k: ' ' | '-' | '+';
  /** 行の中身（CRLF の \r を含む） */
  text: string;
  /** そのファイルの最後の行で、改行で終わっていない */
  noEol: boolean;
}

/** git と同じく \n で区切る（\r は行の中身に残る）。UTF-8 の BOM は 1 行目の頭に付ける */
export function splitLines(text: string, bom = false, encoding = UTF8): { lines: string[]; eol: boolean } {
  const t = (bom && encoding === UTF8 ? '\uFEFF' : '') + text;
  if (t === '') return { lines: [], eol: true };
  const lines = t.split('\n');
  const eol = lines[lines.length - 1] === '';
  if (eol) lines.pop();
  return { lines, eol };
}

/** 1 文字のバイト数（関数名を git と同じ 80 バイトで切るため） */
function charBytes(cp: number, encoding: string): number {
  if (encoding === 'Shift_JIS') return cp < 0x80 || (cp >= 0xff61 && cp <= 0xff9f) ? 1 : 2;
  if (encoding === 'EUC-JP') return cp < 0x80 ? 1 : 2;
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

/** git の既定の関数名：英字・_・$ で始まる行を 80 バイトまで、末尾の空白を除く */
export function funcName(line: string, encoding = UTF8): string | null {
  if (!/^[A-Za-z_$]/.test(line)) return null;
  let out = '';
  let n = 0;
  for (const ch of line) {
    const b = charBytes(ch.codePointAt(0)!, encoding);
    if (n + b > 80) break;
    out += ch;
    n += b;
  }
  return out.replace(/[ \t\n\v\f\r]+$/, '');
}

/** 2 つの文章の差分の @@ 以降を、行ごとの部分にする */
function hunkParts(A: { lines: string[]; eol: boolean }, B: { lines: string[]; eol: boolean }, opts: PatchOptions, encA: string, encB: string, context = PATCH_CONTEXT): PatchPart[] {
  // 改行コードの違いを無視するときは、行末の \r を比べない。最後の行の改行の有無は違いにする（git と同じ）
  const key = (l: string, last: boolean, eol: boolean) => (opts.eol ? l : l.replace(/\r$/, '')) + (last && !eol ? '\u0000' : '');
  const keyA = A.lines.map((l, i) => key(l, i === A.lines.length - 1, A.eol));
  const keyB = B.lines.map((l, i) => key(l, i === B.lines.length - 1, B.eol));
  const seq: Line[] = [];
  for (const op of diffSeq(keyA, keyB, (x) => x)) {
    if (op.type === 'insert') for (let i = op.bStart; i < op.bEnd; i++) seq.push({ k: '+', text: B.lines[i], noEol: i === B.lines.length - 1 && !B.eol });
    else
      for (let i = op.aStart; i < op.aEnd; i++) seq.push({ k: op.type === 'equal' ? ' ' : '-', text: A.lines[i], noEol: i === A.lines.length - 1 && !A.eol });
  }
  const changed = seq.map((l, i) => (l.k === ' ' ? -1 : i)).filter((i) => i >= 0);
  if (changed.length === 0) return [];
  const groups: [number, number][] = [];
  for (const i of changed) {
    const g = groups[groups.length - 1];
    if (g && i - g[1] - 1 <= context * 2) g[1] = i;
    else groups.push([i, i]);
  }
  const beforeA: number[] = [];
  const beforeB: number[] = [];
  let a = 0;
  let b = 0;
  for (const l of seq) {
    beforeA.push(a);
    beforeB.push(b);
    if (l.k !== '+') a++;
    if (l.k !== '-') b++;
  }
  const out: PatchPart[] = [];
  const put = (text: string, encoding: string) => {
    const last = out[out.length - 1];
    if (last && last.encoding === encoding) last.text += text;
    else out.push({ text, encoding });
  };
  let func: string | null = null;
  let searched = -1;
  for (const [first, last] of groups) {
    const s = Math.max(0, first - context);
    const e = Math.min(seq.length, last + 1 + context);
    const part = seq.slice(s, e);
    const na = part.filter((l) => l.k !== '+').length;
    const nb = part.filter((l) => l.k !== '-').length;
    // 関数名：前の hunk の後ろから、この hunk の上までを下から探す（見つからなければ前の名前のまま。git と同じ）
    for (let i = beforeA[s] - 1; i > searched; i--) {
      const f = funcName(A.lines[i], encA);
      if (f !== null) {
        func = f;
        break;
      }
    }
    searched = beforeA[s] - 1;
    const range = (start: number, n: number) => `${n === 0 ? start : start + 1}${n === 1 ? '' : `,${n}`}`;
    // 記号・行番号は ASCII なので、どの文字コードでも同じバイト。部分が細かく分かれないよう、その行の文字コードで書く
    put(`@@ -${range(beforeA[s], na)} +${range(beforeB[s], nb)} @@${func ? ` ${func}` : ''}\n`, encA);
    for (const l of part) put(`${l.k}${l.text}${l.noEol ? '\n\\ No newline at end of file\n' : '\n'}`, l.k === '+' ? encB : encA);
  }
  return out;
}

/** UTF-8 の 2 つの文章の差分の @@ 以降（テスト・確認用） */
export function patchHunks(oldText: string | null, newText: string | null, opts: PatchOptions = NO_BETA): string {
  return hunkParts(splitLines(oldText ?? ''), splitLines(newText ?? ''), opts, UTF8, UTF8)
    .map((p) => p.text)
    .join('');
}

// ------------------------------------------------------------------ パス・ハッシュ
/** git と同じパスの書き方（core.quotePath の既定。ASCII 以外・制御文字・" \ は "…" の中で \ を使って書く） */
export function quotePath(p: string): string {
  const bytes = new TextEncoder().encode(p);
  if (!bytes.some((c) => c < 0x20 || c >= 0x7f || c === 0x22 || c === 0x5c)) return p;
  const esc: Record<number, string> = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 0x22: '\\"', 0x5c: '\\\\' };
  let s = '"';
  for (const c of bytes) s += esc[c] ?? (c < 0x20 || c >= 0x7f ? `\\${c.toString(8).padStart(3, '0')}` : String.fromCharCode(c));
  return `${s}"`;
}

/** git の blob のハッシュ（SHA-1。"blob 大きさ\0" + 中身） */
export async function gitBlobId(bytes: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${bytes.length}\u0000`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** git と同じバイナリの判定（先頭 8000 バイトに NUL があるか）。UTF-16 の文字もバイナリになる */
export function isBinary(s: PatchSide): boolean {
  if (s.text === null) return true;
  const n = Math.min(8000, s.bytes.length);
  for (let i = 0; i < n; i++) if (s.bytes[i] === 0) return true;
  return false;
}

// ------------------------------------------------------------------ バイナリ（GIT binary patch）
const B85 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~';

/** git の base85（4 バイトを 5 文字。端は 0 で埋める） */
export function base85(data: Uint8Array): string {
  let s = '';
  for (let i = 0; i < data.length; i += 4) {
    let acc = 0;
    for (let k = 0; k < 4; k++) acc = acc * 256 + (data[i + k] ?? 0);
    const g = new Array<string>(5);
    for (let k = 4; k >= 0; k--) {
      g[k] = B85[acc % 85];
      acc = Math.floor(acc / 85);
    }
    s += g.join('');
  }
  return s;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const w = cs.writable.getWriter();
  void w.write(data as BufferSource).then(() => w.close());
  const r = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  for (let c = await r.read(); !c.done; c = await r.read()) chunks.push(c.value);
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of chunks) out.set(c, (p += c.length) - c.length);
  // zlib の頭の 2 バイトは圧縮の強さの目安だけ（中身・検査値は変わらない）。git（Z_BEST_SPEED）と同じ 78 01 にそろえる。
  // 圧縮の強さそのものは選べないので、大きなファイルでは圧縮した中身が git と違うことがある（git apply では当てられる）
  if (out[0] === 0x78) out[1] = 0x01;
  return out;
}

/** literal の 1 つ（中身を zlib で圧縮し、52 バイトずつ base85 の行にする。行頭の文字はその行のバイト数） */
async function literal(data: Uint8Array): Promise<string> {
  const z = await deflate(data);
  let s = `literal ${data.length}\n`;
  for (let i = 0; i < z.length; i += 52) {
    const chunk = z.subarray(i, i + 52);
    const n = chunk.length;
    s += (n <= 26 ? String.fromCharCode(64 + n) : String.fromCharCode(96 + n - 26)) + base85(chunk) + '\n';
  }
  return s + '\n';
}

// ------------------------------------------------------------------ 名前の変更（β）
/** 似ている度合い（0〜100）。中身が同じなら 100、行で突き合わせて同じ行のバイト数 ÷ 大きい方 */
export function similarity(a: PatchSide, b: PatchSide): number {
  if (sameBytes(a.bytes, b.bytes)) return 100;
  if (isBinary(a) || isBinary(b)) return 0;
  const la = splitLines(a.text!).lines.map((l) => l.replace(/\r$/, ''));
  const lb = splitLines(b.text!).lines.map((l) => l.replace(/\r$/, ''));
  const size = (ls: string[]) => ls.reduce((n, l) => n + l.length + 1, 0);
  let same = 0;
  for (const op of diffSeq(la, lb, (x) => x)) if (op.type === 'equal') for (let i = op.aStart; i < op.aEnd; i++) same += la[i].length + 1;
  const max = Math.max(size(la), size(lb));
  return max === 0 ? 100 : Math.min(99, Math.floor((same * 100) / max));
}

/** 削除と追加のうち、50% 以上似ているものを名前の変更として組にする（git の既定と同じしきい値） */
export function pairRenames(files: PatchFile[]): (PatchFile & { score?: number })[] {
  const added = files.filter((f) => !f.old && f.new);
  const used = new Set<PatchFile>();
  const pairs = new Map<PatchFile, { from: PatchFile; score: number }>();
  for (const add of added) {
    let best: { from: PatchFile; score: number } | null = null;
    for (const del of files) {
      if (!del.old || del.new || used.has(del)) continue;
      const sc = similarity(del.old, add.new!);
      if (sc >= 50 && (!best || sc > best.score)) best = { from: del, score: sc };
    }
    if (best) {
      used.add(best.from);
      pairs.set(add, best);
    }
  }
  const out: (PatchFile & { score?: number })[] = [];
  for (const f of files) {
    if (used.has(f)) continue;
    const p = pairs.get(f);
    out.push(p ? { oldPath: p.from.oldPath, newPath: f.newPath, old: p.from.old, new: f.new, score: p.score } : f);
  }
  return out;
}

// ------------------------------------------------------------------ patch 全体
/** git diff と同じ形の patch（ファイルごとに diff --git の見出しつき）。差の無いファイルは書かない */
export async function buildPatch(files: PatchFile[], opts: PatchOptions = NO_BETA): Promise<PatchPart[]> {
  const paired = opts.renames ? pairRenames(files) : files;
  // git と同じく、パス（UTF-8 のバイト）の順に並べる。名前の変更は新しい名前の位置
  const at = (f: PatchFile) => new TextEncoder().encode(f.new ? f.newPath : f.oldPath);
  const cmp = (x: Uint8Array, y: Uint8Array) => {
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
    return x.length - y.length;
  };
  const list = [...paired].sort((x, y) => cmp(at(x), at(y)));
  const out: PatchPart[] = [];
  const put = (text: string, encoding = UTF8) => {
    const last = out[out.length - 1];
    if (last && last.encoding === encoding) last.text += text;
    else out.push({ text, encoding });
  };
  const ZERO = '0'.repeat(40);
  for (const f of list) {
    const o = f.old;
    const n = f.new;
    if (!o && !n) continue;
    if (o && n && sameBytes(o.bytes, n.bytes) && f.oldPath === f.newPath) continue;
    const score = 'score' in f ? (f as { score?: number }).score : undefined;
    const binary = (o && isBinary(o)) || (n && isBinary(n));
    const pa = o ? f.oldPath : f.newPath;
    const pb = n ? f.newPath : f.oldPath;
    let body: PatchPart[] = [];
    if (!binary) {
      body = hunkParts(o ? splitLines(o.text!, o.bom, o.encoding) : { lines: [], eol: true }, n ? splitLines(n.text!, n.bom, n.encoding) : { lines: [], eol: true }, opts, o?.encoding ?? UTF8, n?.encoding ?? UTF8);
      // 改行コードの違いだけ（無視するとき）は書かない
      if (body.length === 0 && o && n && score === undefined) continue;
    }
    // バイナリの中身を書くファイルは、git と同じくハッシュを省略しない（git apply がバイナリを当てるのに要る）
    const full = !!binary && opts.binary;
    const cut = (h: string) => (full ? h : h.slice(0, 7));
    const ha = o ? cut(await gitBlobId(o.bytes)) : cut(ZERO);
    const hb = n ? cut(await gitBlobId(n.bytes)) : cut(ZERO);
    let head = `diff --git ${quotePath(`a/${pa}`)} ${quotePath(`b/${pb}`)}\n`;
    if (!o) head += 'new file mode 100644\n';
    if (!n) head += 'deleted file mode 100644\n';
    if (score !== undefined) head += `similarity index ${score}%\nrename from ${quotePath(f.oldPath)}\nrename to ${quotePath(f.newPath)}\n`;
    // 中身が同じ名前の変更は、見出しだけ
    if (score === 100) {
      put(head);
      continue;
    }
    head += `index ${ha}..${hb}${o && n ? ' 100644' : ''}\n`;
    const na = o ? quotePath(`a/${pa}`) : '/dev/null';
    const nb = n ? quotePath(`b/${pb}`) : '/dev/null';
    if (binary) {
      if (opts.binary) put(head + 'GIT binary patch\n' + (await literal(n?.bytes ?? new Uint8Array())) + (await literal(o?.bytes ?? new Uint8Array())));
      else put(head + `Binary files ${na} and ${nb} differ\n`);
      continue;
    }
    put(head);
    if (body.length) {
      put(`--- ${na}\n+++ ${nb}\n`);
      for (const p of body) put(p.text, p.encoding);
    }
  }
  return out;
}

/** 書き出した patch の中のファイルの数 */
export const patchFileCount = (parts: PatchPart[]) => parts.reduce((n, p) => n + (p.text.match(/^diff --git /gm)?.length ?? 0), 0);

/** 保存するときの既定のファイル名（使えない文字は _ に） */
export function patchFileName(title: string): string {
  const base = title.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'diff';
  return `${base}.patch`;
}
