/**
 * ファイル名から、テキスト（コード）表示の色分けを選ぶ。
 *
 * 1. 設定の「拡張子の割り当て」（syntaxMap）で言語を指定していればそれ
 * 2. あとから足した言語の定義（%LOCALAPPDATA%\EasyMarkdownReview\syntax\*.json）と内蔵の定義（bat）
 * 3. Markdown は軽量の mdmode
 * 4. CodeMirror 公式の言語セット（@codemirror/language-data。140 以上の言語。使う言語だけ読み込む。すべてアプリに同梱し、通信しない）
 */
import type { Extension } from '@codemirror/state';
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { tags as t } from '@lezer/highlight';
import { api } from '../api';
import { docFileName, isMarkdownName } from '../fileFilter';
import { mdHighlight, mdLanguage } from './mdmode';
import { BUILTIN_DEFS, buildUserLang, parseUserLang, type UserLang } from './userLang';

/** 割り当てで「色分けしない」を表す名前 */
export const PLAIN_NAMES = ['なし', 'none', 'text', 'plain'];

export interface UserLangLoad {
  langs: UserLang[];
  errors: { file: string; message: string }[];
}

const builtins: UserLang[] = BUILTIN_DEFS.map((d) => buildUserLang(d));
let userLoad: Promise<UserLangLoad> | null = null;
const resolved = new Map<string, Promise<Extension>>();

/** 言語の定義フォルダを読む（一度読んだら覚えておく。force で読み直す） */
export function loadUserLangs(force = false): Promise<UserLangLoad> {
  if (force || !userLoad) {
    resolved.clear();
    userLoad = api
      .userLanguages()
      .catch(() => [])
      .then((files) => {
        const out: UserLangLoad = { langs: [], errors: [] };
        for (const f of files) {
          try {
            out.langs.push(parseUserLang(f.text, f.file));
          } catch (e) {
            out.errors.push({ file: f.file, message: (e as Error).message });
          }
        }
        return out;
      });
  }
  return userLoad;
}

/** 割り当てで選べる言語の名前（あとから足したもの・内蔵・公式の言語セット） */
export async function languageNames(): Promise<string[]> {
  const { langs } = await loadUserLangs();
  const names = [...langs.map((l) => l.name), ...builtins.map((l) => l.name), 'Markdown', ...languages.map((l) => l.name)];
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

const baseName = docFileName;

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

async function byName(want: string, own: UserLang[]): Promise<Extension | null> {
  const w = want.trim().toLowerCase();
  if (PLAIN_NAMES.includes(w)) return [];
  if (w === 'markdown' || w === 'md') return mdLanguage;
  const u = own.find((l) => l.name.toLowerCase() === w);
  if (u) return u.language;
  const d = LanguageDescription.matchLanguageName(languages, want, true);
  return d ? await d.load() : null;
}

async function resolve(fileName: string, map: Record<string, string>): Promise<Extension> {
  const name = baseName(fileName);
  const lower = name.toLowerCase();
  const ext = extOf(name);
  const { langs } = await loadUserLangs();
  const own = [...langs, ...builtins];
  const want = map[lower] ?? (ext ? map[ext] : undefined);
  if (want) {
    const hit = await byName(want, own).catch(() => null);
    if (hit) return hit;
  }
  const u = own.find((l) => l.filenames.includes(lower)) ?? (ext ? own.find((l) => l.extensions.includes(ext)) : undefined);
  if (u) return u.language;
  if (isMarkdownName(name)) return mdLanguage;
  const d = LanguageDescription.matchFilename(languages, name);
  if (!d) return [];
  try {
    return await d.load();
  } catch {
    return [];
  }
}

/** ファイル名に合う言語（読み込みは非同期。同じ名前と割り当ては覚えておく） */
export function languageFor(fileName: string, map: Record<string, string> = {}): Promise<Extension> {
  const key = baseName(fileName).toLowerCase() + '\n' + JSON.stringify(map);
  let p = resolved.get(key);
  if (!p) {
    p = resolve(fileName, map);
    resolved.set(key, p);
  }
  return p;
}

/** 読み込みを待たずに使える最初の言語（Markdown だけはすぐ決まる。割り当てで変えていれば空） */
export function initialLanguage(fileName: string, map: Record<string, string> = {}): Extension {
  const name = baseName(fileName);
  const ext = extOf(name);
  return isMarkdownName(name) && !map[name.toLowerCase()] && !map[ext] ? mdLanguage : [];
}

/** コードの色。キーワードは青。色は fluent.css の --syn-* で、明るい・暗いテーマに合わせる */
export const codeHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.self], color: 'var(--syn-keyword)' },
    { tag: [t.atom, t.bool, t.null], color: 'var(--syn-keyword)' },
    { tag: [t.typeName, t.className, t.namespace], color: 'var(--syn-type)' },
    { tag: [t.string, t.special(t.string), t.character, t.regexp], color: 'var(--syn-string)' },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--syn-comment)', fontStyle: 'italic' },
    { tag: [t.number, t.integer, t.float], color: 'var(--syn-number)' },
    { tag: [t.standard(t.variableName), t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syn-func)' },
    { tag: [t.special(t.variableName), t.local(t.variableName)], color: 'var(--syn-var)' },
    { tag: [t.meta, t.processingInstruction, t.annotation, t.labelName], color: 'var(--syn-meta)' },
    { tag: [t.tagName, t.angleBracket], color: 'var(--syn-tag)' },
    { tag: t.attributeName, color: 'var(--syn-attr)' },
    { tag: t.invalid, color: 'var(--chg)' },
  ]),
);

/** 色分けを出すときの見た目（Markdown は見出しなどの色、ほかはコードの色） */
export function highlightFor(on: boolean, lang: Extension): Extension {
  if (!on) return [];
  return lang === mdLanguage ? mdHighlight : codeHighlight;
}
