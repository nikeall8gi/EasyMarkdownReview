/**
 * 画面の言語の切り替え。
 *
 * 文言のキーは日本語の原文そのもの（例：tl('保存')）。日本語のときは原文をそのまま出し、
 * ほかの言語では言語パックの messages から訳を引く。訳が無い文言は英語、英語にも無ければ日本語で出す。
 * 差し込みは {名前}（例：tl('{n} 件', { n })）。
 *
 * 言語パックは JSON（{ code, name, messages }）。英語は同梱し、ほかの言語は
 * %LOCALAPPDATA%\EasyMarkdownReview\languages に置いた JSON を読み込む。
 */
import en from '../locales/en.json';

export interface LangPack {
  /** 言語の記号（ja・en・fr など） */
  code: string;
  /** 一覧に出す名前（その言語での名前。例：English・Français） */
  name: string;
  messages: Record<string, string>;
  /** PC に追加した言語パックか（同梱のものは false） */
  added?: boolean;
}

export const BUILTIN_PACKS: LangPack[] = [
  { code: 'ja', name: '日本語', messages: {} },
  { code: 'en', name: 'English', messages: en.messages as Record<string, string> },
];

type Params = Record<string, string | number | null | undefined>;

class I18n {
  /** 今の言語の記号 */
  lang = $state('ja');
  /** 選べる言語（同梱＋追加した言語パック） */
  packs = $state<LangPack[]>(BUILTIN_PACKS);
  current = $derived(this.packs.find((p) => p.code === this.lang));
  /** Rust から届く文言を訳すための型（差し込みのある訳だけ） */
  patterns = $derived(buildPatterns(this.lang === 'ja' ? {} : { ...en.messages, ...(this.current?.messages ?? {}) }));
}

export const i18n = new I18n();

/** 言語の記号を正規化する（無い言語は日本語） */
export function normalizeLang(code: unknown, packs: LangPack[] = i18n.packs): string {
  if (typeof code !== 'string') return 'ja';
  return packs.some((p) => p.code === code) ? code : 'ja';
}

/** 文言を今の言語に訳す */
export function tl(key: string, params?: Params): string {
  const lang = i18n.lang;
  let msg = key;
  if (lang !== 'ja') msg = i18n.current?.messages[key] || (en.messages as Record<string, string>)[key] || key;
  return params ? fill(msg, params) : msg;
}

/**
 * 訳す文言の印（その場では訳さず、原文をそのまま返す）。
 * 起動時に一度だけ作る定数の文言に付け、表示するときに tl(値) で訳す。scripts/i18n-keys.mjs が拾う
 */
export const tk = (key: string): string => key;

/** {名前} を値に置き換える */
export function fill(msg: string, params: Params): string {
  return msg.replace(/\{([\w$]+)\}/g, (all, k: string) => (k in params ? String(params[k] ?? '') : all));
}

interface Pattern {
  re: RegExp;
  names: string[];
  to: string;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 差し込みのある訳を、Rust の文言に当てはめる型にする */
function buildPatterns(messages: Record<string, string>): Pattern[] {
  const out: Pattern[] = [];
  for (const [key, to] of Object.entries(messages)) {
    if (!to || !/\{[\w$]+\}/.test(key)) continue;
    const names: string[] = [];
    const body = key
      .split(/(\{[\w$]+\})/)
      .map((part) => {
        const m = /^\{([\w$]+)\}$/.exec(part);
        if (!m) return escapeRe(part);
        names.push(m[1]);
        return '([\\s\\S]*?)';
      })
      .join('');
    out.push({ re: new RegExp(`^${body}$`), names, to });
  }
  // 固定の部分が長いものほど先に当てる
  return out.sort((a, b) => b.re.source.length - a.re.source.length);
}

/**
 * Rust など外から届いた日本語の文言を訳す（エラー・進み具合）。
 * そのまま一致する訳 → 差し込みのある訳の順に探し、差し込まれた部分も訳す。
 */
export function trMessage(text: string, depth = 0): string {
  if (i18n.lang === 'ja' || !text || depth > 3) return text;
  const direct = i18n.current?.messages[text] || (en.messages as Record<string, string>)[text];
  if (direct) return direct;
  for (const p of i18n.patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    const params: Params = {};
    p.names.forEach((n, i) => (params[n] = trMessage(m[i + 1], depth + 1)));
    return fill(p.to, params);
  }
  // 「文言：詳しい理由」の形は、前と後ろを別々に訳す
  const cut = text.search(/[：:]\s?/);
  if (cut > 0) {
    const head = text.slice(0, cut);
    const sep = text.slice(cut).match(/^[：:]\s?/)![0];
    const headT = trMessage(head, depth + 1);
    if (headT !== head) return `${headT}: ${trMessage(text.slice(cut + sep.length), depth + 1)}`;
  }
  return text;
}

/** 設定の言語から実際の言語を決める（空・無い言語なら Windows の言語に合わせ、日本語以外は英語） */
export function resolveLang(setting: string): string {
  if (setting && i18n.packs.some((p) => p.code === setting)) return setting;
  const nav = (typeof navigator !== 'undefined' ? navigator.language : 'ja').toLowerCase();
  if (nav.startsWith('ja')) return 'ja';
  const hit = i18n.packs.find((p) => p.code.toLowerCase() === nav) ?? i18n.packs.find((p) => p.code.toLowerCase().split('-')[0] === nav.split('-')[0]);
  return hit?.code ?? 'en';
}

/** 言語を切り替える（画面の lang 属性も合わせる） */
export function setLang(code: string) {
  i18n.lang = normalizeLang(code);
  if (typeof document !== 'undefined') document.documentElement.lang = i18n.lang;
}

/** 追加した言語パックを読み込んで一覧に入れる（壊れた JSON は飛ばす） */
export function setAddedPacks(list: unknown[]) {
  const added: LangPack[] = [];
  for (const raw of list) {
    const p = parsePack(raw);
    if (p && !BUILTIN_PACKS.some((b) => b.code === p.code) && !added.some((a) => a.code === p.code)) added.push({ ...p, added: true });
  }
  i18n.packs = [...BUILTIN_PACKS, ...added];
  if (!i18n.packs.some((p) => p.code === i18n.lang)) setLang('ja');
}

/** 言語パックの JSON を確かめる（code・name・messages が揃っていること） */
export function parsePack(raw: unknown): LangPack | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.code !== 'string' || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(o.code)) return null;
  if (typeof o.name !== 'string' || !o.name.trim()) return null;
  if (!o.messages || typeof o.messages !== 'object') return null;
  const messages: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.messages as Record<string, unknown>)) if (typeof v === 'string' && v) messages[k] = v;
  return { code: o.code, name: o.name.trim().slice(0, 40), messages };
}

/** 新しい言語パックのひな形（英語の訳を入れておき、書き換えてもらう） */
export function packTemplate(): string {
  const body = { code: 'xx', name: 'Language name', messages: en.messages };
  return JSON.stringify(body, null, 2) + '\n';
}
