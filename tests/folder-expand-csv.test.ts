/**
 * フォルダ比較：片側のみのフォルダを押したときだけ展開・CSV 書き出し。
 * あわせて、履歴の取り違え（前のファイルの履歴が残る）を防ぐ仕組み。
 */
import { describe, it, expect } from 'vitest';
import { folderCompareCsv, folderCsvFileName, statusLabel } from '../src/lib/folderCsv';
import { frozen } from '../src/lib/bulk';
import type { FolderEntry } from '../src/lib/types';

const SRC = import.meta.glob('../src/**/*.{ts,svelte}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

const meta = { size: 0, modified: 0 };
const E = (relPath: string, status: FolderEntry['status'], isDir = false, message: string | null = null): FolderEntry => {
  const i = relPath.lastIndexOf('/');
  const name = relPath.slice(i + 1);
  return { relPath, name, folder: i < 0 ? '' : relPath.slice(0, i), ext: isDir ? '' : (name.split('.').pop() ?? ''), isDir, status, left: status === 'rightOnly' ? null : meta, right: status === 'leftOnly' ? null : meta, message };
};

describe('比較結果の文言', () => {
  it('画面と CSV で同じ', () => {
    expect(statusLabel(E('a.md', 'different'))).toBe('差異あり');
    expect(statusLabel(E('img', 'identical', true))).toBe('フォルダ内はすべて同一');
    expect(statusLabel(E('a.md', 'identical'))).toBe('同一');
    expect(statusLabel(E('old', 'leftOnly', true))).toBe('左のみ');
    expect(statusLabel(E('x.md', 'error', false, '読めません'))).toBe('エラー: 読めません');
    expect(src('components/FolderCompareView.svelte')).toContain('{statusLabel(e)}');
  });
});

describe('CSV 書き出し', () => {
  const csv = folderCompareCsv([E('docs/a.md', 'different'), E('docs/廃止', 'leftOnly', true), E('docs/廃止/=SUM(1).md', 'leftOnly'), E('新規, "資料".md', 'rightOnly')]);
  it('Excel で開けるよう BOM 付き・CRLF', () => {
    expect(csv.startsWith('﻿番号,相対パス,名前,フォルダ,種類,比較結果,拡張子\r\n')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.split('\r\n')).toHaveLength(6);
  });
  it('表示の順に番号を付け、種類と比較結果を出す', () => {
    const rows = csv.slice(1).split('\r\n');
    expect(rows[1]).toBe('1,docs/a.md,a.md,docs,ファイル,差異あり,md');
    expect(rows[2]).toBe('2,docs/廃止,廃止,docs,フォルダ,左のみ,');
  });
  it('画面の番号（並べ替えても変わらない）を渡すと、その番号で書く', () => {
    const list = [E('b.md', 'different'), E('a.md', 'leftOnly')];
    const no = new Map([[list[0], 2], [list[1], 1]]);
    expect(folderCompareCsv(list, (e) => no.get(e) ?? 0).slice(1).split('\r\n').slice(1, 3).map((r) => r.split(',')[0])).toEqual(['2', '1']);
    const v = src('components/FolderCompareView.svelte');
    expect(v).toContain("{ k: 'no', label: tl('番号'), def: '64px', min: 48 },");
    expect(v).toContain("case 'no':");
  });
  it('数式として動かない・カンマや引用符を含んでも崩れない', () => {
    expect(csv).toContain(",'=SUM(1).md,");
    expect(csv).toContain('"新規, ""資料"".md"');
  });
  it('既定のファイル名', () => {
    const d = new Date(2026, 11, 8);
    expect(folderCsvFileName(null, d)).toBe('フォルダ比較_20261208.csv');
    expect(folderCsvFileName({ project: 'grp/docs', left: '1a2b3c4d5e6f', right: '9f8e7d6c5b4a' }, d)).toBe('docs_フォルダ比較_1a2b3c4d_9f8e7d6c_20261208.csv');
  });
  it('表示中の一覧（絞り込み・並べ替えのまま）を保存先を選んで書き出す', () => {
    const v = src('components/FolderCompareView.svelte');
    expect(v).toContain('const list = buildRows(new Set()).filter((r) => !r.synth).map((r) => r.e);');
    expect(v).toContain('api.exportCsv(name, folderCompareCsv(list, (e) => no.get(e) ?? 0))');
  });
});

describe('片側のみのフォルダの中：Git なら一度に、Git が無ければ押したときだけ', () => {
  const st = src('lib/state/app.svelte.ts');
  const v = src('components/FolderCompareView.svelte');
  it('Git なら中のファイルまで一度に受け取り、階層を全部開いて出す', () => {
    // 左右の中身がすべて同じフォルダだけは、閉じて 1 行にする
    expect(v).toContain("r.entries.filter((e) => e.isDir && e.status === 'identical')");
    // フォルダのダブルクリックは開く・閉じる（GitLab と通信しない）
    expect(v).toContain('if (row?.kids) toggleDir(row);');
    // 閉じているフォルダの中も CSV に書き出す
    expect(v).toContain('buildRows(new Set()).filter((r) => !r.synth)');
    for (const n of ['ツリー表示', '差異がある項目', '左のみの項目', '右のみの項目', '同一の項目', '空フォルダの表示', 'すべてのサブフォルダ', '差異があるフォルダ', '同一のフォルダ', 'すべてのサブフォルダを折りたたむ']) expect(v, n).toContain(`'${n}'`);
    // 表示の切り替えは、ツールバーとメニューバーの［表示］にまとめる（画面には並べない）
    expect(v).not.toContain('class="filts"');
    expect(src('components/Toolbar.svelte')).toContain('app.controller()?.viewMenu?.()');
    expect(src('components/MenuBar.svelte')).toContain('c.viewMenu()');
    // 差異を隠しても、差異のあるフォルダを「同一」に見せない（絞り込み前の結果から決める）
    expect(v).toContain("n.status = own ?? (changed.has(n.path) ? 'different' : 'identical');");
    expect(v).toContain('for (const e of tab.result?.entries ?? [])');
    // 比較結果の印は、アイコンの左下に重ねる
    expect(v).toContain('<StatusMark status={e.status} dir={e.isDir} />');
    // 項目の数はステータスバーに出す
    expect(src('components/StatusBar.svelte')).toContain("tl('項目：{n}");
    // 名前で絞り込んでいる間は、閉じたフォルダの中も探す
    expect(v).toContain('new Set(finding ? foundClosed : collapsed)');
    // 絞り込んでも、消えた・増えたフォルダは「左のみ」「右のみ」のまま
    expect(v).toContain('const own = side ?? sideOf.get(n.path) ?? null;');
    // 受け取り済みなら、取得のボタンを出さない
    expect(v).toContain('!tab.result?.complete && e.isDir');
  });
  it('フォルダを移っても、ブランチの最新を問い合わせ直さない', () => {
    expect(st).toContain('await this.runFolderCompare(id, at);');
    expect(st).toContain('at?.l || g.leftRef.trim(), at?.r || g.rightRef.trim()');
  });
  it('フォルダのアドレスバーは横幅いっぱいで、深いパスは末尾を見せる', () => {
    expect(v).toContain('<div class="addr">');
    expect(v).toContain('use:showEnd={glPath}');
    expect(v).toMatch(/\.gpath \{\s*flex: 1;/);
  });
  it('Git が無いときは、比べるときに中身を読まない（展開は押したときだけ）', () => {
    expect(st).toContain('async expandGitLabFolders(id: string, rels: string[])');
    expect(v).toContain('expand([e.relPath])');
    expect(v).toContain('すべてのファイルを表示');
    // 一度に多くを取りにいく前に確認する
    expect(v).toMatch(/rels\.length > 1 && !\(await app\.confirm\(/);
  });
  it('10 万件あっても、一覧に足せて軽い', () => {
    const many = Array.from({ length: 200_000 }, (_, i) => E(`d/${i}.md`, 'leftOnly'));
    expect(frozen([E('a.md', 'identical')].concat(...[many])).length).toBe(200_001);
    const body = st.slice(st.indexOf('async expandGitLabFolders'), st.indexOf('async runFolderCompare'));
    // push(...) は件数が多いと「Maximum call stack size exceeded」になる
    expect(body).not.toContain('entries.push(');
    expect(body).toContain('result.entries = frozen(result.entries.concat(...pending.map((p) => p.files)));');
    // 中身まで見張らない（比較の結果・MR の変更ファイル・ファイルの一覧）
    expect(st).toContain('entries: frozen(r.entries)');
    expect(src('components/GitLabView.svelte')).toContain('changes: frozen(r.changes)');
    expect(src('components/GitLabFreeCompare.svelte')).toContain('files[key] = frozen(');
    // MR の一覧は見えている行だけを描く
    expect(src('components/GitLabView.svelte')).toContain('changes.slice(mrFrom, mrTo)');
  });
  it('1 件ずつ順に取得する（並列で叩かない）', () => {
    const body = st.slice(st.indexOf('async expandGitLabFolders'), st.indexOf('async runFolderCompare'));
    expect(body).toContain('for (const d of dirs) {');
    expect(body).toContain('await api.gitlabFolderFiles(');
    expect(body).not.toContain('Promise.all');
  });
  it('中止・比べ直しのあとの結果は捨て、中止しても出せた分は残す', () => {
    const body = st.slice(st.indexOf('async expandGitLabFolders'), st.indexOf('async runFolderCompare'));
    expect(body).toContain('if (!job.isCurrent(op) || t.result !== result) return;');
    expect(st).toContain("if (t.expanding) t.expanding = false;\n    else if (!t.result) t.error =".replace(/\n/g, st.includes('\r\n') ? '\r\n' : '\n'));
  });
  it('比べ直すと展開済みは空に戻る', () => {
    const run = st.slice(st.indexOf('async runFolderCompare'));
    expect(run.slice(0, 900)).toContain('t.expanded = [];');
  });
  it('ツアーで フォルダ比較・左右を個別に指定・マージリクエスト を案内する（どれも 60 文字以内）', () => {
    const tour = src('components/Tour.svelte');
    for (const sel of ['gitlab-free-area', 'gitlab-mr-area', 'folder-compare']) expect(tour).toContain(`sel: '[data-tour="${sel}"]'`);
    expect(tour).toMatch(/text: tl\('[^']*フォルダはダブルクリックで開閉[^']*［表示］[^']*'/);
    expect(tour).toMatch(/text: tl\('[^']*［右へ］［左へ］[^']*'/);
    for (const m of tour.matchAll(/text: (?:tl\()?'([^']*)'/g)) expect(m[1].length, m[1]).toBeLessThanOrEqual(60);
    // サンプルの画面は通信しない
    const st = src('lib/state/app.svelte.ts');
    expect(st).toContain("if (need === 'gitlab-folder') {");
    expect(st).toMatch(/async runFolderCompare[\s\S]{0,300}if \(t\.demo\) return/);
    expect(src('components/GitLabFreeCompare.svelte')).toContain('if (tab.demo) {');
  });
  it('ふだん使わない言葉（中身を出す・版）を画面に出さない', () => {
    for (const p of ['components/FolderCompareView.svelte', 'components/HelpView.svelte', 'components/Tour.svelte', 'lib/folderCsv.ts']) {
      expect(src(p), p).not.toMatch(/中身を出す|中身をすべて出す|中身はすべて同じ|中身を表示中/);
    }
  });
  it('GitLab への接続は承認つきの他の取得と同じ扱い', () => {
    expect(src('lib/api.ts')).toContain("invoke<FolderEntry[]>('gitlab_folder_files'");
    expect(src('lib/devmock.ts')).toMatch(/const net = \[[^\]]*'gitlab_folder_files'/);
  });
});

describe('ファイルの履歴：前のファイルの履歴を残さない', () => {
  it('履歴タブ：取得前に消し、待つ間に選び直したら古い結果を捨てる', () => {
    const g = src('components/GitLabView.svelte');
    expect(g).toContain('if (!more) clearHistory();');
    expect(g).toContain("if (!r || tab.project !== project || tab.ref !== ref || tab.filePath.trim() !== path || histBase !== base) return;");
  });
  it('左右を個別に指定：同じく取得前に消し、古い結果を捨てる', () => {
    const f = src('components/GitLabFreeCompare.svelte');
    const body = f.slice(f.indexOf('async function loadCommits'));
    expect(body.slice(0, 1500)).toMatch(/commits\[k\] = \[\]/);
  });
});
