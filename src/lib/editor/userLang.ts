/**
 * あとから足せる、簡単な JSON の言語定義。キーワードの一覧・コメント記号・文字列の囲み・正規表現で色を付ける。
 * 形式の見本は src-tauri/resources/language-sample.json（設定の［言語の定義フォルダを開く］で置かれる）。
 */
import { StreamLanguage, type StreamParser } from '@codemirror/language';

export interface UserLangDef {
  name: string;
  extensions?: string[];
  filenames?: string[];
  ignoreCase?: boolean;
  keywords?: string[];
  types?: string[];
  builtins?: string[];
  constants?: string[];
  lineComment?: string[];
  blockComment?: [string, string][];
  strings?: string[];
  escape?: string;
  numbers?: boolean;
  patterns?: { match: string; token: string }[];
}

export interface UserLang {
  name: string;
  /** 小文字・先頭の「.」なし */
  extensions: string[];
  /** 小文字 */
  filenames: string[];
  language: StreamLanguage<unknown>;
  /** どのファイルから読んだか（内蔵は空） */
  file: string;
}

/** 定義の token に書ける名前（StreamLanguage の名前） */
export const USER_TOKENS = ['keyword', 'type', 'builtin', 'atom', 'string', 'comment', 'number', 'variable', 'meta', 'operator', 'tag', 'attribute'] as const;
const TOKEN_MAP: Record<string, string> = { variable: 'variable-2' };

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []);

/** JSON の中身を確かめ、使える形にする。使えないときは理由を投げる */
export function parseUserLang(text: string, file = ''): UserLang {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`JSON として読めません: ${(e as Error).message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('中身が { } ではありません');
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) throw new Error('name がありません');
  const blocks = Array.isArray(r.blockComment)
    ? r.blockComment.filter((b): b is [string, string] => Array.isArray(b) && b.length === 2 && typeof b[0] === 'string' && typeof b[1] === 'string' && !!b[0] && !!b[1])
    : [];
  const patterns = Array.isArray(r.patterns)
    ? r.patterns.flatMap((p) => {
        if (!p || typeof p !== 'object') return [];
        const { match, token } = p as Record<string, unknown>;
        if (typeof match !== 'string' || !match || typeof token !== 'string' || !(USER_TOKENS as readonly string[]).includes(token)) return [];
        return [{ match, token }];
      })
    : [];
  const def: UserLangDef = {
    name,
    extensions: strList(r.extensions),
    filenames: strList(r.filenames),
    ignoreCase: r.ignoreCase === true,
    keywords: strList(r.keywords),
    types: strList(r.types),
    builtins: strList(r.builtins),
    constants: strList(r.constants),
    lineComment: strList(r.lineComment),
    blockComment: blocks,
    strings: strList(r.strings).filter((s) => s.length === 1),
    escape: typeof r.escape === 'string' && r.escape.length === 1 ? r.escape : undefined,
    numbers: r.numbers !== false,
    patterns,
  };
  return buildUserLang(def, file);
}

export function buildUserLang(def: UserLangDef, file = ''): UserLang {
  return {
    name: def.name,
    extensions: (def.extensions ?? []).map((e) => e.replace(/^\./, '').toLowerCase()),
    filenames: (def.filenames ?? []).map((f) => f.toLowerCase()),
    language: StreamLanguage.define(streamParser(def)),
    file,
  };
}

interface St {
  /** 閉じていない複数行コメントの閉じ記号 */
  block: string | null;
}

function streamParser(def: UserLangDef): StreamParser<St> {
  const ic = !!def.ignoreCase;
  const norm = (w: string) => (ic ? w.toLowerCase() : w);
  const words = new Map<string, string>();
  for (const [list, tok] of [
    [def.constants, 'atom'],
    [def.builtins, 'builtin'],
    [def.types, 'type'],
    [def.keywords, 'keyword'],
  ] as const) {
    for (const w of list ?? []) words.set(norm(w), tok);
  }
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 英字で始まるコメント記号（bat の rem など）は、語の切れ目でだけ受け付ける
  const lineRes = (def.lineComment ?? []).map((c) => new RegExp('^' + esc(c) + (/^\w/.test(c) && /\w$/.test(c) ? '(?![\\w])' : ''), ic ? 'iu' : 'u'));
  const pats: { re: RegExp; token: string }[] = [];
  for (const p of def.patterns ?? []) {
    try {
      pats.push({ re: new RegExp('^(?:' + p.match + ')', ic ? 'iu' : 'u'), token: TOKEN_MAP[p.token] ?? p.token });
    } catch {
      /* 書き誤りの正規表現は使わない */
    }
  }
  const blocks = def.blockComment ?? [];
  const quotes = def.strings ?? [];
  const escape = def.escape;

  function inBlock(stream: Parameters<StreamParser<St>['token']>[0], st: St): string {
    const close = st.block!;
    const rest = stream.string.slice(stream.pos);
    const i = rest.indexOf(close);
    if (i < 0) stream.skipToEnd();
    else {
      stream.pos += i + close.length;
      st.block = null;
    }
    return 'comment';
  }

  return {
    name: def.name,
    startState: () => ({ block: null }),
    copyState: (s) => ({ block: s.block }),
    token(stream, st) {
      if (st.block) return inBlock(stream, st);
      if (stream.eatSpace()) return null;
      for (const re of lineRes) {
        if (stream.match(re)) {
          stream.skipToEnd();
          return 'comment';
        }
      }
      for (const [open, close] of blocks) {
        if (stream.match(open)) {
          st.block = close;
          return inBlock(stream, st);
        }
      }
      const ch = stream.peek() ?? '';
      if (quotes.includes(ch)) {
        stream.next();
        let c: string | void;
        while ((c = stream.next()) != null) {
          if (escape && c === escape) stream.next();
          else if (c === ch) break;
        }
        return 'string';
      }
      for (const p of pats) if (stream.match(p.re)) return p.token;
      if (def.numbers && stream.match(/^(?:0x[0-9a-f]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?![\p{L}\p{N}_])/iu)) return 'number';
      const w = stream.match(/^[\p{L}_][\p{L}\p{N}_]*/u) as RegExpMatchArray | null;
      if (w) return words.get(norm(w[0])) ?? null;
      stream.next();
      return /[+\-*/=<>!&|^~?:%]/.test(ch) ? 'operator' : null;
    },
    languageData: {
      commentTokens: {
        ...(def.lineComment?.[0] ? { line: def.lineComment[0] } : {}),
        ...(blocks[0] ? { block: { open: blocks[0][0], close: blocks[0][1] } } : {}),
      },
    },
  };
}

/** 内蔵の定義（公式の言語セットに無いもの）。あとから足す定義と同じ形 */
export const BUILTIN_DEFS: UserLangDef[] = [
  {
    name: 'Batch',
    extensions: ['bat', 'cmd'],
    ignoreCase: true,
    keywords: ['if', 'else', 'for', 'in', 'do', 'goto', 'call', 'exit', 'not', 'exist', 'defined', 'errorlevel', 'equ', 'neq', 'lss', 'leq', 'gtr', 'geq', 'setlocal', 'endlocal', 'shift', 'pause'],
    builtins: ['echo', 'set', 'cd', 'chdir', 'pushd', 'popd', 'copy', 'xcopy', 'robocopy', 'move', 'del', 'erase', 'ren', 'rename', 'md', 'mkdir', 'rd', 'rmdir', 'type', 'start', 'cls', 'title', 'color', 'choice', 'timeout', 'where', 'findstr', 'find', 'more', 'sort', 'dir', 'path', 'prompt', 'ver', 'vol', 'mklink', 'attrib', 'tasklist', 'taskkill', 'reg', 'sc', 'net', 'powershell', 'cmd', 'chcp', 'assoc', 'ftype'],
    constants: ['on', 'off', 'nul', 'con'],
    lineComment: ['rem', '::'],
    strings: ['"'],
    numbers: true,
    patterns: [
      { match: '^\\s*:[^\\s:]+', token: 'meta' },
      { match: '^@', token: 'meta' },
      { match: '%[^%\\s]+%|![^!\\s]+!|%%~?[a-zA-Z]|%~?[a-zA-Z0-9]', token: 'variable' },
    ],
  },
];
