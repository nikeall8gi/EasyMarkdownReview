/**
 * 文字列を差分用トークンに分割する。
 * 日本語は Intl.Segmenter（WebView2 で利用可能）で単語単位に、無い環境では文字種で分割する。
 */

let segmenter: Intl.Segmenter | null | undefined;

function getSegmenter(): Intl.Segmenter | null {
  if (segmenter === undefined) {
    try {
      segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
    } catch {
      segmenter = null;
    }
  }
  return segmenter;
}

const FALLBACK_RE = /[A-Za-z0-9_]+|[぀-ゟ]+|[゠-ヿー]+|[一-鿿㐀-䶿]+|\s+|./gsu;

export interface Token {
  text: string;
  start: number;
  end: number;
}

export function tokenize(s: string): Token[] {
  const out: Token[] = [];
  const seg = getSegmenter();
  if (seg) {
    for (const part of seg.segment(s)) {
      out.push({ text: part.segment, start: part.index, end: part.index + part.segment.length });
    }
    return out;
  }
  for (const m of s.matchAll(FALLBACK_RE)) {
    const start = m.index ?? 0;
    out.push({ text: m[0], start, end: start + m[0].length });
  }
  return out;
}
