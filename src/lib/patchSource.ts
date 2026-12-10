/**
 * patch に書く文書の、元の改行コードの文字列と、リポジトリのルートからのパス。
 * どちらも PC の中だけで求める（通信しない）
 */
import { api, basename, dirname } from './api';

/** 改行コードが混ざった文書の、行ごとの改行（C：CRLF・L：LF・R：CR） */
export function eolCodes(raw: string): string {
  let s = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '\r') {
      if (raw[i + 1] === '\n') {
        s += 'C';
        i++;
      } else s += 'R';
    } else if (c === '\n') s += 'L';
  }
  return s;
}

/**
 * 表示中の文字（改行は LF）を、元の改行コードに戻す。
 * 混ざっていた文書は、行ごとの改行が分かっていて（codes）行の数が同じときだけ元どおりにし、それ以外は LF のまま
 */
export function restoreEols(text: string, eol: string, codes?: string): string {
  if (eol === 'CRLF') return text.replace(/\n/g, '\r\n');
  if (eol === 'CR') return text.replace(/\n/g, '\r');
  if (eol !== 'Mixed' || !codes) return text;
  const parts = text.split('\n');
  if (parts.length - 1 !== codes.length) return text;
  let out = parts[0];
  for (let i = 0; i < codes.length; i++) out += (codes[i] === 'C' ? '\r\n' : codes[i] === 'R' ? '\r' : '\n') + parts[i + 1];
  return out;
}

/** 手元のファイルの、git のリポジトリのルートからのパス（上のフォルダに .git があれば）。無ければファイル名 */
export async function repoRelPath(path: string): Promise<string> {
  let dir = dirname(path);
  for (let i = 0; i < 64 && dir; i++) {
    if ((await api.pathKind(`${dir}\\.git`).catch(() => 'none')) !== 'none') return path.slice(dir.length).replace(/^[\\/]+/, '').replace(/\\/g, '/');
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return basename(path);
}
