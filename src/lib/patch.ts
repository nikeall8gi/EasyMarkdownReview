/**
 * 差分を unified diff（patch）の形にする。git diff と同じ書き方（前後 3 行・@@ の見出し・末尾の改行なしの印）。
 * 比較の「無視する差分」の設定は使わず、内容そのままの差分を書く。改行コードは LF にそろえる。
 */
import { diffSeq } from './diff/myers';

export const PATCH_CONTEXT = 3;

interface Lines {
  lines: string[];
  /** 最後の行が改行で終わっているか */
  eol: boolean;
}

function split(text: string): Lines {
  const t = text.replace(/\r\n?/g, '\n');
  if (t === '') return { lines: [], eol: true };
  const lines = t.split('\n');
  const eol = lines[lines.length - 1] === '';
  if (eol) lines.pop();
  return { lines, eol };
}

type Kind = ' ' | '-' | '+';
interface Line {
  k: Kind;
  text: string;
  /** そのファイルの最後の行で、改行で終わっていない */
  noEol: boolean;
}

/**
 * 2 つの文章の差分の @@ 以降（hunk の並び）。差が無ければ空文字。
 * 片側が無い（追加・削除されたファイル）ときは null を渡す
 */
export function patchHunks(oldText: string | null, newText: string | null, context = PATCH_CONTEXT): string {
  const A = split(oldText ?? '');
  const B = split(newText ?? '');
  // 最後の行の改行の有無も違いとして扱う（git と同じ）
  const keyA = A.lines.map((l, i) => (i === A.lines.length - 1 && !A.eol ? `${l}\u0000` : l));
  const keyB = B.lines.map((l, i) => (i === B.lines.length - 1 && !B.eol ? `${l}\u0000` : l));
  const seq: Line[] = [];
  for (const op of diffSeq(keyA, keyB, (x) => x)) {
    if (op.type === 'equal' || op.type === 'delete')
      for (let i = op.aStart; i < op.aEnd; i++) seq.push({ k: op.type === 'equal' ? ' ' : '-', text: A.lines[i], noEol: i === A.lines.length - 1 && !A.eol });
    else for (let i = op.bStart; i < op.bEnd; i++) seq.push({ k: '+', text: B.lines[i], noEol: i === B.lines.length - 1 && !B.eol });
  }
  const changed = seq.map((l, i) => (l.k === ' ' ? -1 : i)).filter((i) => i >= 0);
  if (changed.length === 0) return '';
  // 間の一致行が context × 2 以下なら 1 つの hunk にまとめる
  const groups: [number, number][] = [];
  for (const i of changed) {
    const g = groups[groups.length - 1];
    if (g && i - g[1] - 1 <= context * 2) g[1] = i;
    else groups.push([i, i]);
  }
  // 各位置より前にある旧・新の行数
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
  const out: string[] = [];
  for (const [first, last] of groups) {
    const s = Math.max(0, first - context);
    const e = Math.min(seq.length, last + 1 + context);
    const part = seq.slice(s, e);
    const na = part.filter((l) => l.k !== '+').length;
    const nb = part.filter((l) => l.k !== '-').length;
    const range = (start: number, n: number) => `${n === 0 ? start : start + 1}${n === 1 ? '' : `,${n}`}`;
    out.push(`@@ -${range(beforeA[s], na)} +${range(beforeB[s], nb)} @@`);
    for (const l of part) {
      out.push(l.k + l.text);
      if (l.noEol) out.push('\\ No newline at end of file');
    }
  }
  return out.join('\n') + '\n';
}

/** 1 つのファイルの patch（--- と +++ の見出しつき）。差が無ければ空文字 */
export function filePatch(oldName: string, newName: string, oldText: string | null, newText: string | null): string {
  const h = patchHunks(oldText, newText);
  if (!h) return '';
  return `--- ${oldText === null ? '/dev/null' : `a/${oldName}`}\n+++ ${newText === null ? '/dev/null' : `b/${newName}`}\n${h}`;
}

/** フォルダ比較の 1 件。text が null なら、その側にファイルが無い。binary なら中身を比べない */
export interface PatchFile {
  path: string;
  oldText: string | null;
  newText: string | null;
  binary?: boolean;
}

/** git diff と同じ形の、複数ファイルの patch（diff --git の見出しつき。git apply で当てられる） */
export function folderPatch(files: PatchFile[]): string {
  const out: string[] = [];
  for (const f of files) {
    const p = f.path.replace(/\\/g, '/');
    const head = [`diff --git a/${p} b/${p}`];
    if (f.oldText === null) head.push('new file mode 100644');
    if (f.newText === null) head.push('deleted file mode 100644');
    if (f.binary) {
      out.push([...head, `Binary files ${f.oldText === null ? '/dev/null' : `a/${p}`} and ${f.newText === null ? '/dev/null' : `b/${p}`} differ`].join('\n') + '\n');
      continue;
    }
    const body = filePatch(p, p, f.oldText, f.newText);
    // 中身の無いファイルの追加・削除は見出しだけ
    if (body || f.oldText === null || f.newText === null) out.push(head.join('\n') + '\n' + body);
  }
  return out.join('');
}

/** 保存するときの既定のファイル名（使えない文字は _ に） */
export function patchFileName(title: string): string {
  const base = title.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'diff';
  return `${base}.patch`;
}
