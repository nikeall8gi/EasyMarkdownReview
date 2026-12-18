/**
 * 履歴・ブランチの流れ：列の幅・絞り込み・日時の新しい順・今のブランチを左端に・プロジェクト切り替え。
 */
import { describe, it, expect } from 'vitest';
import { dateOrder, layoutGraph, simplifyGraph } from '../src/lib/gitGraph';
import { emptyCommitFilter, fmtCommitDate, isFiltering, matchCommit } from '../src/lib/commitFilter';
import { COL_MAX, COL_MIN, sanitizeColWidths } from '../src/lib/colWidths';
import { defaultSettings, mergeSettings } from '../src/lib/settings';
import type { GitLabCommit } from '../src/lib/types';

const SRC = import.meta.glob('../src/**/*.{ts,svelte}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

const C = (id: string, ...parentIds: string[]) => ({ id, parentIds });
const commit = (o: Partial<GitLabCommit>): GitLabCommit => ({ id: 'abcdef1234', shortId: 'abcdef12', title: '', authorName: '', committedDate: '2024-05-01T10:30:00', ...o });

describe('絞り込み（日時・作成者・内容）', () => {
  const c = commit({ title: 'Fix 用語集の誤字', authorName: '佐藤 花子', committedDate: '2024-05-01T10:30:00' });
  it('空なら絞り込まない', () => {
    expect(isFiltering(undefined)).toBe(false);
    expect(isFiltering(emptyCommitFilter())).toBe(false);
    expect(isFiltering({ date: ' ', author: '', text: '' })).toBe(false);
    expect(matchCommit(c, emptyCommitFilter())).toBe(true);
  });
  it('日時は画面の表示で探す（ハイフンでも書ける）', () => {
    expect(fmtCommitDate('2024-05-01T10:30:00')).toBe('2024/05/01 10:30');
    expect(matchCommit(c, { date: '2024/05', author: '', text: '' })).toBe(true);
    expect(matchCommit(c, { date: '2024-05-01', author: '', text: '' })).toBe(true);
    expect(matchCommit(c, { date: '10:30', author: '', text: '' })).toBe(true);
    expect(matchCommit(c, { date: '2024/06', author: '', text: '' })).toBe(false);
  });
  it('作成者・内容は大文字小文字を区別せず、空白で区切るとすべてを含むもの', () => {
    expect(matchCommit(c, { date: '', author: '佐藤', text: '' })).toBe(true);
    expect(matchCommit(c, { date: '', author: '鈴木', text: '' })).toBe(false);
    expect(matchCommit(c, { date: '', author: '', text: 'fix 誤字' })).toBe(true);
    expect(matchCommit(c, { date: '', author: '', text: 'fix 追加' })).toBe(false);
  });
  it('内容はハッシュ・ブランチ名でも探せる', () => {
    expect(matchCommit(c, { date: '', author: '', text: 'abcdef12' })).toBe(true);
    expect(matchCommit(c, { date: '', author: '', text: 'develop' }, ['develop'])).toBe(true);
    expect(matchCommit(c, { date: '', author: '', text: 'develop' })).toBe(false);
  });
  it('条件は全部満たすものだけ', () => {
    expect(matchCommit(c, { date: '2024', author: '佐藤', text: '誤字' })).toBe(true);
    expect(matchCommit(c, { date: '2024', author: '鈴木', text: '誤字' })).toBe(false);
  });
});

describe('列の幅', () => {
  it('設定の値は数だけ・範囲内に収める', () => {
    expect(sanitizeColWidths(undefined)).toEqual({});
    expect(sanitizeColWidths([1, 2])).toEqual({});
    expect(sanitizeColWidths({ 'hist.date': 10, 'graph.flow': 99999, 'graph.text': 240.4, bad: 100, 'x.y': 'a', 'a.b': NaN })).toEqual({
      'hist.date': COL_MIN,
      'graph.flow': COL_MAX,
      'graph.text': 240,
    });
  });
  it('既定：幅は保存しない・今のブランチを左端に置く。壊れた値は直す', () => {
    const d = defaultSettings();
    expect(d.gitlabColWidths).toEqual({});
    expect(d.gitlabGraphPin).toBe(true);
    const m = mergeSettings({ gitlabColWidths: { 'hist.date': 'x', 'hist.author': 200 }, gitlabGraphPin: false }, '');
    expect(m.gitlabColWidths).toEqual({ 'hist.author': 200 });
    expect(m.gitlabGraphPin).toBe(false);
    expect(mergeSettings({ gitlabColWidths: null }, '').gitlabColWidths).toEqual({});
  });
  it('履歴・ブランチの流れの列は見出しの右端をドラッグで変えられ、ダブルクリックで戻る', () => {
    const v = src('components/GitLabView.svelte');
    for (const k of ['hist.hash', 'hist.date', 'hist.author', 'hist.text', 'graph.flow', 'graph.text', 'graph.date', 'graph.author', 'mr.no', 'mr.kind', 'mr.file', 'mr.notes']) {
      expect(v).toContain(`grip('${k}')`);
    }
    expect(v).toMatch(/class="colgrip"[^>]*onpointerdown=\{\(e\) => startCol\(e, key\)\}[^\n]*ondblclick=\{\(e\) => \(e\.stopPropagation\(\), resetCol\(key\)\)\}/);
    expect(v).toContain('table-layout: fixed');
  });
});

describe('今のブランチを一番左の列に置く', () => {
  // main: m ← a、develop: d2 ← d1 ← a（develop は main から分かれた）
  const commits = [C('d2', 'd1'), C('m', 'a'), C('d1', 'a'), C('a')];
  const heads = { d2: ['develop'], m: ['main'] };
  it('指定しなければ main が左', () => {
    const { rows } = layoutGraph(commits, heads);
    expect(rows[1].lane).toBe(0); // m
    expect(rows[0].lane).toBeGreaterThan(0); // d2
  });
  it('develop を指定すると develop の流れ（親をたどった全体）が左の 1 本になる', () => {
    const { rows } = layoutGraph(commits, heads, 'develop');
    expect([rows[0].lane, rows[2].lane, rows[3].lane]).toEqual([0, 0, 0]);
    expect(rows[0].branch).toBe('develop');
    expect(rows[1].lane).toBeGreaterThan(0); // main は右へ
  });
  it('一覧に無いブランチを指定しても崩れない', () => {
    expect(layoutGraph(commits, heads, 'feature/none').rows.map((r) => r.lane)).toEqual(layoutGraph(commits, heads).rows.map((r) => r.lane));
  });
});

describe('一部のコミットだけを図にする（線のつなぎ直し）', () => {
  it('隠したコミットを飛ばして、見えるコミットどうしをつなぐ', () => {
    const all = [C('d', 'c'), C('c', 'b'), C('b', 'a'), C('a')];
    const s = simplifyGraph(all, new Set(['d', 'b']), { d: ['main'] });
    expect(s.commits).toEqual([C('d', 'b'), C('b')]);
    expect(s.heads).toEqual({ d: ['main'] });
  });
  it('マージ：隠した側の枝の先にある見えるコミットにつなぐ（同じ親は 1 つに）', () => {
    // m は a2 と f のマージ。f・a2 は隠す、どちらも a から
    const all = [C('m', 'a2', 'f'), C('f', 'a'), C('a2', 'a'), C('a')];
    const s = simplifyGraph(all, new Set(['m', 'a']));
    expect(s.commits).toEqual([C('m', 'a'), C('a')]);
  });
  it('読み込んでいない親はそのまま残す（図では下へ続く線）', () => {
    const all = [C('b', 'a'), C('a', 'zz')];
    expect(simplifyGraph(all, new Set(['b'])).commits).toEqual([C('b', 'zz')]);
  });
  it('ブランチの先頭が隠れたら、たどった先の見えるコミットに名前を移す（列の割り当て用）', () => {
    const all = [C('f2', 'f1'), C('f1', 'a'), C('a')];
    const s = simplifyGraph(all, new Set(['f1', 'a']), { f2: ['feature/x'], a: ['main'] });
    expect(s.heads).toEqual({ f1: ['feature/x'], a: ['main'] });
    const { rows } = layoutGraph(s.commits, s.heads);
    expect(rows[0].branch).toBe('feature/x');
  });
  it('元の一覧は書き換えない', () => {
    const all = [C('b', 'a'), C('a')];
    simplifyGraph(all, new Set(['b']));
    expect(all[0].parentIds).toEqual(['a']);
  });
});

describe('ブランチの流れ：日時の新しい順', () => {
  const T = (id: string, date: string, ...parentIds: string[]) => ({ id, parentIds, committedDate: date });
  it('サーバーの順がばらばらでも、日時の新しい順に並べ直す', () => {
    // 同じ日の中で時刻が古い順に返ってきた
    const list = [T('a', '2026-12-08T09:00:00+09:00'), T('b', '2026-12-08T12:00:00+09:00'), T('c', '2026-12-07T18:00:00+09:00'), T('d', '2026-12-08T15:00:00+09:00')];
    expect(dateOrder(list).map((c) => c.id)).toEqual(['d', 'b', 'a', 'c']);
  });
  it('子は必ず親より上（親の日時が新しくても）', () => {
    const list = [T('p', '2026-12-08T12:00:00Z'), T('k', '2026-12-08T10:00:00Z', 'p'), T('x', '2026-12-08T11:00:00Z')];
    const ids = dateOrder(list).map((c) => c.id);
    expect(ids.indexOf('k')).toBeLessThan(ids.indexOf('p'));
    expect(ids).toHaveLength(3);
  });
  it('日時が同じものは元の順のまま・一覧の外の親は無視・元の一覧は書き換えない', () => {
    const list = [T('a', '2026-12-08T10:00:00Z', 'zz'), T('b', '2026-12-08T10:00:00Z')];
    expect(dateOrder(list).map((c) => c.id)).toEqual(['a', 'b']);
    expect(list.map((c) => c.id)).toEqual(['a', 'b']);
  });
  it('ブランチの流れとファイルの履歴に使い、「このファイル」「すべて」の切り替えは無い', () => {
    const v = src('components/GitLabView.svelte');
    expect(v).toContain('tab.graph = dateOrder(g.list);');
    expect(v).toContain('tab.commits = dateOrder(c.list);');
    expect(v).not.toContain('setGraphScope');
    expect(v).not.toContain('loadGraphFile');
    expect(v).toContain("layoutGraph(s.commits, s.heads, app.settings.gitlabGraphPin ? tab.ref : '')");
    expect(src('lib/api.ts')).not.toContain('gitlab_file_commits_all');
  });
});

describe('左右を個別に指定：プロジェクトを開き直したとき', () => {
  it('左右の選択を新しいプロジェクトの既定のブランチに戻し、前の一覧を消す', () => {
    const v = src('components/GitLabView.svelte');
    const op = v.slice(v.indexOf('async function openProject'), v.indexOf('/** 左右を個別に指定の画面'));
    expect(op).toContain("tab.free = { l: { ref: tab.ref, path: '', sha: '' }, r: { ref: tab.ref, path: '', sha: '' } };");
    expect(op).toContain('freeView?.reset();');
    expect(op).toContain('tab.graph = undefined;');
  });
  it('フォルダ・ファイルの一覧はプロジェクトごとに分けて覚え、古い結果は捨てる', () => {
    const f = src('components/GitLabFreeCompare.svelte');
    expect(f).toContain('const fkey = (ref: string) => `${tab.project}\\n${ref}`;');
    expect(f).toContain('const lkey = (ref: string, d: string) => `${tab.project}\\n${ref}\\n${d}`;');
    expect(f).not.toMatch(/files\[ref\]/);
    expect(f).toMatch(/export function reset\(\) \{[\s\S]*?job\.cancel\(\);[\s\S]*?files = \{\};[\s\S]*?levels = \{\};[\s\S]*?tab\.free = \{ l: blank\(\), r: blank\(\) \};/);
    expect(f).toMatch(/tab\.project !== project \|\| side\(k\)\.ref !== ref/);
  });
});

describe('左右を個別に指定：ブランチを変えたとき', () => {
  const f = src('components/GitLabFreeCompare.svelte');
  it('その側のファイル・コミットを空にする（前のデータは残さない）', () => {
    const pick = f.slice(f.indexOf('function pickRef'), f.indexOf('async function openFiles'));
    expect(pick).toContain("s.path = '';");
    expect(pick).toContain("s.sha = '';");
    expect(pick).toContain('commits[k] = [];');
    expect(pick).toContain('more[k] = { page: 1, has: false };');
    // 同じブランチを選び直しただけなら何もしない
    expect(pick).toContain('if (s.ref === ref) return;');
    // 新しいブランチの履歴を勝手に取りに行かない
    expect(pick).not.toContain('loadCommits');
  });
  it('ファイルの一覧は、まだ選んでいなければ先頭のフォルダから（反対側のフォルダへは飛ばない）', () => {
    const of = f.slice(f.indexOf('async function openFiles'), f.indexOf('function closeFiles'));
    // 選んだのがフォルダなら、そのフォルダの中から
    expect(of).toContain('dir = side(k).dir ? side(k).path : parentFolder(side(k).path);');
    expect(of).not.toContain("side(k === 'l' ? 'r' : 'l').path");
  });
});

describe('左右を個別に指定：左右へ写す', () => {
  const f = src('components/GitLabFreeCompare.svelte');
  const copy = f.slice(f.indexOf('// ---- 左右へ写す'), f.indexOf('function onKey'));
  it('ブランチだけ・ファイルだけ・すべてを、左右どちらへも写せる', () => {
    for (const w of ['all', 'ref', 'file']) expect(f).toContain(`{@render copy(k, '${w}')}`);
    expect(copy).toContain("if (what !== 'file') o.ref = s.ref;");
    expect(copy).toMatch(/if \(what !== 'ref' && \(s\.path \|\| s\.dir\)\)/);
  });
  it('続けて押しても取得は 1 回。前に取った履歴があれば通信しない', () => {
    expect(copy).toContain('clearTimeout(copyTimer);');
    expect(copy).toMatch(/loadSides\([^;]*, true\), 600\)/);
  });
});

describe('フォルダのアイコンはいつもの黄色', () => {
  it('GitLab のツリー・左右を個別に指定の一覧・フォルダ比較で同じ色', () => {
    expect(src('components/GitLabView.svelte')).toContain('<Icon name="folder" size={16} class="ic-folder" />');
    expect(src('components/GitLabFreeCompare.svelte')).toContain("class={o.kind === 'dir' ? 'ic-folder' : ''}");
    expect(src('components/StatusMark.svelte')).toContain("class={dir ? 'ic-folder' : ''}");
  });
});

describe('GitLab のフォルダ比較：変わったフォルダだけ読む', () => {
  it('中身がすべて同じフォルダは「フォルダ内はすべて同一」の 1 行', () => {
    expect(src('lib/folderCsv.ts')).toContain("e.isDir && e.status === 'identical' ? tl('フォルダ内はすべて同一') : tl(STATUS_LABEL[e.status])");
    expect(src('components/FolderCompareView.svelte')).toContain('{statusLabel(e)}');
  });
});
