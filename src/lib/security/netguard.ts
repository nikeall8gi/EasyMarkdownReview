/**
 * ネットワークガード（WebView 内の外部通信を実行時に遮断する）。
 *
 * CSP（tauri.conf.json）で connect-src / img-src を制限しているのに加えて、
 * fetch / XMLHttpRequest / WebSocket / EventSource / sendBeacon / window.open を差し替え、
 * アプリ内部（IPC・asset プロトコル・同一オリジン）以外への通信を拒否する。
 *
 * 外部へ出る必要がある操作は、Rust 側のコマンド（open_external）で
 * ネイティブ確認ダイアログを経由してのみ行う。
 */

const INTERNAL_HOSTS = new Set(['ipc.localhost', 'asset.localhost', 'tauri.localhost']);
const INTERNAL_PROTOCOLS = new Set(['ipc:', 'asset:', 'tauri:', 'data:', 'blob:', 'about:']);

export interface BlockedRequest {
  url: string;
  api: string;
  at: number;
}

export const blockedRequests: BlockedRequest[] = [];

function currentOrigin(win: Window): string {
  try {
    return win.location.origin;
  } catch {
    return '';
  }
}

/** URL がアプリ内部（外部通信にならない）か判定する */
export function isInternalUrl(raw: string | URL, base?: string, win: Window = window): boolean {
  let u: URL;
  try {
    u = new URL(String(raw), base ?? win.location.href);
  } catch {
    return false;
  }
  if (INTERNAL_PROTOCOLS.has(u.protocol)) return true;
  if ((u.protocol === 'http:' || u.protocol === 'https:') && INTERNAL_HOSTS.has(u.hostname)) return true;
  // 同一オリジン（アプリ自身のリソース。開発時の Vite サーバーを含む）
  const origin = currentOrigin(win);
  return !!origin && origin !== 'null' && u.origin === origin;
}

function record(win: Window, url: string, api: string) {
  const entry = { url: String(url), api, at: Date.now() };
  blockedRequests.push(entry);
  if (blockedRequests.length > 100) blockedRequests.shift();
  try {
    win.dispatchEvent(new CustomEvent('emr-net-blocked', { detail: entry }));
  } catch {
    /* noop */
  }
}

function urlOf(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (input && typeof input === 'object' && 'url' in input) return String((input as { url: string }).url);
  return String(input);
}

const INSTALLED = Symbol.for('emr.netguard.installed');

export function installNetGuard(win: Window & typeof globalThis = window): void {
  const w = win as unknown as Record<symbol, boolean>;
  if (w[INSTALLED]) return;
  w[INSTALLED] = true;

  const origFetch = win.fetch?.bind(win);
  if (origFetch) {
    win.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input);
      if (!isInternalUrl(url, undefined, win)) {
        record(win, url, 'fetch');
        return Promise.reject(new TypeError(`外部通信はブロックされています: ${url}`));
      }
      return origFetch(input, init);
    }) as typeof fetch;
  }

  const XHR = win.XMLHttpRequest;
  if (XHR) {
    const origOpen = XHR.prototype.open;
    XHR.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      if (!isInternalUrl(url, undefined, win)) {
        record(win, String(url), 'XMLHttpRequest');
        throw new DOMException(`外部通信はブロックされています: ${String(url)}`, 'SecurityError');
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (origOpen as any).call(this, method, url, ...rest);
    } as typeof XHR.prototype.open;
  }

  const guardCtor = <T extends abstract new (...args: never[]) => unknown>(name: 'WebSocket' | 'EventSource') => {
    const Orig = (win as unknown as Record<string, T>)[name];
    if (!Orig) return;
    const Guarded = new Proxy(Orig, {
      construct(target, args: unknown[]) {
        const url = String(args[0]);
        if (!isInternalUrl(url, undefined, win)) {
          record(win, url, name);
          throw new DOMException(`外部通信はブロックされています: ${url}`, 'SecurityError');
        }
        return Reflect.construct(target, args) as object;
      },
    });
    Object.defineProperty(win, name, { value: Guarded, configurable: true, writable: true });
  };
  guardCtor('WebSocket');
  guardCtor('EventSource');

  if (win.navigator && typeof win.navigator.sendBeacon === 'function') {
    const origBeacon = win.navigator.sendBeacon.bind(win.navigator);
    Object.defineProperty(win.navigator, 'sendBeacon', {
      configurable: true,
      value: (url: string | URL, data?: BodyInit | null) => {
        if (!isInternalUrl(url, undefined, win)) {
          record(win, String(url), 'sendBeacon');
          return false;
        }
        return origBeacon(url, data);
      },
    });
  }

  const origOpen = win.open?.bind(win);
  win.open = ((url?: string | URL, target?: string, features?: string) => {
    if (url !== undefined && url !== '' && !isInternalUrl(url, undefined, win)) {
      record(win, String(url), 'window.open');
      win.dispatchEvent(new CustomEvent('emr-open-external', { detail: { url: String(url) } }));
      return null;
    }
    return origOpen ? origOpen(url, target, features) : null;
  }) as typeof win.open;
}
