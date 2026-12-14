/**
 * ショートカットの表示の食い違いを防ぐ。
 * - メニュー・ツールバー・右クリックメニューに出しているショートカットは、すべて「使い方 → ショートカット」に載っている
 * - 「使い方 → ショートカット」に載っているキーは、実際にキー操作の処理（App.svelte）で扱っている
 * - ［ヘルプ］→［ショートカット一覧］はショートカットのページを開く
 * （実際に押したときの動作は、開発用プレビューで全件を押して確認している）
 */
import { describe, it, expect } from 'vitest';

const SRC = import.meta.glob('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (name: string) => SRC[`../src/${name}`];

/** 表記をそろえる（"Ctrl + Shift + P" → "ctrl+shift+p"） */
const norm = (s: string) => s.replace(/\s+/g, '').replace(/＋/g, '+').toLowerCase();

/** 使い方のショートカット表（"Ctrl + 1 / 2 / 3" は Ctrl+1・Ctrl+2・Ctrl+3 に展開） */
function helpKeys(): Set<string> {
  const help = src('components/HelpView.svelte');
  const block = help.slice(help.indexOf('const keys'), help.indexOf(']);', help.indexOf('const keys')));
  const out = new Set<string>();
  for (const m of block.matchAll(/\['([^']+)',\s*(?:tl\()?'[^']*'\)?\]/g)) {
    let mods = '';
    for (const alt of m[1].split(' / ')) {
      const k = norm(alt);
      const i = k.lastIndexOf('+');
      if (i > 0) mods = k.slice(0, i + 1);
      out.add(i > 0 ? k : mods + k);
      if (i < 0) out.add(k);
    }
  }
  return out;
}

/** 画面に出しているショートカット（メニューの shortcut: と、ボタンの title の「(…)」） */
function shownKeys(): { where: string; key: string }[] {
  const out: { where: string; key: string }[] = [];
  for (const [path, s] of Object.entries(SRC)) {
    for (const m of s.matchAll(/shortcut:\s*'([^']+)'/g)) out.push({ where: path, key: m[1] });
    for (const m of s.matchAll(/title=(?:"|\{tl\(')[^"']*\((Ctrl|Alt|Shift|F\d)[^)]*\)["']/g)) {
      const k = /\(((?:Ctrl|Alt|Shift|F\d)[^)]*)\)["']$/.exec(m[0])?.[1];
      if (k) for (const part of k.split(/\s*\/\s*/)) out.push({ where: path, key: part });
    }
  }
  return out;
}

describe('ショートカットの表示', () => {
  const help = helpKeys();

  it('メニュー・ツールバー・右クリックメニューのショートカットは、すべて使い方の一覧に載っている', () => {
    // 一覧にない操作（Windows・ツリーで共通のもの）
    // 読み取れていること（表記を変えたときにテストが空振りしないように）
    expect(help.size).toBeGreaterThan(40);
    expect(shownKeys().length).toBeGreaterThan(60);
    expect(help.has('ctrl+shift+f2')).toBe(true);
    expect(help.has('ctrl+3')).toBe(true);
    const common = new Set(['ctrl+c', 'ctrl+x', 'ctrl+v', 'ctrl+z', 'ctrl+y', 'ctrl+a', 'alt+f4', 'enter', 'esc']);
    const missing = shownKeys()
      .filter(({ key }) => !common.has(norm(key)) && !help.has(norm(key)))
      .map(({ where, key }) => `${where.replace('../src/', '')}: ${key}`);
    expect([...new Set(missing)]).toEqual([]);
  });

  it('使い方の一覧に載せたキーは、キー操作の処理で扱っている', () => {
    const app = src('App.svelte');
    const handler = app.slice(app.indexOf('function onKeyDown'), app.indexOf('function onWheel'));
    // キー名（Ctrl などを除いた最後の部分）が処理の中に出てくること
    const keyName: Record<string, string> = { '↓': 'ArrowDown', '↑': 'ArrowUp', '→': 'ArrowRight', '←': 'ArrowLeft', home: 'Home', end: 'End', enter: 'Enter', tab: 'Tab', ',': "','", '=': 'zoomDelta', '-': 'zoomDelta', '0': 'zoomDelta', 'ホイール': 'onWheel' };
    const notHandled: string[] = [];
    for (const k of help) {
      // フォルダ比較の一覧の中だけで使うキー
      if (k === 'backspace') {
        if (!src('components/FolderCompareView.svelte').includes("case 'Backspace':")) notHandled.push(k);
        continue;
      }
      // コメント一覧の中だけで使うキー
      if (k === 'ctrl+a' || k === 'delete') {
        const panel = src('components/CommentsPanel.svelte');
        if (!panel.includes(k === 'delete' ? "k === 'Delete'" : "k.toLowerCase() === 'a'")) notHandled.push(k);
        continue;
      }
      const last = k.slice(k.lastIndexOf('+') + 1);
      const name = keyName[last] ?? (last.length === 1 ? `'${last}'` : last.toUpperCase());
      const hay = name === 'onWheel' ? app : handler;
      const found = name.startsWith("'") ? hay.toLowerCase().includes(name) || new RegExp(`\\[[a-z]*${last}[a-z]*\\]`, 'i').test(hay) : hay.includes(name);
      if (!found) notHandled.push(k);
    }
    expect(notHandled).toEqual([]);
  });

  it('［ヘルプ］→［ショートカット一覧］はショートカットのページを開く', () => {
    expect(src('components/MenuBar.svelte')).toContain("openHelp('keys')");
    const app = src('App.svelte');
    expect(app).toMatch(/openHelp:\s*\(tab = 'start'\)\s*=>\s*\{\s*helpTab = tab;/);
    expect(app).toContain('initialTab={helpTab}');
    expect(src('components/HelpView.svelte')).toContain("{ id: 'keys', label: tl('ショートカット') }");
  });

  it('編集メニューのブックマーク・行内差異は、下にプレビュー差分を開いていても使える', () => {
    const menu = src('components/MenuBar.svelte');
    expect(menu).not.toMatch(/isText = \$derived\(t\?\.kind === 'compare' && t\.view === 'text'/);
  });
});
