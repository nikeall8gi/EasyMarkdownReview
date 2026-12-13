/**
 * Mermaid の遅延読み込みと描画キュー。
 *
 * - Mermaid 本体（数 MB）は図が実際に表示されるときまで読み込まない（起動・メモリを軽く）
 * - 描画は 1 件ずつ直列に処理（CPU 負荷の平準化。Mermaid は同時描画に非対応）
 * - 同じ図は結果をキャッシュ（差分モード切替や再描画で再計算しない）
 * - securityLevel: strict（クリック時のスクリプト実行等を無効化）
 */
import type { Mermaid } from 'mermaid';
import { autoFix, type FixStep } from './fixer';
import { tl } from '../i18n.svelte';

export interface MermaidOptions {
  dark: boolean;
  look: 'classic' | 'neo';
  layout: 'dagre' | 'elk';
  fontFamily: string;
  autoFix: boolean;
}

export interface MermaidRender {
  svg?: string;
  error?: string;
  steps: FixStep[];
  code: string;
}

export const MERMAID_VERSION: string = __MERMAID_VERSION__;

let mermaidPromise: Promise<Mermaid> | null = null;
let initializedKey = '';
const cache = new Map<string, MermaidRender>();
const CACHE_LIMIT = 80;
let queue: Promise<unknown> = Promise.resolve();
let counter = 0;

function optionsKey(o: MermaidOptions) {
  return `${o.dark ? 'd' : 'l'}|${o.look}|${o.layout}|${o.fontFamily}|${o.autoFix ? 1 : 0}`;
}

export function mermaidConfig(o: MermaidOptions) {
  const theme = o.look === 'neo' ? (o.dark ? 'redux-dark-color' : 'redux-color') : o.dark ? 'dark' : 'default';
  return {
    startOnLoad: false,
    securityLevel: 'strict' as const,
    theme: theme as 'default',
    look: o.look,
    layout: o.layout,
    fontFamily: o.fontFamily,
    suppressErrorRendering: true,
    maxTextSize: 500_000,
    maxEdges: 3000,
    deterministicIds: true,
  };
}

async function load(o: MermaidOptions): Promise<Mermaid> {
  if (!mermaidPromise) mermaidPromise = import('mermaid').then((m) => m.default);
  const m = await mermaidPromise;
  const key = optionsKey(o);
  if (initializedKey !== key) {
    m.initialize(mermaidConfig(o));
    initializedKey = key;
  }
  return m;
}

function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}

function cleanupTemp(id: string) {
  document.getElementById(id)?.remove();
  document.getElementById(`d${id}`)?.remove();
}

async function doRender(code: string, o: MermaidOptions): Promise<MermaidRender> {
  const m = await load(o);
  const parse = async (c: string) => {
    try {
      await m.parse(c);
      return null;
    } catch (e) {
      return message(e);
    }
  };
  const fix = o.autoFix
    ? await autoFix(code, parse)
    : await (async () => {
        const e = await parse(code);
        return { ok: e === null, code, steps: [] as FixStep[], error: e ?? undefined };
      })();
  if (!fix.ok) return { error: fix.error ?? tl('構文エラー'), steps: fix.steps, code };
  const id = `emr-mm-${++counter}`;
  try {
    const { svg } = await m.render(id, fix.code);
    return { svg, steps: fix.steps, code: fix.code };
  } catch (e) {
    return { error: message(e), steps: fix.steps, code: fix.code };
  } finally {
    cleanupTemp(id);
  }
}

export function renderMermaid(code: string, o: MermaidOptions): Promise<MermaidRender> {
  const key = `${optionsKey(o)}\u0000${code}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return Promise.resolve(hit);
  }
  const task = queue.then(() => doRender(code, o));
  queue = task.catch(() => undefined);
  return task.then((r) => {
    cache.set(key, r);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
    return r;
  });
}

export function clearMermaidCache() {
  cache.clear();
}
