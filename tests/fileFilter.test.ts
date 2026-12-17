/**
 * フォルダツリー（PC・GitLab）の拡張子・名前の絞り込みと、ツアー用サンプルの検査。
 */
import { describe, it, expect } from 'vitest';
import { extMatches, filterTree, nameMatcher, parseExts, pathMatcher, sanitizeExtFilter, describeExtFilter, folderExtOptions } from '../src/lib/fileFilter';
import { defaultSettings, mergeSettings } from '../src/lib/settings';
import { displayPath, isTourPath, isVirtualPath, TOUR_PREFIX, imageResolver } from '../src/lib/api';

const SRC = import.meta.glob(
  [
    '../src/components/Tour.svelte',
    '../src/components/FolderTree.svelte',
    '../src/components/FolderCompareView.svelte',
    '../src/components/GitLabView.svelte',
    '../src/components/PreviewPane.svelte',
    '../src/components/CompareTabView.svelte',
    '../src/components/HelpView.svelte',
    '../src/lib/state/app.svelte.ts',
    '../src/lib/types.ts',
    '../src-tauri/src/folder.rs',
    '../release/README.md',
    '../README.md',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const src = (p: string) => {
  const v = SRC[p];
  if (v === undefined) throw new Error(`${p} を読めません`);
  return v;
};

describe('拡張子の絞り込み', () => {
  it('拡張子の指定を読み取る（区切り・先頭の . や *. ・大文字を許す）', () => {
    expect(parseExts('md, .TXT *.csv;yml　json、tar.gz')).toEqual(['md', 'txt', 'csv', 'yml', 'json', 'tar.gz']);
    expect(parseExts('  ,, ')).toEqual([]);
    expect(parseExts('md md')).toEqual(['md']);
    expect(parseExts('a/b, c:d')).toEqual([]);
  });

  it('Markdown のみ／すべて／指定', () => {
    expect(extMatches('a.md', { mode: 'md', exts: '' })).toBe(true);
    expect(extMatches('a.MARKDOWN', { mode: 'md', exts: '' })).toBe(true);
    expect(extMatches('a.txt', { mode: 'md', exts: '' })).toBe(false);
    expect(extMatches('a.txt', { mode: 'all', exts: '' })).toBe(true);
    const f = { mode: 'custom' as const, exts: 'txt, csv, tar.gz' };
    expect(extMatches('メモ.TXT', f)).toBe(true);
    expect(extMatches('data.csv', f)).toBe(true);
    expect(extMatches('x.tar.gz', f)).toBe(true);
    expect(extMatches('a.md', f)).toBe(false);
    expect(extMatches('Makefile', f)).toBe(false);
    // 指定が空ならすべて
    expect(extMatches('a.md', { mode: 'custom', exts: '' })).toBe(true);
    expect(describeExtFilter(f)).toBe('.txt .csv .tar.gz');
  });

  it('設定の値を検査する（不正値は既定値・旧設定 treeShowAll から移行）', () => {
    expect(sanitizeExtFilter({ mode: 'x', exts: 3 })).toEqual({ mode: 'md', exts: '' });
    expect(sanitizeExtFilter(null)).toEqual({ mode: 'md', exts: '' });
    expect(sanitizeExtFilter({ mode: 'custom', exts: 'txt' })).toEqual({ mode: 'custom', exts: 'txt' });
    expect(defaultSettings('u').treeFilter).toEqual({ mode: 'md', exts: '' });
    expect(defaultSettings('u').gitlabFilter).toEqual({ mode: 'md', exts: '' });
    expect(mergeSettings({ treeShowAll: true }, 'u').treeFilter.mode).toBe('all');
    expect(mergeSettings({ treeShowAll: false }, 'u').treeFilter.mode).toBe('md');
    expect(mergeSettings({ treeShowAll: true, treeFilter: { mode: 'custom', exts: 'csv' } }, 'u').treeFilter).toEqual({ mode: 'custom', exts: 'csv' });
    expect(mergeSettings({ gitlabFilter: { mode: 'bad' } }, 'u').gitlabFilter).toEqual({ mode: 'md', exts: '' });
  });
});

describe('名前の絞り込み', () => {
  it('部分一致・大文字小文字を区別しない・* と ?・複数語', () => {
    expect(nameMatcher('')).toBeNull();
    expect(nameMatcher('  ')).toBeNull();
    const m = nameMatcher('仕様')!;
    expect(m('製品仕様書.md')).toBe(true);
    expect(m('README.md')).toBe(false);
    expect(nameMatcher('readme')!('README.md')).toBe(true);
    expect(nameMatcher('仕様*.md')!('仕様書_v2.md')).toBe(true);
    expect(nameMatcher('仕様*.md')!('製品仕様書.md')).toBe(false);
    expect(nameMatcher('v?.md')!('v1.md')).toBe(true);
    expect(nameMatcher('v?.md')!('v10.md')).toBe(false);
    expect(nameMatcher('仕様 v2')!('仕様書_v2.md')).toBe(true);
    expect(nameMatcher('仕様 v3')!('仕様書_v2.md')).toBe(false);
    // 正規表現の記号はそのままの文字として扱う
    expect(nameMatcher('a+b(1)')!('a+b(1).md')).toBe(true);
    expect(nameMatcher('[x]')!('a.md')).toBe(false);
  });
});

describe('ツリーの絞り込み（遅延読み込み）', () => {
  type N = { key: string; name: string; dir: boolean };
  const d = (key: string): N => ({ key, name: key.split('/').pop()!, dir: true });
  const f = (key: string): N => ({ key, name: key.split('/').pop()!, dir: false });
  const tree: Record<string, N[]> = {
    '': [d('docs'), d('仕様'), d('img'), d('notloaded'), f('README.md'), f('memo.txt')],
    docs: [f('docs/a.md'), f('docs/b.txt'), f('docs/製品仕様書.md')],
    仕様: [f('仕様/x.md')],
    img: [f('img/a.png')],
  };
  const run = (ext: Parameters<typeof filterTree>[4], name: string, open = ['docs', '仕様', 'img']) =>
    filterTree<N>('', (k) => tree[k], (n) => ({ key: n.key, name: n.name, isDir: n.dir }), (k) => open.includes(k), ext, name).map(
      (r) => '  '.repeat(r.depth) + r.item.name,
    );

  it('拡張子：フォルダは常に表示し、ファイルだけ絞り込む', () => {
    expect(run({ mode: 'md', exts: '' }, '')).toEqual(['docs', '  a.md', '  製品仕様書.md', '仕様', '  x.md', 'img', 'notloaded', 'README.md']);
    expect(run({ mode: 'custom', exts: 'txt' }, '')).toEqual(['docs', '  b.txt', '仕様', 'img', 'notloaded', 'memo.txt']);
    expect(run({ mode: 'all', exts: '' }, '').length).toBe(11);
  });

  it('名前：一致するファイルがない読み込み済みフォルダは隠す（未読み込みは残す）', () => {
    expect(run({ mode: 'all', exts: '' }, 'a.')).toEqual(['docs', '  a.md', 'img', '  a.png', 'notloaded']);
    // フォルダ名に一致したら、その中は名前で絞り込まない（拡張子の条件は残す）
    expect(run({ mode: 'md', exts: '' }, '仕様')).toEqual(['docs', '  製品仕様書.md', '仕様', '  x.md', 'notloaded']);
    // 閉じているフォルダも、読み込み済みの中身で判断する
    expect(run({ mode: 'md', exts: '' }, 'zzz', [])).toEqual(['notloaded']);
  });
});

describe('はじめてのツアーは必ず実際の部品で説明する', () => {
  const tour = src('../src/components/Tour.svelte');
  const st = src('../src/lib/state/app.svelte.ts');

  it('「開くと表示されます」で済ませず、サンプル資料・GitLab 画面を開いて示す', () => {
    expect(tour).not.toContain('開くと表示されます');
    expect(tour).not.toMatch(/need: true/);
    // 比較・プレビュー・GitLab 画面が必要な手順に need がある
    for (const sel of ['bottompane', 'diffpane', 'nav', 'comment"', 'comments', 'popup', 'views', 'gitlab-file-area', 'gitlab-mr-area']) {
      const line = tour.split('\n').find((l) => l.includes(`data-tour="${sel}`));
      expect(line, sel).toMatch(/need: '(compare|preview|gitlab-file|gitlab-mr)'/);
    }
    expect(tour).toContain('app.tourPrepare(');
    expect(tour).toContain('app.tourCleanup()');
    expect(tour).toContain('[data-tour="tree-filter"]');
    expect(src('../src/components/FolderTree.svelte')).toContain('data-tour="tree-filter"');
  });

  it('サンプルはメモリ上だけ（保存・読み込み・コメント保存・画像・リンク・エクスプローラーなし）', () => {
    expect(st).toMatch(/saveReviewSoon\(t: DocTab\) \{\s+if \(t\.demo\) return;/);
    expect(st).toMatch(/flushReview\(t: DocTab\): Promise<void> \{[\s\S]{0,200}if \(t\.demo\) return Promise\.resolve\(\);/);
    expect(st).toMatch(/if \(isTourPath\(d\.path\)\) continue;/);
    expect(st).toMatch(/if \(t\.demo\) return;\s+this\.flushEdits\(t\);\s+if \(tabDirty\(t\)/);
    expect(st).toContain("readonly: { left: true, right: true }");
    const pv = src('../src/components/PreviewPane.svelte');
    // ツアー・GitLab の文書の画像は読まない
    expect(imageResolver(TOUR_PREFIX + 'a.md')('x.png')).toBeNull();
    expect(imageResolver('gitlab:1@abc:a.md')('x.png')).toBeNull();
    expect(pv).toContain('if (!doc || isTourPath(doc.path)) return;');
    expect(src('../src/components/CompareTabView.svelte')).toContain('!isVirtualPath(d.path)');
    expect(isTourPath(TOUR_PREFIX + 'a.md')).toBe(true);
    expect(isVirtualPath(TOUR_PREFIX + 'a.md')).toBe(true);
    expect(isVirtualPath('C:\\a.md')).toBe(false);
    expect(displayPath(TOUR_PREFIX + 'a.md')).toBe('ツアー用サンプル：a.md');
  });

  it('GitLab の手順はサンプル画面（読み込めたときの見た目）を開き、通信しない', () => {
    const prep = st.slice(st.indexOf('tourPrepare(need'), st.indexOf('private tourCompareTab'));
    expect(prep).toContain('sampleGitLabTab()');
    expect(prep).not.toMatch(/api\./);
    const gl = src('../src/components/GitLabView.svelte');
    // サンプル画面では状態の取得もしない・通信する操作はすべて止める
    expect(gl).toMatch(/onMount\(async \(\) => \{\s+if \(tab\.demo\) return;/);
    expect(gl).toMatch(/async function run<T>[^{]*\{\s+if \(demoOnly\(\)\) return undefined;/);
    for (const fn of ['compareVersions', 'compareWithLocal', 'previewAt', 'openChange', 'openAllChanges', 'exportChangesCsv', 'compareFolderAt', 'compareMrFolders']) {
      expect(gl, fn).toMatch(new RegExp(`async function ${fn}\\([^)]*\\) \\{\\s+if \\(demoOnly\\(\\)\\) return;`));
    }
  });

  it('ツアーの説明は短く（1 つ 60 文字まで）', () => {
    const texts = [...tour.matchAll(/text: (?:tl\()?'([^']+)'/g)].map((m) => m[1]);
    expect(texts.length).toBeGreaterThan(10);
    for (const t of texts) expect(t.length, t).toBeLessThanOrEqual(60);
  });
});

describe('絞り込みの説明', () => {
  it('ヘルプ・README に拡張子と名前の絞り込みがある', () => {
    for (const p of ['../release/README.md', '../README.md']) {
      expect(src(p), p).toContain('拡張子を指定');
      expect(src(p), p).toContain('名前で絞り込み');
    }
    // 使い方は 1 文で（ツリー・フォルダ比較・GitLab の一覧すべて）
    expect(src('../src/components/HelpView.svelte')).toContain('ツリー・フォルダ比較・GitLab の一覧は、拡張子と名前');
    expect(src('../src/components/GitLabView.svelte')).toContain('<FileFilterBar idPrefix="gl-tree"');
    expect(src('../src/components/GitLabView.svelte')).toContain('<FileFilterBar idPrefix="gl-mr"');
  });
});

describe('フォルダ比較の名前の絞り込み', () => {
  it('ファイル名・フォルダを含む相対パス・ワイルドカード・区切り文字', () => {
    expect(pathMatcher('')).toBeNull();
    const m = (q: string, name: string, rel: string) => pathMatcher(q)!(name, rel);
    expect(m('設計', '設計書.md', '仕様/設計書.md')).toBe(true);
    expect(m('仕様', '設計書.md', '仕様/設計書.md')).toBe(true); // フォルダ名
    expect(m('仕様/設計', '設計書.md', '仕様\\設計書.md')).toBe(true); // 区切りは / と \ のどちらでも
    expect(m('仕様\\設計', '設計書.md', '仕様/設計書.md')).toBe(true);
    expect(m('設計*.md', '設計書.md', '仕様/設計書.md')).toBe(true); // ファイル名に対して * が効く
    expect(m('仕様/*.md', '設計書.md', '仕様/設計書.md')).toBe(true);
    expect(m('README', '設計書.md', '仕様/設計書.md')).toBe(false);
    expect(m('仕様 設計', '設計書.md', '仕様/設計書.md')).toBe(true);
  });

  it('フォルダ比較の画面で使い、ヘルプ・README・ツアーで説明している', () => {
    const v = src('../src/components/FolderCompareView.svelte');
    expect(v).toContain('pathMatcher(tab.nameFilter');
    expect(v).toContain("aria-label={tl('名前で絞り込み')}");
    expect(src('../release/README.md')).toMatch(/## 9\. フォルダを比較する[\s\S]*名前で絞り込み[\s\S]*## 10\./);
    expect(src('../src/components/HelpView.svelte')).toContain('フォルダ比較・GitLab の一覧は');
    expect(src('../README.md')).toMatch(/フォルダ比較.*名前/);
    expect(src('../src/components/Tour.svelte')).toContain('フォルダ比較の一覧も同じです');
  });
});

describe('フォルダ比較の拡張子の絞り込み', () => {
  it('比較エンジンに渡す条件', () => {
    expect(folderExtOptions({ mode: 'md', exts: 'csv' })).toEqual({ markdownOnly: true, extensions: [] });
    expect(folderExtOptions({ mode: 'all', exts: 'csv' })).toEqual({ markdownOnly: false, extensions: [] });
    expect(folderExtOptions({ mode: 'custom', exts: '.MD, *.csv txt' })).toEqual({ markdownOnly: false, extensions: ['md', 'csv', 'txt'] });
    // 空・正しくない指定はすべてのファイル（ツリーの「拡張子を指定…」と同じ）
    expect(folderExtOptions({ mode: 'custom', exts: '' })).toEqual({ markdownOnly: false, extensions: [] });
  });

  it('画面で選べて、変えると比較し直す。ヘルプ・README で説明している', () => {
    const v = src('../src/components/FolderCompareView.svelte');
    expect(v).toContain(`<option value="custom">{tl('拡張子を指定…')}</option>`);
    expect(v).toContain('app.runFolderCompare(tab.id)');
    expect(src('../src/lib/state/app.svelte.ts')).toContain('...folderExtOptions(');
    expect(src('../src/lib/types.ts')).toContain('extensions?: string[]');
    expect(src('../src-tauri/src/folder.rs')).toContain('pub extensions: Vec<String>');
    expect(src('../release/README.md')).toMatch(/## 9\. フォルダを比較する[\s\S]*［拡張子］[\s\S]*## 10\./);
    expect(src('../src/components/HelpView.svelte')).toContain('フォルダ比較・GitLab の一覧は、拡張子');
    expect(src('../README.md')).toMatch(/フォルダ比較.*拡張子/);
  });
});
