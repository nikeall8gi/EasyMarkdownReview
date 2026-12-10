/**
 * 差分の patch（unified diff）：git diff と同じ形になること。
 */
import { describe, it, expect } from 'vitest';
import { filePatch, folderPatch, patchFileName, patchHunks } from '../src/lib/patch';
import { branchCommits } from '../src/lib/gitGraph';
import { initialCompareView, isMarkdownDoc } from '../src/lib/compareView';
import { COL_MIN } from '../src/lib/colWidths';
import { defaultSettings, mergeSettings } from '../src/lib/settings';

const SRC = import.meta.glob('../src/**/*.{ts,svelte}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

const nums = (...xs: (string | number)[]) => xs.join('\n') + '\n';

describe('patch：git diff と同じ形', () => {
  it('離れた変更は別の hunk、前後 3 行を付ける', () => {
    const a = nums(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15);
    const b = nums(1, 2, 'X', 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 'Y', 15, 16);
    expect(filePatch('a1', 'b1', a, b)).toBe(
      ['--- a/a1', '+++ b/b1', '@@ -1,6 +1,6 @@', ' 1', ' 2', '-3', '+X', ' 4', ' 5', ' 6', '@@ -11,5 +11,6 @@', ' 11', ' 12', ' 13', '-14', '+Y', ' 15', '+16', ''].join('\n'),
    );
  });
  it('最後の行の改行の有無も差分にし、印を付ける', () => {
    expect(patchHunks('a\nb', 'a\nb\n')).toBe(['@@ -1,2 +1,2 @@', ' a', '-b', '\\ No newline at end of file', '+b', ''].join('\n'));
  });
  it('1 行だけの範囲は行数を省く・CRLF は LF にそろえる', () => {
    expect(patchHunks('a\r\nb\r\nc\r\n', 'a\nc\n')).toBe(['@@ -1,3 +1,2 @@', ' a', '-b', ' c', ''].join('\n'));
    expect(patchHunks('x\n', 'y\n')).toBe(['@@ -1 +1 @@', '-x', '+y', ''].join('\n'));
  });
  it('差が無ければ空', () => {
    expect(filePatch('a', 'b', 'same\n', 'same\n')).toBe('');
  });
  it('追加・削除は /dev/null', () => {
    expect(filePatch('n.md', 'n.md', null, 'x\n')).toBe('--- /dev/null\n+++ b/n.md\n@@ -0,0 +1 @@\n+x\n');
    expect(filePatch('d.md', 'd.md', 'x\ny\n', null)).toBe('--- a/d.md\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-x\n-y\n');
  });
});

describe('フォルダの patch', () => {
  it('diff --git の見出し、追加・削除・バイナリ、差の無いファイルは書かない', () => {
    const p = folderPatch([
      { path: 'docs\\a.md', oldText: 'x\n', newText: 'y\n' },
      { path: 'new.md', oldText: null, newText: 'n\n' },
      { path: 'old.md', oldText: '', newText: null },
      { path: 'img.png', oldText: '', newText: '', binary: true },
      { path: 'same.md', oldText: 'a\n', newText: 'a\r\n' },
    ]);
    expect(p).toBe(
      [
        'diff --git a/docs/a.md b/docs/a.md', '--- a/docs/a.md', '+++ b/docs/a.md', '@@ -1 +1 @@', '-x', '+y',
        'diff --git a/new.md b/new.md', 'new file mode 100644', '--- /dev/null', '+++ b/new.md', '@@ -0,0 +1 @@', '+n',
        'diff --git a/old.md b/old.md', 'deleted file mode 100644',
        'diff --git a/img.png b/img.png', 'Binary files a/img.png and b/img.png differ',
        '',
      ].join('\n'),
    );
  });
  it('保存するファイル名', () => {
    expect(patchFileName('要件定義書.md')).toBe('要件定義書.md.patch');
    expect(patchFileName('a b:c')).toBe('a_b_c.patch');
    expect(patchFileName('')).toBe('diff.patch');
  });
  it('画面：比較のツール バー・ファイル メニュー・フォルダ比較（手元のみ）から書き出す', () => {
    expect(src('components/Toolbar.svelte')).toContain('onclick={() => app.exportPatch(t)}');
    expect(src('components/MenuBar.svelte')).toContain("label: '差分を patch で出力…'");
    const f = src('components/FolderCompareView.svelte');
    expect(f).toContain('{#if !tab.gitlab}<button');
    expect(src('lib/state/app.svelte.ts')).toMatch(/async exportFolderPatch[\s\S]*?if \(tab\.gitlab\) return/);
    expect(src('lib/api.ts')).toContain("invoke<string | null>('export_patch', { defaultName, content })");
  });
});

describe('ブランチの流れ：選択中のブランチのみ', () => {
  // main: m2 ← m1(merge f1) ← a、feature: f1 ← a、develop: d1 ← a
  const C = (id: string, ...parentIds: string[]) => ({ id, parentIds });
  const commits = [C('m2', 'm1'), C('d1', 'a'), C('m1', 'a', 'f1'), C('f1', 'a'), C('a')];
  const heads = { m2: ['main'], d1: ['develop'], f1: ['feature/x'] };
  it('先頭から親をすべてたどる（マージで入ったコミットも含む）', () => {
    expect([...branchCommits(commits, heads, 'main')].sort()).toEqual(['a', 'f1', 'm1', 'm2']);
    expect([...branchCommits(commits, heads, 'develop')].sort()).toEqual(['a', 'd1']);
  });
  it('先頭が読み込んだ分に無ければ空', () => {
    expect(branchCommits(commits, { zz: ['old'] }, 'old').size).toBe(0);
  });
  it('既定は切、設定に保存する', () => {
    expect(defaultSettings().gitlabGraphOnly).toBe(false);
    expect(mergeSettings({ gitlabGraphOnly: true }, '').gitlabGraphOnly).toBe(true);
    expect(src('components/GitLabView.svelte')).toContain('選択中のブランチのみ</label>');
  });
});

describe('一覧の列の幅', () => {
  it('フォルダ比較・左右個別指定のコミットの列も見出しの右端で変えられる', () => {
    const f = src('components/FolderCompareView.svelte');
    expect(f).toContain('class="colgrip"');
    expect(f).toContain('cr.reset(ckey(c.k))');
    expect(f).toContain("style=\"--cols:{colsTpl};--minw:{minW}px\"");
    const g = src('components/GitLabFreeCompare.svelte');
    for (const k of ['free.hash', 'free.date', 'free.author', 'free.text']) expect(g).toContain(`grip('${k}')`);
  });
  it('フォルダ比較の幅は設定 colWidths に保存し、壊れた値は直す', () => {
    expect(defaultSettings().colWidths).toEqual({});
    expect(mergeSettings({ colWidths: { 'folder.name': 1, 'folder.ext': 'x' } }, '').colWidths).toEqual({ 'folder.name': COL_MIN });
  });
});

describe('Markdown 以外の比較：下のプレビュー差分は閉じて開く', () => {
  const md = { path: 'C:\\d\\a.md' };
  const c = { path: 'C:\\d\\main.c' };
  it('Markdown どうしは指定のまま', () => {
    expect(initialCompareView('side', md, md)).toEqual({ view: 'side' });
    expect(initialCompareView('inline', md, null)).toEqual({ view: 'inline' });
  });
  it('どちらかが Markdown 以外なら閉じ、ボタンで開くときの表示を覚える', () => {
    expect(initialCompareView('side', md, c)).toEqual({ view: 'text', lastPane: 'side' });
    expect(initialCompareView('inline', c, c)).toEqual({ view: 'text', lastPane: 'inline' });
    expect(initialCompareView('text', c, c)).toEqual({ view: 'text' });
  });
  it('GitLab のファイルはリポジトリ内のパスで判定', () => {
    expect(isMarkdownDoc({ path: 'gitlab:1111111111111111111111111111111111111111:g/r:docs/a.md' })).toBe(true);
    expect(isMarkdownDoc({ path: 'gitlab:1111111111111111111111111111111111111111:g/r:src/a.c' })).toBe(false);
  });
  it('比較を開くとき・後から片側を入れたときに使う', () => {
    const a = src('lib/state/app.svelte.ts');
    expect(a).toContain('...initialCompareView(view ?? this.settings.defaultCompareView, left, right),');
    expect(a).toContain("if (t.view !== 'text' && !isMarkdownDoc(doc)) Object.assign(t, initialCompareView(t.view, t.left, t.right));");
  });
});