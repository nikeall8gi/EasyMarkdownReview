/**
 * 差分の patch（unified diff）：git diff と同じ形になること。
 */
import { describe, it, expect } from 'vitest';
import { buildPatch, funcName, NO_BETA, patchFileName, patchHunks, type PatchFile, type PatchSide } from '../src/lib/patch';
import { filesUnder } from '../src/lib/patchFolder';
import { eolCodes, restoreEols } from '../src/lib/patchSource';
import { branchCommits } from '../src/lib/gitGraph';
import { initialCompareView, isMarkdownDoc } from '../src/lib/compareView';
import { COL_MIN } from '../src/lib/colWidths';
import { defaultSettings, mergeSettings } from '../src/lib/settings';

const SRC = import.meta.glob('../src/**/*.{ts,svelte}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

const nums = (...xs: (string | number)[]) => xs.join('\n') + '\n';

const u8 = (s: string) => new TextEncoder().encode(s);
const side = (text: string, extra: Partial<PatchSide> = {}): PatchSide => ({ text, encoding: 'UTF-8', bom: false, bytes: u8(text), ...extra });
const bin = (...b: number[]): PatchSide => ({ text: null, encoding: 'UTF-8', bom: false, bytes: new Uint8Array(b) });
const file = (path: string, o: PatchSide | null, n: PatchSide | null): PatchFile => ({ oldPath: path, newPath: path, old: o, new: n });
const text = (parts: { text: string }[]) => parts.map((p) => p.text).join('');
const BETA = { renames: true, binary: true, eol: true };

// 期待する出力は、同じファイルで本物の git diff を実行して確かめたもの
describe('patch：git diff と同じ形', () => {
  it('離れた変更は別の hunk、前後 3 行。最後の行の改行の有無も差分にする', () => {
    const nums = (...xs: (string | number)[]) => xs.join('\n') + '\n';
    expect(patchHunks(nums(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15), nums(1, 2, 'X', 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 'Y', 15, 16))).toBe(
      ['@@ -1,6 +1,6 @@', ' 1', ' 2', '-3', '+X', ' 4', ' 5', ' 6', '@@ -11,5 +11,6 @@', ' 11', ' 12', ' 13', '-14', '+Y', ' 15', '+16', ''].join('\n'),
    );
    expect(patchHunks('a\nb', 'a\nb\nc')).toBe(['@@ -1,2 +1,3 @@', ' a', '-b', '\\ No newline at end of file', '+b', '+c', '\\ No newline at end of file', ''].join('\n'));
  });

  it('@@ の後ろに関数名（上で最も近い、英字・_・$ で始まる行。前の名前を引き継ぐ）', async () => {
    const lines = Array.from({ length: 30 }, (_, i) => (i === 0 ? 'int main(void)' : i === 1 ? '{' : i === 14 ? 'static int helper(int x)' : `  step${i + 1}();`));
    const a = lines.join('\n') + '\n';
    const b = a.replace('  step5();', '  step5_changed();').replace('  step25();', '  step25();\n  added();');
    const out = text(await buildPatch([file('src/main.c', side(a), side(b))]));
    expect(out).toContain('index e90483a..6364549 100644\n--- a/src/main.c\n+++ b/src/main.c\n@@ -2,7 +2,7 @@ int main(void)\n {\n');
    expect(out).toContain('@@ -23,6 +23,7 @@ static int helper(int x)\n');
    expect(funcName('# 見出し')).toBe(null);
    expect(funcName(`f${'x'.repeat(100)}   `)).toHaveLength(80);
  });

  it('日本語のパスは git と同じく "\\346…" の形、追加・削除・空のファイル', async () => {
    const out = text(
      await buildPatch([
        file('文書/仕様.md', side('# 仕様\n\n受信件数が上限に到達\n'), side('# 仕様\n\n処理件数が上限に到達\n')),
        file('added.md', null, side('new file\n')),
        file('removed.md', side('gone\n'), null),
        file('empty_new.txt', null, side('')),
      ]),
    );
    expect(out).toBe(
      [
        'diff --git a/added.md b/added.md', 'new file mode 100644', 'index 0000000..fa49b07', '--- /dev/null', '+++ b/added.md', '@@ -0,0 +1 @@', '+new file',
        'diff --git a/empty_new.txt b/empty_new.txt', 'new file mode 100644', 'index 0000000..e69de29',
        'diff --git a/removed.md b/removed.md', 'deleted file mode 100644', 'index 286c5f5..0000000', '--- a/removed.md', '+++ /dev/null', '@@ -1 +0,0 @@', '-gone',
        'diff --git "a/\\346\\226\\207\\346\\233\\270/\\344\\273\\225\\346\\247\\230.md" "b/\\346\\226\\207\\346\\233\\270/\\344\\273\\225\\346\\247\\230.md"',
        'index 1cd4d88..d3a1c06 100644',
        '--- "a/\\346\\226\\207\\346\\233\\270/\\344\\273\\225\\346\\247\\230.md"',
        '+++ "b/\\346\\226\\207\\346\\233\\270/\\344\\273\\225\\346\\247\\230.md"',
        '@@ -1,3 +1,3 @@', ' # 仕様', ' ', '-受信件数が上限に到達', '+処理件数が上限に到達', '',
      ].join('\n'),
    );
  });

  it('本文はファイルの文字コード・改行のまま（Shift_JIS の行は Shift_JIS で書く）', async () => {
    const sj = (t: string, bytes: number[]) => side(t, { encoding: 'Shift_JIS', bytes: new Uint8Array(bytes) });
    const parts = await buildPatch([file('sjis.txt', sj('一\r\n二\r\n', [0x88, 0xea, 13, 10, 0x93, 0xf1, 13, 10]), sj('一\r\n三\r\n', [0x88, 0xea, 13, 10, 0x8e, 0x4f, 13, 10]))]);
    expect(parts.map((p) => p.encoding)).toEqual(['UTF-8', 'Shift_JIS']);
    expect(parts[1].text).toBe('@@ -1,2 +1,2 @@\n 一\r\n-二\r\n+三\r\n');
  });

  it('既定：改行コードだけの違い・差の無いファイルは書かない。バイナリは「違う」とだけ', async () => {
    const out = text(await buildPatch([file('crlf.txt', side('a\r\nb\r\n'), side('a\nb\n')), file('same.md', side('x\n'), side('x\n')), file('img.bin', bin(0, 1, 2, 3, 4, 5, 250, 0, 7), bin(0, 1, 2, 3, 9, 9, 9, 0, 7, 8, 9, 10))]));
    expect(out).toBe('diff --git a/img.bin b/img.bin\nindex f987e5f..65f3921 100644\nBinary files a/img.bin and b/img.bin differ\n');
  });
});

describe('patch：β 版（設定 → patch）', () => {
  it('改行コードだけの違いも差分にする', async () => {
    expect(text(await buildPatch([file('crlf.txt', side('a\r\nb\r\n'), side('a\nb\n'))], { ...NO_BETA, eol: true }))).toBe(
      'diff --git a/crlf.txt b/crlf.txt\nindex c30dea8..422c2b7 100644\n--- a/crlf.txt\n+++ b/crlf.txt\n@@ -1,2 +1,2 @@\n-a\r\n-b\r\n+a\n+b\n',
    );
  });
  it('バイナリの中身（GIT binary patch・省略しないハッシュ）', async () => {
    expect(text(await buildPatch([file('img.bin', bin(0, 1, 2, 3, 4, 5, 250, 0, 7), bin(0, 1, 2, 3, 9, 9, 9, 0, 7, 8, 9, 10))], { ...NO_BETA, binary: true }))).toBe(
      [
        'diff --git a/img.bin b/img.bin',
        'index f987e5fa2015901cbfaecfc231bdf024738f1811..65f3921befa1863c14fa04a503afd04bacc6cd54 100644',
        'GIT binary patch', 'literal 12', 'TcmZQzWMbyz<YZvy;N$`T0aE}(', '', 'literal 9', 'QcmZQzWMXDv{l&lz00T||5dZ)H', '', '',
      ].join('\n'),
    );
  });
  it('名前の変更：50% 以上似ている削除と追加を組にする。同じ中身なら見出しだけ', async () => {
    const doc = Array.from({ length: 10 }, (_, i) => `line ${i + 1} of the document`).join('\n') + '\n';
    const out = text(await buildPatch([file('old_name.md', side(doc), null), file('new_name.md', null, side(doc.replace('line 3 of', 'LINE three of'))), file('x.md', side('a\n'), null), file('y.md', null, side('a\n'))], { ...NO_BETA, renames: true }));
    expect(out).toContain('diff --git a/old_name.md b/new_name.md\nsimilarity index 88%\nrename from old_name.md\nrename to new_name.md\nindex 37088c2..7e0648f 100644\n--- a/old_name.md\n+++ b/new_name.md\n@@ -1,6 +1,6 @@\n');
    expect(out).toContain('diff --git a/x.md b/y.md\nsimilarity index 100%\nrename from x.md\nrename to y.md\n');
    expect(out).not.toContain('deleted file mode');
  });
  it('既定はすべて切、設定に保存する（壊れた値は切）', () => {
    expect(defaultSettings().patchBeta).toEqual(NO_BETA);
    expect(mergeSettings({ patchBeta: { renames: true, binary: 'yes' } }, '').patchBeta).toEqual({ renames: true, binary: false, eol: false });
  });
});

describe('patch のための文書の情報', () => {
  it('改行コードが混ざった文書を元に戻す', () => {
    const raw = 'a\r\nb\nc\rd';
    expect(restoreEols('a\nb\nc\nd', 'Mixed', eolCodes(raw))).toBe(raw);
    expect(restoreEols('a\nb\n', 'CRLF')).toBe('a\r\nb\r\n');
    expect(restoreEols('a\nb\nc', 'Mixed', 'C')).toBe('a\nb\nc');
  });
  it('git のリポジトリのルートからのパス（.git が無ければファイル名）', () => {
    const s = src('lib/patchSource.ts');
    expect(s).toContain("api.pathKind(`${dir}\\\\.git`)");
  });
});

describe('フォルダの patch・画面', () => {
  it('片側にしかないフォルダの中は、「.」で始まるファイル・フォルダも集める。開けないフォルダは知らせる', async () => {
    const tree: Record<string, [string, boolean][]> = {
      new: [['a.md', false], ['.env.md', false], ['.github', true], ['b.txt', false], ['locked', true]],
      'new/.github': [['ci.md', false]],
    };
    const list = async (rel: string) => {
      if (!tree[rel]) throw new Error('フォルダを開けません');
      return tree[rel].map(([name, isDir]) => ({ name, isDir }));
    };
    const r = await filesUnder('new', list, (n) => n.endsWith('.md'));
    expect(r.files).toEqual(['new/a.md', 'new/.env.md', 'new/.github/ci.md']);
    expect(r.failed).toEqual(['new/locked']);
  });
  it('保存するファイル名', () => {
    expect(patchFileName('要件定義書.md')).toBe('要件定義書.md.patch');
    expect(patchFileName('a b:c')).toBe('a_b_c.patch');
    expect(patchFileName('')).toBe('diff.patch');
  });
  it('比較のツール バー・ファイル メニュー・フォルダ比較（手元のみ）から書き出す', () => {
    expect(src('components/Toolbar.svelte')).toContain("if (t?.kind === 'compare') app.exportPatch(t);");
    expect(src('components/MenuBar.svelte')).toContain("label: tl('差分を patch で出力…')");
    // ツール バーの［patch］：比較（左右あり）と手元のフォルダ比較。▾ で β の機能・設定
    const tb = src('components/Toolbar.svelte');
    expect(tb).toContain("(t?.kind === 'folder' && !!t.result && !t.gitlab)");
    expect(tb).toContain("onSettings?.('patch')");
    expect(src('components/MenuBar.svelte')).toContain("actions.openSettings('patch')");
    expect(src('lib/state/app.svelte.ts')).toMatch(/async exportFolderPatch[\s\S]*?if \(tab\.gitlab\) return/);
    expect(src('lib/api.ts')).toContain("invoke<string | null>('export_patch', { defaultName, parts })");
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
    expect(src('components/GitLabView.svelte')).toContain("選択中のブランチのみ')}</label>");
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