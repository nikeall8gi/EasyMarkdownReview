/**
 * リンクと画像の切れの確認：文書の中の相対リンク・画像の場所・見出しへのリンクが、本当にあるかを確かめる。
 * - PC の中のファイルがあるかを見るだけ（外部の URL には接続しない・どこへも送らない）
 * - コードブロック・インラインコード・HTML コメントの中は調べない
 * - GitLab の文書・ツアー用サンプルは、同じ文書の中の見出しへのリンクだけを確かめる（ファイルは見に行かない）
 */
import { maskCode, type NotationHit, type NotationIssue } from './notation';
import { tk } from './i18n.svelte';

/** 文書の中のリンク 1 つ（from・to はリンク先の文字の位置） */
export interface LinkRef {
  line: number;
  from: number;
  to: number;
  target: string;
  image: boolean;
}

/** 見出しの照合に使う形（プレビューの見出しへのリンクと同じ規則） */
export function headingSlug(s: string): string {
  return s.trim().toLowerCase().replace(/[\s]+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '');
}

// [文字](先 "題") と ![説明](先)。先は <...> で囲んでもよい。文字の中の [ ] は 1 段まで
const INLINE = /(!?)\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*(<[^>\n]*>|(?:[^\s()]|\([^\s()]*\))*)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/dg;
// [名前]: 先（脚注の [^1]: は除く）
const REFDEF = /^\s{0,3}\[(?!\^)[^\]]+\]:\s*(<[^>]*>|\S+)/d;
// <img src="…"> <a href="…"> など
const HTML = /<(img|a|source|video|audio)\b[^>]*?\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/dgi;

/** 文書の中のリンク・画像の場所を集める */
export function extractLinks(text: string): LinkRef[] {
  const out: LinkRef[] = [];
  maskCode(text).forEach((s, i) => {
    const push = (from: number, to: number, image: boolean) => {
      let t = s.slice(from, to);
      if (t.startsWith('<') && t.endsWith('>')) {
        t = t.slice(1, -1);
        from++;
        to--;
      }
      if (t.trim()) out.push({ line: i + 1, from, to, target: t.trim(), image });
    };
    for (const m of s.matchAll(INLINE)) {
      const g = m.indices?.[2];
      if (g) push(g[0], g[1], m[1] === '!');
    }
    const d = REFDEF.exec(s)?.indices?.[1];
    if (d) push(d[0], d[1], false);
    for (const m of s.matchAll(HTML)) {
      const g = m.indices?.[2] ?? m.indices?.[3];
      if (g) push(g[0], g[1], !/^a$/i.test(m[1]));
    }
  });
  return out;
}

/** 文書の見出し（照合の形）と、HTML の id・name */
export function anchorsOf(text: string): Set<string> {
  const set = new Set<string>();
  const lines = maskCode(text);
  lines.forEach((s, i) => {
    const h = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(s);
    if (h) set.add(headingSlug(h[1]));
    // 下線の見出し（=== と ---）
    if (i > 0 && /^\s{0,3}(=+|-{2,})\s*$/.test(s) && lines[i - 1].trim() && !/^\s{0,3}([-*+]\s|#|>|\|)/.test(lines[i - 1])) set.add(headingSlug(lines[i - 1]));
    for (const m of s.matchAll(/\s(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)')/g)) set.add(headingSlug(m[1] ?? m[2]));
  });
  return set;
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** 外部（URL・メール）や、確かめられないリンクか */
export function isExternal(target: string): boolean {
  if (/^[a-z]:[\\/]/i.test(target)) return false;
  // //host・\\host（UNC）はほかのサーバー。確かめに行くと Windows が自動で接続する
  return /^[a-z][a-z0-9+.-]*:/i.test(target) || /^[\\/]{2}/.test(target) || /^(%5c|%2f){2}/i.test(target);
}

export interface LinkIO {
  /** ファイル・フォルダがあるか（PC の中） */
  pathKind(path: string): Promise<'file' | 'dir' | 'none'>;
  /** 見出しを確かめるために、リンク先の Markdown を読む（読めなければ null） */
  readText(path: string): Promise<string | null>;
  /** 相対パスを文書のフォルダから絶対パスにする（ほかのサーバーの共有なら null：確かめに行かない） */
  resolve(rel: string): string | null;
}

const MD = /\.(md|markdown|mdown|mkd|mkdn|mdx)$/i;
/** リンク先の Markdown を読んで見出しを確かめる数の上限（大きなフォルダで重くしない） */
const MAX_READ = 30;
/** 確かめるリンクの数の上限 */
const MAX_LINKS = 2000;

export const LINK_NOTE = { file: tk('ファイルが見つかりません'), anchor: tk('見出しが見つかりません'), image: tk('画像が見つかりません') };

/**
 * リンク切れを調べる。io が null なら（GitLab の文書・サンプル）、同じ文書の見出しへのリンクだけを確かめる。
 * 同じリンク先は 1 つのまとまりにする
 */
export async function checkLinks(text: string, io: LinkIO | null): Promise<NotationIssue[]> {
  const links = extractLinks(text).slice(0, MAX_LINKS);
  if (!links.length) return [];
  const own = anchorsOf(text);
  const kinds = new Map<string, Promise<'file' | 'dir' | 'none'>>();
  const anchors = new Map<string, Promise<Set<string> | null>>();
  const groups = new Map<string, NotationIssue>();
  const add = (l: LinkRef, note: string) => {
    const key = `link:${l.target}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, kind: 'link', text: l.target, suggestion: '', note, hits: [] }));
    const hit: NotationHit = { line: l.line, from: l.from, to: l.to, text: l.target, suggestion: '' };
    g.hits.push(hit);
  };
  for (const l of links) {
    if (isExternal(l.target)) continue;
    const hashAt = l.target.indexOf('#');
    const pathPart = (hashAt < 0 ? l.target : l.target.slice(0, hashAt)).replace(/\?.*$/, '');
    const frag = hashAt < 0 ? '' : decode(l.target.slice(hashAt + 1));
    if (!pathPart) {
      if (frag && !own.has(headingSlug(frag))) add(l, LINK_NOTE.anchor);
      continue;
    }
    // ルートからのパス（/docs/a.md）は、どこが先頭か分からないので確かめない
    if (!io || pathPart.startsWith('/')) continue;
    const abs = io.resolve(decode(pathPart));
    if (abs === null) continue;
    let k = kinds.get(abs);
    if (!k) kinds.set(abs, (k = io.pathKind(abs).catch(() => 'none' as const)));
    const kind = await k;
    if (kind === 'none') {
      add(l, l.image ? LINK_NOTE.image : LINK_NOTE.file);
      continue;
    }
    if (!frag || kind !== 'file' || !MD.test(abs)) continue;
    let a = anchors.get(abs);
    if (!a) {
      if (anchors.size >= MAX_READ) continue;
      anchors.set(abs, (a = io.readText(abs).then((t) => (t === null ? null : anchorsOf(t)), () => null)));
    }
    const set = await a;
    if (set && !set.has(headingSlug(frag))) add(l, LINK_NOTE.anchor);
  }
  return [...groups.values()];
}
