/**
 * 外部通信禁止（必須テスト）：WebView 内のネットワークガード。
 * 外部 URL への fetch / XHR / WebSocket / EventSource / sendBeacon / window.open が遮断され、
 * アプリ内部（IPC・asset・同一オリジン）への通信だけが通ることを確認する。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';
import { installNetGuard, isInternalUrl, blockedRequests } from '../src/lib/security/netguard';

type Win = Window & typeof globalThis;

function makeWindow() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://tauri.localhost/index.html' });
  const win = dom.window as unknown as Win;
  const calls = { fetch: [] as string[], ws: [] as string[], es: [] as string[], beacon: [] as string[], open: [] as string[], xhr: [] as string[] };
  win.fetch = vi.fn(async (input: RequestInfo | URL) => {
    calls.fetch.push(String(input instanceof URL ? input.href : typeof input === 'string' ? input : input.url));
    return new Response('ok');
  }) as unknown as typeof fetch;
  class FakeWS {
    constructor(public url: string) {
      calls.ws.push(url);
    }
  }
  class FakeES {
    constructor(public url: string) {
      calls.es.push(url);
    }
  }
  Object.defineProperty(win, 'WebSocket', { value: FakeWS, configurable: true, writable: true });
  Object.defineProperty(win, 'EventSource', { value: FakeES, configurable: true, writable: true });
  Object.defineProperty(win.navigator, 'sendBeacon', {
    configurable: true,
    value: (url: string) => {
      calls.beacon.push(String(url));
      return true;
    },
  });
  win.open = ((url?: string) => {
    calls.open.push(String(url));
    return null;
  }) as typeof win.open;
  const origOpen = win.XMLHttpRequest.prototype.open;
  win.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL) {
    calls.xhr.push(String(url));
    return origOpen.call(this, method, url, true);
  } as typeof origOpen;
  installNetGuard(win);
  return { win, calls };
}

const EXTERNAL = [
  'https://example.com/a.png',
  'http://example.com/',
  '//evil.example/track',
  'https://ipc.localhost.evil.example/',
  'http://localhost:8080/api',
  'https://127.0.0.1/',
  'http://[::1]:3000/',
  'ws://evil.example/socket',
  'wss://evil.example/socket',
  'ftp://evil.example/file',
];

const INTERNAL = [
  'ipc://localhost/plugin%3Adialog%7Copen',
  'http://ipc.localhost/read_text_file',
  'http://asset.localhost/C%3A%2FDocs%2Fa.png',
  'asset://localhost/C%3A/a.png',
  'data:image/png;base64,AAAA',
  'blob:http://tauri.localhost/1234',
  '/assets/index.js',
  'http://tauri.localhost/assets/x.js',
];

describe('isInternalUrl', () => {
  const { win } = makeWindow();
  it.each(EXTERNAL)('外部: %s', (u) => expect(isInternalUrl(u, undefined, win)).toBe(false));
  it.each(INTERNAL)('内部: %s', (u) => expect(isInternalUrl(u, undefined, win)).toBe(true));
  it('解釈できない URL は外部扱い（通さない）', () => {
    expect(isInternalUrl('http://', undefined, win)).toBe(false);
  });
});

describe('installNetGuard', () => {
  let env: ReturnType<typeof makeWindow>;
  beforeEach(() => {
    env = makeWindow();
  });

  it('外部への fetch を遮断し、元の fetch を呼ばない', async () => {
    for (const u of EXTERNAL.filter((x) => !x.startsWith('ws'))) {
      await expect(env.win.fetch(u)).rejects.toThrow(/ブロック/);
    }
    await expect(env.win.fetch(new URL('https://example.com/x'))).rejects.toThrow();
    await expect(env.win.fetch(new Request('https://example.com/req'))).rejects.toThrow();
    expect(env.calls.fetch).toEqual([]);
  });

  it('内部（IPC・asset・同一オリジン）への fetch は通す', async () => {
    await env.win.fetch('http://ipc.localhost/cmd');
    await env.win.fetch('/assets/a.js');
    expect(env.calls.fetch).toHaveLength(2);
  });

  it('外部への XMLHttpRequest を遮断する', () => {
    const x = new env.win.XMLHttpRequest();
    expect(() => x.open('GET', 'https://example.com/data')).toThrow();
    expect(env.calls.xhr).toEqual([]);
    const ok = new env.win.XMLHttpRequest();
    ok.open('GET', 'http://ipc.localhost/cmd');
    expect(env.calls.xhr).toEqual(['http://ipc.localhost/cmd']);
  });

  it('外部への WebSocket / EventSource を遮断する', () => {
    expect(() => new env.win.WebSocket('wss://evil.example/s')).toThrow();
    expect(() => new env.win.EventSource('https://evil.example/stream')).toThrow();
    expect(env.calls.ws).toEqual([]);
    expect(env.calls.es).toEqual([]);
  });

  it('外部への sendBeacon を遮断する', () => {
    expect(env.win.navigator.sendBeacon('https://evil.example/collect', 'secret')).toBe(false);
    expect(env.calls.beacon).toEqual([]);
  });

  it('window.open で外部を直接開かず、承認フロー（emr-open-external）へ回す', () => {
    const seen: string[] = [];
    env.win.addEventListener('emr-open-external', (e) => seen.push((e as CustomEvent<{ url: string }>).detail.url));
    expect(env.win.open('https://example.com/', '_blank')).toBeNull();
    expect(env.calls.open).toEqual([]);
    expect(seen).toEqual(['https://example.com/']);
  });

  it('遮断した通信を記録し、emr-net-blocked を通知する', async () => {
    const before = blockedRequests.length;
    const seen: string[] = [];
    env.win.addEventListener('emr-net-blocked', (e) => seen.push((e as CustomEvent<{ api: string }>).detail.api));
    await env.win.fetch('https://example.com/').catch(() => {});
    expect(seen).toEqual(['fetch']);
    expect(blockedRequests.length).toBeGreaterThan(before);
    expect(blockedRequests.at(-1)?.url).toBe('https://example.com/');
  });

  it('二重に組み込んでも元の関数へ抜け道ができない', async () => {
    installNetGuard(env.win);
    await expect(env.win.fetch('https://example.com/')).rejects.toThrow();
    expect(env.calls.fetch).toEqual([]);
  });
});
