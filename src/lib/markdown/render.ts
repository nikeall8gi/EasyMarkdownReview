/**
 * Markdown → HTML（ブロック単位）。
 *
 * - 各ブロック要素に元の行番号 data-ls / data-le を付与（コメントの位置特定・差分の対応付けに使用）
 * - Mermaid コードブロックは後から遅延描画するためプレースホルダにする
 * - 外部画像は読み込まずプレースホルダに置換（外部通信禁止）
 * - DOMPurify でスクリプト・イベントハンドラ・style 属性などを除去
 */
import markdownIt, { type MarkdownIt, type Token } from 'markdown-it';
import DOMPurify from 'dompurify';
import { tl } from '../i18n.svelte';


export interface Heading {
  level: number;
  text: string;
  id: string;
  line: number;
}

export interface MdBlock {
  index: number;
  type: string;
  lineStart: number;
  lineEnd: number;
  source: string;
  /** 差分の同一判定キー */
  key: string;
  mermaid: string | null;
  el: HTMLElement;
}

export interface RenderOptions {
  /** 相対パス画像の解決（ローカルファイル → asset URL） */
  resolveImage?: (src: string) => string | null;
  breaks?: boolean;
  idPrefix?: string;
}

export interface RenderedDoc {
  blocks: MdBlock[];
  headings: Heading[];
}

interface Env {
  headings: Heading[];
  opts: RenderOptions;
  /** この描画でアプリが解決した画像の URL（asset）。文書に直接書かれた asset の URL と区別する */
  resolved?: Set<string>;
}

/** http(s)・プロトコル相対など、外部通信になる URL */
export function isExternalUrl(src: string): boolean {
  return /^\s*(https?:|ftp:|wss?:)?\/\//i.test(src) || /^\s*(https?|ftp|wss?):/i.test(src);
}

/** WebView 内で読み込んでよいリソース URL（asset / data / blob のみ） */
export function isLocalResourceUrl(src: string): boolean {
  return /^\s*(asset:|http:\/\/asset\.localhost\/|https:\/\/asset\.localhost\/|data:image\/|blob:)/i.test(src);
}

/**
 * asset プロトコルの URL（PC の中のファイルを WebView で開く）。
 * 文書に直接書かれたものは通さない：Tauri はパスを戻して存在を確かめるため、
 * http://asset.localhost/%5C%5Chost%5C… と書かれると、許可範囲を調べる前にほかのサーバーへつながる
 */
function isAssetUrl(src: string): boolean {
  return /^\s*(asset:|https?:\/\/asset\.localhost(?:[/:?#\\]|$))/i.test(src);
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const mdCache = new Map<string, MarkdownIt>();

function getMd(breaks: boolean): MarkdownIt {
  const cacheKey = breaks ? 'b' : 'n';
  const cached = mdCache.get(cacheKey);
  if (cached) return cached;
  const md = markdownIt({ html: true, linkify: false, typographer: false, breaks });

  // 行番号を付与
  md.core.ruler.push('emr_lines', (state) => {
    for (const t of state.tokens) {
      if (t.map && t.nesting >= 0 && t.type !== 'inline') {
        t.attrSet('data-ls', String(t.map[0] + 1));
        t.attrSet('data-le', String(Math.max(t.map[0] + 1, t.map[1])));
      }
    }
    return true;
  });

  // 見出しに ID（目次・ジャンプ用）
  md.core.ruler.push('emr_headings', (state) => {
    const env = state.env as unknown as Env;
    let n = 0;
    state.tokens.forEach((t, i) => {
      if (t.type === 'heading_open') {
        const id = `h${env.opts?.idPrefix ?? ''}-${n++}`;
        t.attrSet('id', id);
        const inline = state.tokens[i + 1];
        env.headings?.push({ level: Number(t.tag.slice(1)), text: inline?.content ?? '', id, line: (t.map?.[0] ?? 0) + 1 });
      }
    });
    return true;
  });

  // タスクリスト（[ ] / [x]）
  md.core.ruler.push('emr_tasks', (state) => {
    const toks = state.tokens;
    for (let i = 2; i < toks.length; i++) {
      const t = toks[i];
      if (t.type !== 'inline' || toks[i - 1].type !== 'paragraph_open' || toks[i - 2].type !== 'list_item_open') continue;
      const first = t.children?.[0];
      const m = first && first.type === 'text' ? /^\[([ xX])\]\s+/.exec(first.content) : null;
      if (!m || !first) continue;
      first.content = first.content.slice(m[0].length);
      const box = new state.Token('html_inline', '', 0);
      box.content = `<span class="task-box${m[1] === ' ' ? '' : ' done'}" aria-hidden="true"></span>`;
      t.children!.unshift(box);
      toks[i - 2].attrJoin('class', 'task-item');
    }
    return true;
  });

  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, slf) => {
    const t = tokens[idx];
    const lang = t.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (lang === 'mermaid') {
      return `<div class="mermaid-block"${slf.renderAttrs(t)}><pre class="mermaid-src">${escapeHtml(t.content)}</pre></div>\n`;
    }
    // markdown-it 既定の fence は属性を <code> 側に付けるため、行番号を外側の <pre> に移す
    // （<pre> に data-ls が無いとブロックとして認識されず、プレビュー・差分から欠落する）
    const ls = t.attrGet('data-ls');
    const le = t.attrGet('data-le');
    const html = defaultFence(tokens, idx, options, env, slf).replace(/ data-l[se]="\d+"/g, '');
    return ls ? html.replace(/^<pre/, `<pre data-ls="${ls}" data-le="${le}"`) : html;
  };

  md.renderer.rules.html_block = (tokens, idx, _o, _e, slf) => {
    const t = tokens[idx];
    return `<div class="html-block"${slf.renderAttrs(t)}>${t.content}</div>\n`;
  };

  md.renderer.rules.image = (tokens, idx, options, env, slf) => {
    const t = tokens[idx];
    const src = String(t.attrGet('src') ?? '');
    const alt = slf.renderInlineAsText(t.children ?? [], options, env);
    if (isExternalUrl(src)) {
      return tl('<span class="ext-blocked" data-url="{escapeHtml}" title="外部画像は読み込みません（外部通信禁止）">外部画像（非表示）: {escapeHtml2}</span>', { escapeHtml: escapeHtml(src), escapeHtml2: escapeHtml(alt || src) });
    }
    const resolved = /^data:image\//i.test(src) ? src : ((env as unknown as Env).opts?.resolveImage?.(src) ?? null);
    if (!resolved) {
      return tl('<span class="ext-blocked" data-url="{escapeHtml}">画像を表示できません: {escapeHtml2}</span>', { escapeHtml: escapeHtml(src), escapeHtml2: escapeHtml(alt || src) });
    }
    if (resolved !== src) (env as unknown as Env).resolved?.add(resolved);
    t.attrSet('src', resolved);
    t.attrSet('alt', alt);
    t.attrSet('loading', 'lazy');
    t.attrSet('decoding', 'async');
    return slf.renderToken(tokens, idx, options);
  };

  md.renderer.rules.link_open = (tokens, idx, options, _env, slf) => {
    const t = tokens[idx];
    const href = String(t.attrGet('href') ?? '');
    t.attrSet('data-href', href);
    return slf.renderToken(tokens, idx, options);
  };

  mdCache.set(cacheKey, md);
  return md;
}

// --------------------------------------------------------------------------
// サニタイズ
// --------------------------------------------------------------------------

let currentResolve: RenderOptions['resolveImage'] | undefined;
let currentResolved: ReadonlySet<string> | undefined;
let hooksInstalled = false;

const FORBID_TAGS = ['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'textarea', 'select', 'option', 'link', 'meta', 'base', 'noscript', 'template', 'portal'];

function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const el = node as Element;
    if (!el.getAttribute) return;
    el.removeAttribute('srcset');
    el.removeAttribute('ping');
    if (el.tagName === 'A') {
      el.removeAttribute('target');
      el.setAttribute('rel', 'noopener noreferrer');
      return;
    }
    for (const attr of ['src', 'poster', 'background', 'href', 'xlink:href', 'data']) {
      const v = el.getAttribute(attr);
      if (v === null) continue;
      // asset の URL は、この描画でアプリが解決したものだけを通す
      if (isAssetUrl(v) ? currentResolved?.has(v) : isLocalResourceUrl(v)) continue;
      if (attr === 'href' && v.startsWith('#')) continue;
      // 生 HTML の相対パス画像はローカルファイルとして解決
      if (attr === 'src' && el.tagName === 'IMG' && !isExternalUrl(v) && !/^[a-z]+:/i.test(v) && currentResolve) {
        const r = currentResolve(v);
        if (r) {
          el.setAttribute('src', r);
          continue;
        }
      }
      el.removeAttribute(attr);
      el.setAttribute('data-blocked-src', v);
      el.classList.add('ext-blocked-media');
    }
  });
}

export function sanitize(html: string, resolveImage?: RenderOptions['resolveImage'], resolved?: ReadonlySet<string>): string {
  installHooks();
  currentResolve = resolveImage;
  currentResolved = resolved;
  try {
    return DOMPurify.sanitize(html, {
      FORBID_TAGS,
      FORBID_ATTR: ['style', 'srcset', 'ping', 'formaction', 'action'],
      ADD_ATTR: ['data-ls', 'data-le', 'data-url', 'data-href', 'loading', 'decoding'],
      ALLOW_DATA_ATTR: true,
      ALLOW_UNKNOWN_PROTOCOLS: false,
    }) as unknown as string;
  } finally {
    currentResolve = undefined;
    currentResolved = undefined;
  }
}

function normalizeKey(type: string, source: string): string {
  return `${type}\u0000${source
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .trim()}`;
}

function blockType(t: Token): string {
  if (t.type.endsWith('_open')) return t.type.slice(0, -5);
  if (t.type === 'fence') {
    const lang = t.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    return lang === 'mermaid' ? 'mermaid' : 'code';
  }
  return t.type;
}

/** Markdown をブロック単位の DOM 要素に変換する */
export function renderDoc(src: string, opts: RenderOptions = {}): RenderedDoc {
  const md = getMd(!!opts.breaks);
  const env: Env & Record<string | symbol, unknown> = { headings: [], opts, resolved: new Set() };
  const tokens = md.parse(src, env);
  const html = md.renderer.render(tokens, md.options, env);
  const clean = sanitize(html, opts.resolveImage, env.resolved);
  const tpl = document.createElement('template');
  tpl.innerHTML = clean;
  const byLine = new Map<string, HTMLElement>();
  for (const child of Array.from(tpl.content.children)) {
    const ls = child.getAttribute('data-ls');
    if (ls && !byLine.has(ls)) byLine.set(ls, child as HTMLElement);
  }

  const lines = src.split(/\r?\n/);
  const blocks: MdBlock[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.level !== 0 || t.nesting === -1) continue;
    let j = i;
    if (t.nesting === 1) {
      let depth = 0;
      for (j = i; j < tokens.length; j++) {
        depth += tokens[j].nesting;
        if (depth === 0) break;
      }
    }
    const map = t.map ?? [0, 0];
    const type = blockType(t);
    const source = lines.slice(map[0], map[1]).join('\n');
    const el = byLine.get(String(map[0] + 1));
    if (el) {
      blocks.push({
        index: blocks.length,
        type,
        lineStart: map[0] + 1,
        lineEnd: Math.max(map[0] + 1, map[1]),
        source,
        key: normalizeKey(type === 'mermaid' || type === 'code' ? type : type, source),
        mermaid: type === 'mermaid' ? t.content : null,
        el,
      });
    }
    i = j;
  }
  return { blocks, headings: env.headings };
}
