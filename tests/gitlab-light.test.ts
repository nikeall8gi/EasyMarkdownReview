/**
 * GitLab：サーバーに負担をかけない取り方・［更新］ボタン・「版」という言葉を使わない
 * （通信そのものは src-tauri/tests/gitlab_mock.rs で、要求の回数まで確かめる）
 */
import { describe, it, expect } from 'vitest';
// @ts-ignore 型定義（@types/node）を入れずに、テストでだけ Node の fs を使う
import { readFileSync, readdirSync } from 'node:fs';

const SRC = import.meta.glob('../src/**/*.{svelte,ts}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

/** コメントを除いたコード（画面に出る文字だけを調べるため） */
const code = (s: string) =>
  s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('GitLab：サーバーに負担をかけない', () => {
  const free = src('components/GitLabFreeCompare.svelte');

  it('左右を個別に指定：ファイルを選ぶときは、開いたフォルダだけ読む', () => {
    const open = free.slice(free.indexOf('async function openFiles'), free.indexOf('function closeFiles'));
    expect(open).toContain('loadLevel(');
    expect(open).not.toContain('loadFiles(');
    expect(free).toContain('api.gitlabTree(');
  });

  it('ブランチ全体のファイル一覧は［サブフォルダも検索］を押したときだけ取る', () => {
    const calls = [...code(free).matchAll(/loadFiles\(/g)].length;
    // 定義・［サブフォルダも検索］・その一覧の［更新］の 3 か所だけ
    expect(calls).toBe(3);
    expect(free).toContain('サブフォルダも検索');
  });

  it('自動で取り直さない（タイマーで GitLab に問い合わせない）', () => {
    for (const p of ['components/GitLabView.svelte', 'components/GitLabFreeCompare.svelte']) {
      expect(code(src(p)), p).not.toMatch(/setInterval\(/);
    }
  });
});

describe('GitLab：［更新］ボタン', () => {
  const view = src('components/GitLabView.svelte');

  it('プロジェクトの行に［更新］があり、画面に出ているものを取り直す', () => {
    expect(view).toMatch(/onclick=\{reloadAll\}[^>]*>\s*<Icon name="refresh"[^>]*\/>\{tl\('更新'\)\}/);
    const fn = view.slice(view.indexOf('async function reloadAll'), view.indexOf('async function loadBranches'));
    expect(fn).toContain('loadBranches()');
    expect(fn).toContain('loadHistory()');
    expect(fn).toContain('freeView?.reload()');
    expect(fn).toContain('loadMrs()');
    expect(fn).toContain('openMr(');
  });

  it('F5・ツール バーの［再読み込み］も、［更新］と同じように取り直す', () => {
    expect(view).toMatch(/if \(tab\.version === seenVersion\) return;[\s\S]{0,120}reloadAll\(\)/);
  });
  it('左右を個別に指定の画面は reload で取り直せる', () => {
    expect(src('components/GitLabFreeCompare.svelte')).toMatch(/export async function reload\(\)/);
    expect(view).toContain('bind:this={freeView}');
  });
});

describe('「版」という言葉を画面で使わない', () => {
  // 資料の中身（第 2 版など）と、Mermaid の「同梱版」は別の意味なので除く
  const allowed = /第[0-9０-９]+版|初版|同梱版|版による|旧版|新版/g;
  const files = Object.keys(SRC).filter((p) => !p.includes('/mermaid/') && !p.endsWith('tourSample.ts'));

  it('アプリの画面・メッセージ', () => {
    const hits: string[] = [];
    for (const p of files) {
      code(SRC[p])
        .split('\n')
        .forEach((l, i) => {
          if (l.replace(allowed, '').includes('版')) hits.push(`${p}:${i + 1}: ${l.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });

  it('Rust のメッセージ（GitLab）', () => {
    const dir = 'src-tauri/src/gitlab';
    const hits: string[] = [];
    for (const f of readdirSync(dir) as string[]) {
      const s = code(readFileSync(`${dir}/${f}`, 'utf8') as string);
      for (const m of s.matchAll(/"[^"\n]*"/g)) if (m[0].replace(allowed, '').includes('版')) hits.push(`${f}: ${m[0]}`);
    }
    expect(hits).toEqual([]);
  });
});
