/**
 * 書き出すファイル（レビュー md・CSV など）の見出しの言語。
 *
 * 書き出しは今の画面の言語で書き、読み戻すときはどの言語で書いたものでも読めるようにする
 * （日本語で書き出した md を英語の画面で取り込む、などができるように）。
 * 画面の別の場所と同じ日本語でも訳を変えたい見出しは「表の見出し：行」のように前置きを付けたキーにし、
 * 日本語では前置きを外して書く。
 */
import en from '../locales/en.json';
import { i18n, tl } from './i18n.svelte';

const CONTEXT = /^[^：]+：/;
/** キーの日本語（前置きを外したもの） */
const ja = (key: string) => (key.startsWith('表の見出し：') ? key.replace(CONTEXT, '') : key);

/** 書き出す見出しを今の言語で */
export function ft(key: string, params?: Record<string, string | number>): string {
  if (i18n.lang === 'ja') return params ? tl(ja(key), params) : ja(key);
  return tl(key, params);
}

/** 読み戻すときに受け付ける書き方（日本語・英語・追加した言語パックの訳） */
export function fileAlts(key: string): string[] {
  const all = [ja(key), (en.messages as Record<string, string>)[key], ...i18n.packs.map((p) => p.messages[key])];
  return [...new Set(all.filter((s): s is string => !!s))];
}

/** 正規表現に入れられるように記号を逃がす */
export const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 見出し（キー）が rec にあればその値（どの言語の見出しでも） */
export function pickByLabel(rec: Record<string, string> | undefined, key: string): string | undefined {
  if (!rec) return undefined;
  for (const a of fileAlts(key)) if (a in rec) return rec[a];
  return undefined;
}
