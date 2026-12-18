/**
 * GitLab 連携の画面側の検査。
 * 実際の通信（偽の GitLab サーバー）は src-tauri/tests/gitlab_mock.rs で確認する。
 */
import { describe, it, expect } from 'vitest';
import { displayPath, gitlabDocPath, isGitlabPath, NULL_SHA, parseGitlabDocPath, shortName } from '../src/lib/api';
import { changeKind, changeLabel, csvCell, mrChangesCsv, mrCsvFileName } from '../src/lib/gitlabCsv';
import { folderRef, gitlabJoin, mrCompareFolder, rootSha } from '../src/lib/gitlabFolder';
import { defaultSettings, GITLAB_SPLIT_DEFAULT, mergeSettings } from '../src/lib/settings';
import type { GitLabMrChange } from '../src/lib/types';

const SRC = import.meta.glob(
  [
    '../src/components/GitLabView.svelte',
    '../src/components/GitLabFreeCompare.svelte',
    '../src/components/PreviewPane.svelte',
    '../src/components/CodeDiffView.svelte',
    '../src/components/Tour.svelte',
    '../src/components/HelpView.svelte',
    '../src/components/StatusBar.svelte',
    '../src/components/SettingsView.svelte',
    '../src/lib/api.ts',
    '../src/lib/git.ts',
    '../src/lib/commitNotes.ts',
    '../src/lib/editor/commitLens.ts',
    '../src/components/Toolbar.svelte',
    '../src/App.svelte',
    '../src/lib/settings.ts',
    '../src/lib/state/app.svelte.ts',
    '../src-tauri/src/gitlab/api.rs',
    '../src-tauri/src/gitlab/git.rs',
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

const SHA = '0123456789abcdef0123456789abcdef01234567';

describe('GitLab のファイルを表すパス', () => {
  it('作成と解析が対になる（Rust の doc_path と同じ形式）', () => {
    const p = gitlabDocPath('grp/sub/docs', SHA, 'docs/仕様 書.md');
    expect(p).toBe(`gitlab:${SHA}:grp/sub/docs:docs/仕様 書.md`);
    expect(parseGitlabDocPath(p)).toEqual({ sha: SHA, project: 'grp/sub/docs', filePath: 'docs/仕様 書.md' });
    expect(isGitlabPath(p)).toBe(true);
    expect(isGitlabPath('C:\\Docs\\a.md')).toBe(false);
    expect(parseGitlabDocPath('C:\\Docs\\a.md')).toBeNull();
    expect(parseGitlabDocPath('gitlab:main:grp/docs:a.md')).toBeNull();
    // Rust 側も同じ形式
    expect(src('../src-tauri/src/gitlab/api.rs')).toContain('format!("gitlab:{}:{}:{}", sha, project, file_path)');
  });

  it('画面に出す名前', () => {
    const p = gitlabDocPath('grp/docs', SHA, 'docs/a.md');
    expect(shortName(p)).toBe('a.md@01234567');
    expect(displayPath(p)).toBe('grp/docs@01234567:docs/a.md');
    expect(displayPath(gitlabDocPath('grp/docs', NULL_SHA, 'docs/new.md'))).toBe('grp/docs:docs/new.md（なし）');
    expect(shortName('C:\\Docs\\v1\\a.md')).toBe('a.md');
    expect(displayPath('C:\\Docs\\v1\\a.md')).toBe('C:\\Docs\\v1\\a.md');
  });
});

describe('GitLab の設定', () => {
  it('既定値と不正値の補正', () => {
    const d = defaultSettings('u');
    expect(d.gitlabUrl).toBe('');
    expect(d.gitlabProjects).toEqual([]);
    const s = mergeSettings({ gitlabUrl: 'https://g.local', gitlabProjects: ['a/b', '', 3, ...Array.from({ length: 20 }, (_, i) => `g/${i}`)] }, 'u');
    expect(s.gitlabUrl).toBe('https://g.local');
    expect(s.gitlabProjects[0]).toBe('a/b');
    expect(s.gitlabProjects.length).toBe(10);
    expect(s.gitlabProjects.every((x) => typeof x === 'string' && x)).toBe(true);
  });

  it('GitLab 画面の左の欄の幅は 15〜85% に収め、不正値は既定に戻す', () => {
    expect(defaultSettings('u').gitlabSplitRatio).toBe(GITLAB_SPLIT_DEFAULT);
    expect(mergeSettings({ gitlabSplitRatio: 0.6 }, 'u').gitlabSplitRatio).toBe(0.6);
    expect(mergeSettings({ gitlabSplitRatio: 2 }, 'u').gitlabSplitRatio).toBe(0.85);
    expect(mergeSettings({ gitlabSplitRatio: 'x' }, 'u').gitlabSplitRatio).toBe(GITLAB_SPLIT_DEFAULT);
  });

  it('トークン・パスワードを設定ファイルに保存しない', () => {
    const keys = Object.keys(defaultSettings('u'));
    expect(keys.filter((k) => /token|password|secret/i.test(k))).toEqual([]);
    const view = src('../src/components/GitLabView.svelte');
    // 入力欄の値は送信後に消す・設定へ入れない
    expect(view).toMatch(/token = '';/);
    expect(view).toMatch(/password = '';/);
    expect(view).not.toMatch(/app\.update\('gitlab(Token|Password|Secret)/i);
    expect(view).not.toMatch(/localStorage/);
  });
});

describe('GitLab の通信は Rust 側の承認を通す', () => {
  it('画面から接続先 URL を渡す API がない（接続先は設定の gitlabUrl だけ）', () => {
    const api = src('../src/lib/api.ts');
    const calls = [...api.matchAll(/invoke<[^>]*>\('gitlab_[a-z_]+'(?:, \{([^}]*)\})?\)/g)].map((m) => m[1] ?? '');
    expect(calls.length).toBeGreaterThanOrEqual(14);
    for (const args of calls) expect(args).not.toMatch(/url|host/i);
  });

  it('MR のタイトルを押すと GitLab の画面を開く。URL は画面から渡さず、GitLab が返す web_url も使わない', () => {
    expect(src('../src/lib/api.ts')).toContain("invoke<void>('gitlab_open_mr', { project, iid })");
    const v = src('../src/components/GitLabView.svelte');
    expect(v).toContain('onclick={() => openMrPage(tab.mr!.mr.iid)}');
    expect(v).not.toMatch(/webUrl/);
    expect(src('../src-tauri/src/gitlab/api.rs')).toMatch(/pub fn mr_web_url\(base: &Url, project: &str, iid: u64\)/);
  });

  it('GitLab のファイルは読み取り専用・保存しない・画像のために通信しない', () => {
    const st = src('../src/lib/state/app.svelte.ts');
    expect(st).toContain("GitLab のファイルは保存できません（読み取り専用）");
    expect(st).toMatch(/tab\.readonly = \{ left: isGitlabPath/);
  });
});

describe('GitLab のフォルダ比較', () => {
  it('左右個別指定：左右で別のフォルダを選んでフォルダ比較。右のフォルダを渡し、［親フォルダ］は選んだフォルダまで', () => {
    expect(src('../src/lib/api.ts')).toContain("invoke<FolderCompareResult>('gitlab_compare_folders', { project, leftRef, rightRef, path, rightPath, options");
    const st = src('../src/lib/state/app.svelte.ts');
    expect(st).toContain("g.rightPath === undefined ? null : g.rightPath.trim()");
    expect(st).toContain('t.gitlab.rightPath === undefined ? t.gitlab.path !== \'\' : !!t.gitlab.top && t.gitlab.path !== t.gitlab.top.path');
    // 片側にしか無いフォルダの中は、その側のフォルダから取る
    expect(st).toContain('(left ? g.path : (g.rightPath ?? g.path)).trim()');
    expect(src('../src/components/GitLabFreeCompare.svelte')).toContain("rightRef: at('r'), path: l.path, rightPath: r.path");
  });

  it('比較の基準（Rust の doc_path と同じ形式）に相対パスをつなぐと、ファイルを開くパスになる', () => {
    const docs = `gitlab:${SHA}:grp/docs:docs`;
    expect(gitlabJoin(docs, 'z/b.md')).toBe(gitlabDocPath('grp/docs', SHA, 'docs/z/b.md'));
    // リポジトリ全体を比べたとき（フォルダが空）
    expect(gitlabJoin(`gitlab:${SHA}:grp/docs:`, 'README.md')).toBe(gitlabDocPath('grp/docs', SHA, 'README.md'));
    expect(parseGitlabDocPath(gitlabJoin(docs, 'a.md'))).toEqual({ sha: SHA, project: 'grp/docs', filePath: 'docs/a.md' });
    expect(rootSha(docs)).toBe(SHA);
    expect(rootSha('C:\\Docs')).toBe('');
  });

  it('マージリクエストでは、変更したファイルに共通するフォルダの 1 つ上から比べる（そのフォルダごと消えても 1 行で分かる）', () => {
    const c = (oldPath: string, newPath = oldPath) => ({ oldPath, newPath });
    // docs/z/b.md だけを消した → docs を比べれば「z が左のみ」と分かる
    expect(mrCompareFolder([c('docs/z/b.md')])).toBe('docs');
    expect(mrCompareFolder([c('docs/a/x.md'), c('docs/a/b/y.md')])).toBe('docs');
    expect(mrCompareFolder([c('docs/設計/設計.md', 'docs/設計/基本設計書.md'), c('docs/要件.md')])).toBe('');
    expect(mrCompareFolder([c('docs/a.md', 'spec/a.md')])).toBe('');
    expect(mrCompareFolder([c('README.md')])).toBe('');
    expect(mrCompareFolder([])).toBe('');
    // 名前が途中まで同じでも、別のフォルダとして扱う
    expect(mrCompareFolder([c('docs/ab/x.md'), c('docs/abc/y.md')])).toBe('');
  });
});

describe('マージリクエストの変更ファイル一覧（番号・CSV）', () => {
  const ch = (p: Partial<GitLabMrChange> & { newPath: string }): GitLabMrChange => ({ oldPath: p.newPath, newFile: false, deletedFile: false, renamedFile: false, ...p });
  const list = [
    ch({ newPath: 'docs/用語集.md', newFile: true }),
    ch({ newPath: 'docs/仕様, 第2版.md' }),
    ch({ oldPath: 'docs/旧.md', newPath: 'docs/新.md', renamedFile: true }),
    ch({ newPath: 'docs/廃止.md', deletedFile: true }),
  ];

  it('状態と表示するパス（名前変更は「旧 → 新」）', () => {
    expect(list.map(changeKind)).toEqual(['追加', '変更', '名前変更', '削除']);
    expect(changeLabel(list[2])).toBe('docs/旧.md → docs/新.md');
    expect(changeLabel(list[0])).toBe('docs/用語集.md');
  });

  it('CSV は BOM 付き・CRLF で、渡した行（表示中の一覧）を 1 からの番号で書く', () => {
    const csv = mrChangesCsv(list);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual([
      'ファイル番号,変更ファイル,状態',
      '1,docs/用語集.md,追加',
      '2,"docs/仕様, 第2版.md",変更',
      '3,docs/旧.md → docs/新.md,名前変更',
      '4,docs/廃止.md,削除',
      '',
    ]);
    // 絞り込んで表示している行だけを渡すと、画面と同じく 1 から振り直す
    expect(mrChangesCsv([list[3]]).slice(1).split('\r\n')[1]).toBe('1,docs/廃止.md,削除');
    // 見出しで並べ替えたときは、画面の番号（並べ替えても変わらない）をそのまま書く
    const no = new Map(list.map((c, i) => [c, i + 1]));
    expect(mrChangesCsv([list[3], list[0]], (c) => no.get(c) ?? 0).slice(1).split('\r\n').slice(1, 3)).toEqual(['4,docs/廃止.md,削除', '1,docs/用語集.md,追加']);
  });

  it('端の差分で Alt+↓ / Alt+↑：既定は次のファイルの最初・前のファイルの最後の差分へ、設定で同じファイルの反対の端へ', () => {
    expect(defaultSettings('').gitlabMrDiffEnd).toBe('next');
    expect(mergeSettings({ gitlabMrDiffEnd: 'top' }, '').gitlabMrDiffEnd).toBe('top');
    expect(mergeSettings({ gitlabMrDiffEnd: 'x' }, '').gitlabMrDiffEnd).toBe('next');
    const view = src('../src/components/GitLabView.svelte');
    expect(view).toContain("if (app.settings.gitlabMrDiffEnd === 'top') return dir > 0 ? c?.first() : c?.last();");
    expect(view).toContain('selectRow(selectedChange + dir);');
    expect(view).toContain('next: () => stepDiff(1),');
    expect(view).toContain('prev: () => stepDiff(-1),');
    expect(view).toContain("queueMicrotask(() => (at === 'first' ? prevCtlOf()?.first() : prevCtlOf()?.last()));");
    expect(src('../src/components/PreviewPane.svelte')).toContain('atStart: () => changeEls.length === 0 || cur <= 0,');
    expect(src('../src/components/CodeDiffView.svelte')).toContain('return v.state.selection.main.head <= list[0].toB;');
    expect(src('../src/components/PreviewPane.svelte')).toContain('atEnd: () => changeEls.length === 0 || cur === changeEls.length - 1,');
    expect(src('../src/components/CodeDiffView.svelte')).toContain('return moved && v.state.selection.main.head >= list[list.length - 1].fromB;');
  });

  it('見出しのクリックで並べ替える（番号・状態・ファイル・コミット・コメント、同じ列で昇順と降順を切り替え）', () => {
    const view = src('../src/components/GitLabView.svelte');
    expect(view).toContain("type MrSortKey = 'no' | 'kind' | 'file' | 'commit' | 'notes';");
    expect(view).toContain('mrSort = mrSort.k === k ? { k, asc: !mrSort.asc } : { k, asc: true };');
    for (const k of ['no', 'kind', 'file', 'commit', 'notes']) expect(view).toContain(`onclick={() => sortMr('${k}')}`);
    // 列幅のつまみを押しても並べ替えない
    expect(view).toContain('onclick={(e) => e.stopPropagation()} ondblclick={(e) => (e.stopPropagation(), resetCol(key))}');
  });

  it('引用符・改行を含む値は囲み、Excel が数式として扱う値は先頭に \' を付ける', () => {
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    for (const v of ['+1', '-a.md', '@SUM(A1)']) expect(csvCell(v), v).toBe(`'${v}`);
    expect(csvCell(12)).toBe('12');
  });

  it('既定のファイル名（リポジトリ名・MR 番号・日付）', () => {
    expect(mrCsvFileName('grp/sub/docs', 12, new Date(2026, 11, 7))).toBe('docs_MR12_変更ファイル一覧_20261207.csv');
    expect(mrCsvFileName('', 3, new Date(2026, 0, 9))).toBe('gitlab_MR3_変更ファイル一覧_20260109.csv');
  });

  it('画面は番号の列と件数を出し、表示中の一覧を CSV に書き出す（保存先は Rust 側のダイアログ）', () => {
    const view = src('../src/components/GitLabView.svelte');
    expect(view).toContain('<td class="num">{mrNo.get(c)}</td>');
    expect(view).toContain('{mrCount}');
    expect(view).toContain('api.exportCsv(mrCsvFileName(tab.project, mr.mr.iid), mrChangesCsv(changes, (c) => mrNo.get(c) ?? 0))');
    expect(src('../src/lib/api.ts')).toContain("invoke<string | null>('export_csv', { defaultName, content, title })");
  });
});

describe('ツアー・ヘルプ・README', () => {
  it('ツアーに GitLab の手順があり、指す部品が GitLab 画面にある', () => {
    for (const sel of ['gitlab-file-area', 'gitlab-mr-area']) {
      expect(src('../src/components/Tour.svelte')).toContain(`[data-tour="${sel}"]`);
      expect(src('../src/components/GitLabView.svelte')).toContain(`data-tour="${sel}"`);
    }
  });

  it('GitLab を承認している間はステータスバーに表示する', () => {
    const bar = src('../src/components/StatusBar.svelte');
    expect(bar).toContain('外部通信：GitLab のみ許可中');
    expect(bar).toContain('外部通信：遮断中');
    expect(src('../src/components/GitLabView.svelte')).toMatch(/app\.gitlabApproved = status\.approved/);
    for (const p of ['../src/components/HelpView.svelte', '../release/README.md']) expect(src(p), p).toContain('GitLab のみ許可中');
  });

  it('ショートカット・使い方が説明されている', () => {
    for (const p of ['../src/components/HelpView.svelte', '../release/README.md', '../README.md', '../src/components/Tour.svelte']) {
      expect(src(p), p).toMatch(/Ctrl\s*\+\s*Shift\s*\+\s*G|Ctrl\+Shift\+G|<kbd>Shift<\/kbd>\+<kbd>G<\/kbd>/);
    }
    const rel = src('../release/README.md');
    for (const w of ['アクセストークン', 'ID とパスワード', '承認ダイアログ', 'マージリクエスト', 'フォルダツリー', 'read_api']) expect(rel).toContain(w);
  });
});

describe('GitLab のキャッシュ（PC に保存した一覧）', () => {
  it('既定はオン、設定に保存する', () => {
    expect(defaultSettings().gitlabCache).toBe(true);
    expect(mergeSettings({ gitlabCache: false }, '').gitlabCache).toBe(false);
  });
  it('設定のサーバーデータに、オン・オフと使用量・削除', () => {
    const v = src('../src/components/SettingsView.svelte');
    expect(v).toContain('<SettingsArt name="gitlab-cache" />');
    expect(v).toContain('onclick={clearCache}');
    expect(src('../src/lib/api.ts')).toContain("invoke<number>('gitlab_cache_clear')");
  });
});

describe('サーバーデータ（Git で受け取った一覧）', () => {
  const v = src('../src/components/SettingsView.svelte');
  it('Git での比較は既定でオン、Git の案内はまだ', () => {
    expect(defaultSettings().gitCompare).toBe(true);
    expect(defaultSettings().gitAsked).toBe(false);
    expect(mergeSettings({ gitCompare: false, gitAsked: true }, '')).toMatchObject({ gitCompare: false, gitAsked: true });
  });
  it('プロジェクトごとの削除と、すべて削除ができる', () => {
    expect(v).toContain("id: 'server', label: tl('サーバーデータ')");
    expect(v).toContain('deleteServer(r.id)');
    expect(v).toContain('deleteServer(null)');
  });
  it('はじめての起動で、Git が無いときだけ勧める', () => {
    const g = src('../src/lib/git.ts');
    expect(src('../src/App.svelte')).toContain('void suggestGit()');
    expect(g).toContain('if (app.settings.gitAsked) return');
    expect(g).toContain('if (g.usable) return');
  });
});

describe('左右個別指定のフォルダ比較', () => {
  const commits = [{ id: 'new' }, { id: 'old' }];
  it('最新のままならブランチ名、古いコミットを選んでいればハッシュで開く', () => {
    expect(folderRef({ ref: 'main', sha: 'new' }, commits)).toBe('main');
    expect(folderRef({ ref: 'main', sha: 'old' }, commits)).toBe('old');
    expect(folderRef({ ref: 'main', sha: '' }, [])).toBe('main');
    expect(folderRef({ ref: 'main', sha: 'x' }, [])).toBe('x');
  });
});

describe('MR のコミットメッセージを速く出す', () => {
  it('コミットメッセージの先読みは、中身の先読みを待たずに同時に始める', () => {
    const v = src('../src/components/GitLabView.svelte');
    const body = v.slice(v.indexOf('async function startPrefetch()'), v.indexOf('async function prefetchNotes('));
    // 中身の先読み（gitlabPrefetchFiles）を送る前に、コミットメッセージの先読みを始めている
    expect(body.indexOf('prefetchNotes(mr, nop)')).toBeGreaterThan(0);
    expect(body.indexOf('prefetchNotes(mr, nop)')).toBeLessThan(body.indexOf('api.gitlabPrefetchFiles('));
    expect(body).not.toMatch(/await prefetchNotes\(/);
    // ［中止］は両方を止める
    expect(v).toMatch(/function stopPrefetch\(\) \{[\s\S]*?notesJob\.cancel\(\)/);
  });
  it('先読み済みのファイルは待たずに求め、開いたファイルは先読みより先に受け取る', () => {
    const v = src('../src/components/GitLabView.svelte');
    expect(v).toMatch(/const ready = !!isNotesReady\(c\)/);
    expect(v).toMatch(/ready \? 0 : 400/);
    const g = src('../src-tauri/src/gitlab/git.rs');
    for (const name of ['pub fn blame(', 'pub fn blame_old(']) {
      const body = g.slice(g.indexOf(name), g.indexOf(name) + 600);
      // 歴史の受け取り（ensure_range / ensure_old）より前に、先読みを待たせる印を立てる
      expect(body.indexOf('Urgent::new'), name).toBeGreaterThan(0);
      expect(body.indexOf('Urgent::new'), name).toBeLessThan(body.search(/ensure_(range|old)\(/));
    }
  });
  it('足りない版の確認は、保存先の全部を並べず、要る ID だけを聞く（大きなリポジトリで数秒かからない）', () => {
    const g = src('../src-tauri/src/gitlab/git.rs');
    const body = g.slice(g.indexOf('fn absent('), g.indexOf('fn probe_dir('));
    expect(body).not.toMatch(/--batch-all-objects/);
    expect(body).toMatch(/GIT_ALTERNATE_OBJECT_DIRECTORIES/);
  });
  it('件名が手元にそろっているファイルは、件名と同時に中身を出す（あとから件名の行が差し込まれて行がずれない）', () => {
    const v = src('../src/components/GitLabView.svelte');
    const load = v.slice(v.indexOf('function loadPrev('), v.indexOf('function loadPrevNotes('));
    // 中身を出す 3 か所（覚えた中身・手元の中身・受け取った中身）は、すべて件名を待つ
    expect(load.match(/mrPrev = \{ key, \.\.\.(hit|v) \}/g)?.length).toBe(3);
    expect(load.match(/afterNotes\(key, /g)?.length).toBe(3);
    // 待つのは手元にそろっているときだけ・上限つき。一度求めた件名は覚えておき、選び直したときはすぐ出す
    const notes = v.slice(v.indexOf('function loadPrevNotes('), v.indexOf('function gitLensMenu('));
    expect(notes).toMatch(/if \(ready\) notesWait = /);
    expect(notes).toMatch(/if \(kept\) return void \(prevNotes = /);
    expect(v).toMatch(/Promise\.race\(\[w\.done, new Promise\(\(r\) => setTimeout\(r, NOTES_WAIT\)\)\]\)/);
  });
  it('件名を送ったら、左右の空きを必ず測り直させる（右だけの件名の分、行がずれない）', () => {
    const l = src('../src/lib/editor/commitLens.ts');
    for (const name of ['export function sendNotes(', 'export function sendLens(']) {
      const body = l.slice(l.indexOf(name), l.indexOf(name) + 400);
      expect(body, name).toMatch(/remeasure\(mv\)/);
    }
    expect(l).toMatch(/scheduleMeasure[\s\S]*?m\.call\(mv, true\)/);
  });
  it('GitLens の切り替えは、MR プレビューと比較オプションのツールバーからもできる', () => {
    expect(src('../src/components/GitLabView.svelte')).toMatch(/onclick=\{gitLensMenu\}/);
    expect(src('../src/components/Toolbar.svelte')).toMatch(/label: 'GitLens', icon: 'branch', children: gitLensItems\(\)/);
    const n = src('../src/lib/commitNotes.ts');
    for (const k of ['commitNotes', 'gitCodeLens', 'gitInlineBlame', 'gitLineFrame']) expect(n).toContain(`flip('${k}')`);
  });
});
