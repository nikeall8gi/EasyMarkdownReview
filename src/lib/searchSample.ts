/**
 * フォルダの中の検索：画面側の小さな処理と、ツアー用のサンプル結果。
 * 実際の検索は Rust（search.rs）で行う。ここの searchText は同じ結果を作る（ツアー・開発用の模擬で使う）。
 */
import { TOUR_LEFT, TOUR_LEFT_NAME, TOUR_RIGHT, TOUR_RIGHT_NAME } from './tourSample';
import type { SearchFile, SearchHit, SearchOptions, SearchResult } from './types';
import { i18n, tl } from './i18n.svelte';

const PRE = 40;
const POST = 120;

/** 探す語から正規表現を作る（正しくなければ例外） */
export function searchRegex(o: Pick<SearchOptions, 'query' | 'caseSensitive' | 'wholeWord' | 'regexp'>): RegExp {
  if (!o.query) throw new Error(tl('探す文字を入れてください'));
  let body = o.regexp ? o.query : o.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (o.wholeWord) body = `\\b(?:${body})\\b`;
  return new RegExp(body, o.caseSensitive ? 'gu' : 'giu');
}

/** 文字列の中を探す（Rust の search_text と同じ形の結果） */
export function searchText(text: string, re: RegExp, limit = 200): { count: number; hits: SearchHit[] } {
  const hits: SearchHit[] = [];
  let count = 0;
  text.split('\n').forEach((raw, i) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      if (!m[0]) continue;
      count++;
      if (hits.length >= limit) continue;
      const at = m.index ?? 0;
      const pre = line.slice(0, at).trimStart();
      const post = line.slice(at + m[0].length);
      hits.push({
        line: i + 1,
        col: at,
        len: m[0].length,
        pre: [...pre].length > PRE ? '…' + [...pre].slice(-PRE).join('') : pre,
        hit: m[0],
        post: [...post].length > POST ? [...post].slice(0, POST).join('') + '…' : post,
      });
    }
  });
  return { count, hits };
}

/** いくつものファイルを探して結果にする（ツアー・開発用の模擬） */
export function searchFiles(root: string, files: { relPath: string; path: string; text: string }[], o: SearchOptions): SearchResult {
  const re = searchRegex(o);
  const out: SearchFile[] = [];
  let total = 0;
  for (const f of files) {
    const r = searchText(f.text, re);
    if (!r.count) continue;
    total += r.count;
    out.push({ relPath: f.relPath, path: f.path, count: r.count, hits: r.hits });
  }
  return { root, files: out, scanned: files.length, total, truncated: false, skipped: 0 };
}

/** ツアーで見せる検索結果（サンプル資料の中を探したもの） */
export const searchSampleRoot = () => (i18n.lang === 'ja' ? 'C:\\資料' : 'C:\\Docs');
export function searchSample(): SearchResult {
  const root = searchSampleRoot();
  const old = i18n.lang === 'ja' ? '旧版' : 'old';
  return searchFiles(
    root,
    [
      { relPath: TOUR_RIGHT_NAME, path: `${root}\\${TOUR_RIGHT_NAME}`, text: TOUR_RIGHT },
      { relPath: `${old}/${TOUR_LEFT_NAME}`, path: `${root}\\${old}\\${TOUR_LEFT_NAME}`, text: TOUR_LEFT },
    ],
    { query: 'Markdown', caseSensitive: false, wholeWord: false, regexp: false, markdownOnly: true, extensions: [], recursive: true },
  );
}

/** 結果の数の説明（「3 ファイル・5 か所」など） */
export function searchSummary(r: SearchResult): string {
  if (!r.files.length) return tl('見つかりません（{scanned} ファイルを検索）', { scanned: r.scanned });
  return tl('{length} ファイル・{total} か所{p}', { length: r.files.length, total: r.total, p: r.truncated ? tl('（多いため途中まで）') : '' });
}
