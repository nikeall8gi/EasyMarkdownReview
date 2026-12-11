/**
 * 外部通信禁止（必須テスト）：フロントエンドのソースコードに、外部へ通信するコードや
 * 外部 URL の読み込みが書かれていないことを静的に検査する。
 *
 * - 通信 API（fetch / XMLHttpRequest / WebSocket / EventSource / sendBeacon / import(URL)）を
 *   使ってよいのはネットワークガード自身（netguard.ts）だけ
 * - 外部ホストの URL は、説明用の文字列・名前空間など読み込みに使われないものだけ許可
 * - index.html・CSS に外部フォント・CDN を書かない
 * - tauri.conf.json の CSP が外部接続を許さない
 */
import { describe, it, expect } from 'vitest';
import indexHtml from '../index.html?raw';
import mainTs from '../src/main.ts?raw';
import installTs from '../src/lib/security/install.ts?raw';
import tauriConf from '../src-tauri/tauri.conf.json';

// src 以下のすべてのソースを文字列として読み込む（ビルド時に Vite が展開する）
const RAW = import.meta.glob('../src/**/*.{ts,svelte,js,css,html}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const SRC_FILES = Object.entries(RAW).map(([p, text]) => ({ path: p.replace(/^\.\.\//, ''), text }));

/** コメントを除いたコード（説明文中の単語で誤検知しないため） */
function stripComments(s: string): string {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** 通信 API を使ってよいファイル（通信を遮断する側） */
const NETWORK_API_ALLOWED = new Set(['src/lib/security/netguard.ts']);

/** 読み込みに使われない外部 URL（名前空間・説明用ダミー） */
const URL_ALLOWED: RegExp[] = [
  /^http:\/\/www\.w3\.org\//, // SVG / XHTML 名前空間
  /^https?:\/\/[a-z0-9.-]*example\.(com|org|net)\b/, // 開発用モック・説明用ダミー
  /^https?:\/\/(ipc|asset|tauri)\.localhost\b/, // アプリ内部
  /^https?:\/\/localhost(:1420)?\b/, // 開発サーバー（開発時のみ）
];

describe('フロントエンドのソースに外部通信コードがない', () => {
  it('対象ファイルを読み込めている', () => {
    expect(SRC_FILES.length).toBeGreaterThan(20);
    expect(SRC_FILES.some((f) => f.path === 'src/lib/security/netguard.ts')).toBe(true);
  });

  const API_PATTERNS: [string, RegExp][] = [
    ['fetch()', /(^|[^\w.$])fetch\s*\(/],
    ['window.fetch / globalThis.fetch', /\b(window|globalThis|self)\.fetch\b/],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['WebSocket', /\bWebSocket\b/],
    ['EventSource', /\bEventSource\b/],
    ['sendBeacon', /\bsendBeacon\b/],
    ['import(URL)', /import\s*\(\s*['"`]https?:/],
    ['RTCPeerConnection', /\bRTCPeerConnection\b/],
    ['navigator.serviceWorker', /\bserviceWorker\b/],
    ['@tauri-apps/plugin-http', /@tauri-apps\/plugin-(http|websocket|upload|updater|shell|opener)/],
  ];

  for (const [label, re] of API_PATTERNS) {
    it(`${label} を使っていない（netguard.ts を除く）`, () => {
      const hits = SRC_FILES.filter((f) => !NETWORK_API_ALLOWED.has(f.path) && re.test(stripComments(f.text))).map((f) => f.path);
      expect(hits).toEqual([]);
    });
  }

  it('外部ホストの URL を読み込みに使っていない', () => {
    const bad: string[] = [];
    for (const f of SRC_FILES) {
      const code = stripComments(f.text);
      for (const m of code.matchAll(/(?:https?|wss?|ftp):\/\/[^\s'"`)<>\\]+/gi)) {
        const url = m[0];
        if (URL_ALLOWED.some((re) => re.test(url))) continue;
        // Git の配布元：読み込みには使わず、Windows の確認画面で許可されたときだけ既定のブラウザーで開く
        if (/lib[\\/]git\.ts$/.test(f.path) && url === 'https://git-scm.com/download/win' && code.includes('api.openExternal(GIT_URL)')) continue;
        bad.push(`${f.path}: ${url}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('CSS に外部フォント・外部画像（url(http...) / @import）がない', () => {
    for (const f of SRC_FILES) {
      const css = f.path.endsWith('.css') ? f.text : (/<style[^>]*>([\s\S]*?)<\/style>/.exec(f.text)?.[1] ?? '');
      expect(css, f.path).not.toMatch(/url\(\s*['"]?\s*(https?:)?\/\//i);
      expect(css, f.path).not.toMatch(/@import\s+(url\()?\s*['"]?\s*(https?:)?\/\//i);
    }
  });

  it('index.html が外部スクリプト・外部スタイル・外部フォントを読み込まない', () => {
    const html = indexHtml;
    expect(html).not.toMatch(/(src|href)\s*=\s*['"]\s*(https?:)?\/\//i);
    expect(html).not.toMatch(/rel\s*=\s*['"](preconnect|dns-prefetch|prefetch|prerender)['"]/i);
  });

  it('ネットワークガードがアプリ起動時に最初に組み込まれる', () => {
    const main = mainTs;
    const firstImport = /^\s*import\s+['"]([^'"]+)['"]/m.exec(main);
    expect(firstImport?.[1]).toBe('./lib/security/install');
    const install = installTs;
    expect(install).toMatch(/installNetGuard\(/);
  });

  it('開発用モック（devmock）は開発ビルドでのみ読み込まれる', () => {
    const importers = SRC_FILES.filter((f) => f.path !== 'src/lib/devmock.ts' && /devmock/.test(stripComments(f.text)));
    expect(importers.map((f) => f.path)).toEqual(['src/lib/api.ts']);
    expect(importers[0].text).toMatch(/if\s*\(\s*import\.meta\.env\.DEV\s*\)\s*\{\s*const \w+ = await import\('\.\/devmock'\)/);
  });

  it('外部リンクは Rust 側の承認コマンド（open_external）経由でのみ開く', () => {
    // devmock.ts は開発時のブラウザ確認用モック（本番ビルドには含まれない。下のテストで検査）
    const opener = SRC_FILES.filter((f) => f.path !== 'src/lib/devmock.ts' && /\bopen_external\b/.test(stripComments(f.text))).map((f) => f.path);
    expect(opener).toEqual(['src/lib/api.ts']);
    // window.open / location 書き換えで外部へ遷移しない
    for (const f of SRC_FILES) {
      if (NETWORK_API_ALLOWED.has(f.path) || f.path === 'src/lib/devmock.ts') continue;
      const code = stripComments(f.text);
      expect(code, f.path).not.toMatch(/\bwindow\.open\s*\(/);
      expect(code, f.path).not.toMatch(/\blocation\.(href|assign|replace)\s*(=|\()/);
    }
  });
});

describe('ビルド設定（tauri.conf.json の CSP）', () => {
  const conf = tauriConf as unknown as { app: { security: { csp: string | Record<string, string>; dangerousDisableAssetCspModification?: boolean } } };
  const csp: string | Record<string, string> = conf.app.security.csp;
  const entries: [string, string][] =
    typeof csp === 'string'
      ? csp
          .split(';')
          .map((d) => d.trim())
          .filter(Boolean)
          .map((d) => [d.split(/\s+/)[0], d.split(/\s+/).slice(1).join(' ')])
      : Object.entries(csp);
  const directives = Object.fromEntries(entries.map(([k, v]) => [k, v.split(/\s+/).filter(Boolean)])) as Record<string, string[]>;

  it('本番の CSP が設定されている（無効化されていない）', () => {
    expect(conf.app.security.dangerousDisableAssetCspModification ?? false).toBe(false);
    expect(Object.keys(directives).length).toBeGreaterThan(5);
  });

  it('connect-src は IPC のみ', () => {
    expect(directives['connect-src']).toEqual(['ipc:', 'http://ipc.localhost']);
  });

  it('どのディレクティブにも外部ホスト・ワイルドカード・http(s): 全許可がない', () => {
    for (const [k, vals] of Object.entries(directives)) {
      for (const v of vals) {
        expect(`${k} ${v}`).not.toMatch(/(^|\s)(\*|https?:|wss?:)$/);
        if (/^https?:\/\//.test(v)) expect(v, `${k} ${v}`).toMatch(/^https?:\/\/(ipc|asset)\.localhost$/);
      }
    }
  });

  it('default-src / object-src / form-action / frame-src が閉じている', () => {
    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['form-action']).toEqual(["'none'"]);
    expect(directives['frame-src']).toEqual(["'none'"]);
  });
});
