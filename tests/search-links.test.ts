import { describe, expect, it } from 'vitest';
// @ts-ignore 型定義（@types/node）を入れずに、テストでだけ Node の fs を使う
import { readFileSync } from 'node:fs';
import { anchorsOf, checkLinks, extractLinks, headingSlug, isExternal, type LinkIO } from '../src/lib/linkCheck';
import { resolveLocalPath } from '../src/lib/api';
import { notationCommentBody } from '../src/lib/notation';
import { searchRegex, searchSample, searchSummary, searchText } from '../src/lib/searchSample';
import { defaultSettings, mergeSettings } from '../src/lib/settings';

const DOC = [
  '# リンクの確認',
  '',
  '## 1. 概要',
  '',
  '- [README](README.md) と [要件](./要件定義書.md#1-目的)',
  '- [ない文書](なし.md) と ![図](images/zu.png "題")',
  '- [見出し](#1-概要) と [ない見出し](#存在しない)',
  '- [外部](https://example.com) と `[コード](x.md)` と [メール](mailto:a@example.com)',
  '- [<空白 入り>](<空白 入り.md>)',
  '',
  '[ref]: ../v9/old.md',
  '[^1]: 脚注は除く',
  '<img src="logo.png" alt="">',
  '<a name="手動の目印"></a>[目印へ](#手動の目印)',
  '',
  '```',
  '[フェンス](z.md)',
  '```',
].join('\n');

describe('リンクと画像の切れ', () => {
  it('リンク・画像・参照・HTML の場所を集める（コードと脚注は除く）', () => {
    const t = extractLinks(DOC).map((l) => l.target);
    expect(t).toEqual(['README.md', './要件定義書.md#1-目的', 'なし.md', 'images/zu.png', '#1-概要', '#存在しない', 'https://example.com', 'mailto:a@example.com', '空白 入り.md', '../v9/old.md', 'logo.png', '#手動の目印']);
    const img = extractLinks(DOC).find((l) => l.target === 'images/zu.png')!;
    expect(img.image).toBe(true);
    // 位置はリンク先の文字
    const line = DOC.split('\n')[img.line - 1];
    expect(line.slice(img.from, img.to)).toBe('images/zu.png');
  });

  it('見出しの形（プレビューのリンクと同じ）', () => {
    expect(headingSlug('1. 概要')).toBe('1-概要');
    expect(headingSlug('Hello World!')).toBe('hello-world');
    const a = anchorsOf('# A\n\n## 2. 手順 ##\n\n下線の見出し\n===\n\n- 箇条\n---\n<a id="x-1"></a>');
    expect([...a].sort()).toEqual(['2-手順', 'a', 'x-1', '下線の見出し'].sort());
    expect(isExternal('https://x')).toBe(true);
    expect(isExternal('C:\\docs\\a.md')).toBe(false);
    expect(isExternal('//cdn/x.png')).toBe(true);
    // UNC（ほかのサーバーの共有）は確かめに行かない
    expect(isExternal('\\\\host\\share\\a.md')).toBe(true);
    expect(isExternal('%5C%5Chost%5Cshare%5Ca.md')).toBe(true);
  });

  it('解決先がほかのサーバーの共有なら pathKind を呼ばない', async () => {
    const asked: string[] = [];
    const io: LinkIO = { pathKind: async (p) => (asked.push(p), 'none'), readText: async () => null, resolve: (rel) => resolveLocalPath('C:\\d', rel) };
    await checkLinks('[a](%2F%5Chost%5Cs%5Ca.md)\n\n[b](sub/ok.md)\n', io);
    expect(asked).toEqual(['C:\\d\\sub\\ok.md']);
  });

  it('ファイル・画像・見出しが無いリンクを、リンク先ごとにまとめる', async () => {
    const files: Record<string, string> = {
      'C:\\d\\README.md': '# README',
      'C:\\d\\要件定義書.md': '# 要件\n\n## 1. 目的\n',
      'C:\\d\\空白 入り.md': '',
    };
    const io: LinkIO = {
      pathKind: async (p) => (p in files ? 'file' : 'none'),
      readText: async (p) => files[p] ?? null,
      resolve: (rel) => 'C:\\d\\' + rel.replace(/^\.\//, '').replace(/\//g, '\\'),
    };
    const r = await checkLinks(DOC + '\n- [もう一度](なし.md)\n- [要件の見出しなし](要件定義書.md#ありません)', io);
    const got = r.map((i) => [i.text, i.note, i.hits.length]);
    expect(got).toEqual([
      ['なし.md', 'ファイルが見つかりません', 2],
      ['images/zu.png', '画像が見つかりません', 1],
      ['#存在しない', '見出しが見つかりません', 1],
      ['../v9/old.md', 'ファイルが見つかりません', 1],
      ['logo.png', '画像が見つかりません', 1],
      ['要件定義書.md#ありません', '見出しが見つかりません', 1],
    ]);
    expect(r.every((i) => i.kind === 'link')).toBe(true);
    expect(notationCommentBody(r[0])).toBe('リンク先「なし.md」：ファイルが見つかりません');
  });

  it('GitLab の文書・サンプルでは、同じ文書の見出しだけを確かめる', async () => {
    const r = await checkLinks(DOC, null);
    expect(r.map((i) => i.text)).toEqual(['#存在しない']);
  });

  it('設定：リンク切れは既定でオン、真偽だけを残す', () => {
    expect(defaultSettings().notation.links).toBe(true);
    expect(mergeSettings({ notation: { links: false } }, '').notation.links).toBe(false);
    expect(mergeSettings({ notation: { links: 'no' } }, '').notation.links).toBe(true);
  });
});

describe('フォルダの中の検索（画面側）', () => {
  it('Rust と同じ形の結果を作る', () => {
    const re = searchRegex({ query: 'サーバー', caseSensitive: false, wholeWord: false, regexp: false });
    const r = searchText('# 手順\r\nサーバーに接続。サーバー名\n', re);
    expect(r.count).toBe(2);
    expect(r.hits[0]).toEqual({ line: 2, col: 0, len: 4, pre: '', hit: 'サーバー', post: 'に接続。サーバー名' });
    expect(r.hits[1].col).toBe(8);
    expect(() => searchRegex({ query: '(a', caseSensitive: false, wholeWord: false, regexp: true })).toThrow();
    expect(searchText('a.b axb', searchRegex({ query: 'a.b', caseSensitive: false, wholeWord: false, regexp: false })).count).toBe(1);
  });

  it('ツアーのサンプル結果', () => {
    const r = searchSample();
    expect(r.files.length).toBe(2);
    expect(r.total).toBeGreaterThan(2);
    expect(searchSummary(r)).toMatch(/^2 ファイル・\d+ か所$/);
    expect(searchSummary({ ...r, files: [], scanned: 4 })).toBe('見つかりません（4 ファイルを検索）');
  });

  it('メニュー・ショートカット・ツアーから開ける', () => {
    const menu = readFileSync('src/components/MenuBar.svelte', 'utf8') as string;
    expect(menu).toContain("label: tl('フォルダの中を検索…'), shortcut: 'Ctrl+Shift+F'");
    expect(menu).toContain("label: tl('3 者比較（元・自分・相手）…')");
    expect(readFileSync('src/App.svelte', 'utf8') as string).toContain("if (lower === 'f') return (handled(), app.openSearch());");
    const tour = readFileSync('src/components/Tour.svelte', 'utf8') as string;
    expect(tour).toContain('[data-tour="search"]');
    expect(tour).toContain('[data-tour="merge3"]');
  });
});
