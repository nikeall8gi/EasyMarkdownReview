import { tl } from './i18n.svelte';
/**
 * フォルダツリー（PC のフォルダ・GitLab）の表示を絞り込む条件。
 * - 拡張子：Markdown のみ／すべて／指定した拡張子（例「md, txt, csv」）
 * - 名前：部分一致（大文字小文字を区別しない）。* と ? のワイルドカード、空白区切りで複数語（すべて含む）
 */
export type ExtMode = 'md' | 'all' | 'custom';

export interface ExtFilter {
  mode: ExtMode;
  /** mode が custom のときの拡張子（カンマ・空白区切り） */
  exts: string;
}

export const MARKDOWN_EXTS = ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx'];

export const defaultExtFilter = (): ExtFilter => ({ mode: 'md', exts: '' });

/** 設定ファイルの値を検査して正しい形にする */
export function sanitizeExtFilter(v: unknown, fallbackMode: ExtMode = 'md'): ExtFilter {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<ExtFilter>;
  const mode: ExtMode = o.mode === 'md' || o.mode === 'all' || o.mode === 'custom' ? o.mode : fallbackMode;
  const exts = typeof o.exts === 'string' ? o.exts.slice(0, 200) : '';
  return { mode, exts };
}

/** 「md, .txt *.csv」→ ['md', 'txt', 'csv'] */
export function parseExts(s: string): string[] {
  return [
    ...new Set(
      s
        .split(/[\s,;、，]+/)
        .map((x) => x.trim().toLowerCase().replace(/^\*?\./, ''))
        .filter((x) => x && /^[^\\/:*?"<>|]+$/.test(x)),
    ),
  ];
}

export function extOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

/**
 * パスからファイル名だけを取る。GitLab の文書名に付く版の印（「util.c@4ade4434」の @ 以降・「（なし）」）は外す。
 * 印が残ると拡張子を「c@4ade4434」と読んでしまう
 */
export function docFileName(path: string): string {
  const name = path.split(/[\\/:]/).pop() ?? path;
  return name.replace(/@[0-9a-f]{6,40}$/i, '').replace(/（なし）$/, '');
}

export const isMarkdownName = (name: string) => MARKDOWN_EXTS.includes(extOf(name));

/** 拡張子の条件に合うファイルか */
export function extMatches(name: string, f: ExtFilter): boolean {
  if (f.mode === 'all') return true;
  if (f.mode === 'md') return isMarkdownName(name);
  const list = parseExts(f.exts);
  if (list.length === 0) return true;
  const e = extOf(name);
  // 「tar.gz」のような複数の拡張子も指定できる
  return list.some((x) => (x.includes('.') ? name.toLowerCase().endsWith('.' + x) : x === e));
}

/**
 * フォルダ比較に渡す拡張子の条件。
 * 指定した拡張子が空（または正しくない）ときは、すべてのファイルを比較する
 */
export function folderExtOptions(f: ExtFilter): { markdownOnly: boolean; extensions: string[] } {
  if (f.mode === 'md') return { markdownOnly: true, extensions: [] };
  return { markdownOnly: false, extensions: f.mode === 'custom' ? parseExts(f.exts) : [] };
}

/** 名前の条件（空なら常に一致） */
export function nameMatcher(query: string): ((name: string) => boolean) | null {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return null;
  const tests = terms.map((t) => {
    if (!/[*?]/.test(t)) return (n: string) => n.includes(t);
    const re = new RegExp('^' + t.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    return (n: string) => re.test(n);
  });
  return (name: string) => {
    const n = name.toLowerCase();
    return tests.every((f) => f(n));
  };
}

/** 拡張子の条件の説明（ボタンの表示・ツールチップ用） */
export function describeExtFilter(f: ExtFilter): string {
  if (f.mode === 'md') return tl('Markdown のみ');
  if (f.mode === 'all') return tl('すべてのファイル');
  const list = parseExts(f.exts);
  return list.length ? list.map((x) => '.' + x).join(' ') : tl('すべてのファイル');
}

/**
 * 遅延読み込みのツリーを、条件に合わせて表示する行へ並べる。
 * - ファイル：拡張子と名前の両方の条件に合うものだけ
 * - フォルダ：常に表示。ただし名前で絞り込み中に、読み込み済みの中身に一致するファイルが 1 つもなければ隠す
 *   （名前がフォルダ名に一致する場合は表示する）
 */
export function filterTree<T>(
  rootKey: string,
  childrenOf: (key: string) => T[] | undefined,
  info: (item: T) => { key: string; name: string; isDir: boolean },
  isExpanded: (key: string) => boolean,
  ext: ExtFilter,
  name: string,
): { item: T; depth: number }[] {
  const match = nameMatcher(name);
  const fileOk = (n: string) => extMatches(n, ext) && (!match || match(n));
  const memo = new Map<string, boolean>();
  // 読み込み済みの範囲に、条件に合うファイルがあるか（未読み込みは「あるかもしれない」として true）
  const hasMatch = (key: string): boolean => {
    const c = childrenOf(key);
    if (!c) return true;
    if (memo.has(key)) return memo.get(key)!;
    memo.set(key, false);
    const r = c.some((it) => {
      const i = info(it);
      return i.isDir ? (match?.(i.name) ?? false) || hasMatch(i.key) : fileOk(i.name);
    });
    memo.set(key, r);
    return r;
  };
  const out: { item: T; depth: number }[] = [];
  // byName = false：名前がフォルダ名に一致したフォルダの中（中身は名前で絞り込まない）
  const walk = (key: string, depth: number, byName: boolean) => {
    for (const it of childrenOf(key) ?? []) {
      const i = info(it);
      if (i.isDir) {
        const self = !!match && match(i.name);
        if (byName && match && !self && childrenOf(i.key) && !hasMatch(i.key)) continue;
        out.push({ item: it, depth });
        if (isExpanded(i.key)) walk(i.key, depth + 1, byName && !self);
      } else if (byName ? fileOk(i.name) : extMatches(i.name, ext)) out.push({ item: it, depth });
    }
  };
  walk(rootKey, 0, true);
  return out;
}

/**
 * フォルダ比較の一覧の名前の絞り込み：ファイル名、またはフォルダを含む相対パスに一致するもの。
 * 区切りは / と \ のどちらでもよい。空なら null（すべて表示）
 */
export function pathMatcher(query: string): ((name: string, relPath: string) => boolean) | null {
  const m = nameMatcher(query.replace(/\\/g, '/'));
  if (!m) return null;
  return (name, relPath) => m(name) || m(relPath.replace(/\\/g, '/'));
}
