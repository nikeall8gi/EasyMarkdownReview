/**
 * GitLab の MR のコメントの取り込み：比較の行へ付ける・二重に入れない・GitLab へは送らない。
 */
import { describe, it, expect } from 'vitest';
import { countByFile, generalThreads, isGitLabSource, mrSourceName, threadPlace, toComments } from '../src/lib/mrComments';
import { mergeImported } from '../src/lib/importMd';
import type { GitLabMrNote, GitLabMrThread, ReviewComment } from '../src/lib/types';

const SRC = import.meta.glob('../src/**/*.{ts,svelte}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

const HEAD = 'b'.repeat(40);
const note = (id: number, body: string, o: Partial<GitLabMrNote> = {}): GitLabMrNote => ({
  id,
  body,
  author: { name: `人${id}`, username: `u${id}` },
  createdAt: `2026-12-0${id % 9 || 1}T00:00:00Z`,
  updatedAt: '',
  resolvable: true,
  resolved: false,
  position: null,
  ...o,
});
const at = (oldLine: number | null, newLine: number | null, headSha = HEAD, path = 'docs/a.md') => ({ oldPath: path, newPath: path, oldLine, newLine, headSha });
const threads: GitLabMrThread[] = [
  { id: 'd1', notes: [note(1, '根拠は？', { position: at(null, 2) }), note(2, '追記しました')] },
  { id: 'd2', notes: [note(3, '旧版の表現', { position: at(1, null), resolved: true })] },
  { id: 'd3', notes: [note(4, '前の版へ', { position: at(3, 3, 'c'.repeat(40)) })] },
  { id: 'd4', notes: [note(5, '全体 OK')] },
  { id: 'd5', notes: [note(6, '別のファイル', { position: at(null, 1, HEAD, 'docs/b.md') })] },
];
const MR = { project: 'grp/repo', iid: 7, headSha: HEAD };
const TEXT = '一行目\n二行目\n三行目\n';

describe('コメントの場所', () => {
  it('変更後の行は右、変更前だけの行は左、行のないものは MR 全体', () => {
    expect(threadPlace(threads[0])).toEqual({ side: 'right', path: 'docs/a.md', line: 2 });
    expect(threadPlace(threads[1])).toEqual({ side: 'left', path: 'docs/a.md', line: 1 });
    expect(threadPlace(threads[2])?.side).toBe('right');
    expect(threadPlace(threads[3])).toBeNull();
    expect(generalThreads(threads).map((t) => t.id)).toEqual(['d4']);
  });
  it('ファイルごとの数', () => {
    const m = countByFile(threads);
    expect(m.get('docs/a.md')).toBe(3);
    expect(m.get('docs/b.md')).toBe(1);
  });
});

describe('アプリのコメントへの変換', () => {
  const right = toComments(threads, 'right', 'docs/a.md', TEXT, MR, '指摘');
  const left = toComments(threads, 'left', 'docs/a.md', TEXT, MR, '指摘');
  it('側とファイルの合うものだけ、その行と行の内容を付ける', () => {
    expect(right.map((c) => c.id)).toEqual(['gitlab:grp/repo!7:d1', 'gitlab:grp/repo!7:d3']);
    expect(left.map((c) => c.id)).toEqual(['gitlab:grp/repo!7:d2']);
    expect(right[0]).toMatchObject({ side: 'right', lineStart: 2, lineEnd: 2, quote: '二行目', author: '人1', body: '根拠は？', status: 'open', categoryName: '指摘' });
  });
  it('返信は対応内容、解決済みは対応済み', () => {
    expect(right[0]).toMatchObject({ response: '人2：追記しました', respondedBy: '人2' });
    expect(left[0].status).toBe('done');
    expect(left[0].response).toBeUndefined();
  });
  it('MR の前のコミットに付いたコメントは、そのことを書き添える', () => {
    expect(right[1].body).toContain('前のコミットに付いたコメント');
    expect(right[0].body).not.toContain('前のコミット');
  });
  it('2 回取り込んでも増えず、解決・返信の変化だけ反映する', () => {
    const list: ReviewComment[] = [];
    let n = 0;
    const opts = { sourceName: mrSourceName(7), newId: () => `c${++n}`, categoryIdOf: () => 'issue' };
    const target = { side: 'right' as const, path: 'gitlab:x', fileName: 'a.md', text: TEXT };
    expect(mergeImported(list, right, target, opts).added).toBe(2);
    expect(list[0]).toMatchObject({ importedFrom: 'GitLab !7', sourceId: 'gitlab:grp/repo!7:d1', lineStart: 2 });
    expect(isGitLabSource(list[0].importedFrom)).toBe(true);
    const again = toComments([{ ...threads[0], notes: threads[0].notes.map((x) => ({ ...x, resolved: true })) }, threads[2]], 'right', 'docs/a.md', TEXT, MR, '指摘');
    const r = mergeImported(list, again, target, opts);
    expect([r.added, r.updated, list.length]).toEqual([0, 1, 2]);
    expect(list[0].status).toBe('done');
  });
});

describe('画面：押したときだけ取り、GitLab へは送らない', () => {
  const gl = src('components/GitLabView.svelte');
  it('取得は［コメント取得］の 1 か所だけ（比較を開くたびには取りに行かない）', () => {
    expect(gl.match(/api\.gitlabMrDiscussions\(/g)?.length).toBe(1);
    expect(gl).toContain('onclick={loadMrComments}');
    expect(gl).toMatch(/if \(my === epoch && tab\.mrThreads && tab\.mr === mr\) applyMrComments\(tab\.mrThreads\)/);
  });
  it('MR の一覧はコメントの件数を出すだけで、コメントは取りに行かない', () => {
    expect(gl).toMatch(/\{#if m\.userNotesCount\}<span class="notes"/);
    const load = gl.slice(gl.indexOf('async function loadMrs'), gl.indexOf('async function openMr'));
    expect(load).not.toContain('gitlabMrDiscussions');
  });
  it('MR を選び直すと、前の MR のコメントは使わない', () => {
    expect(gl).toMatch(/tab\.mr = r \? \{ \.\.\.r, changes: frozen\(r\.changes\) \} : null;\s*tab\.mrThreads = null;/);
  });
  it('押した MR はすぐ選んだ状態にし、読み込み中は前の MR を出さない（同じ MR を押し直しても読み込み直さない）', () => {
    expect(gl).toContain('class:sel={(mrLoading ? mrLoading.iid : tab.mr?.mr.iid) === m.iid}');
    expect(gl).toMatch(/\{#if mrLoading\}[\s\S]*?変更されたファイルを読み込んでいます[\s\S]*?\{:else if tab\.mr\}/);
    expect(gl).toContain('if (mrLoading?.iid === iid || demoOnly()) return;');
    // 別の MR を押した・中止したときは、古い結果を使わない
    expect(gl).toContain('if (mrLoading?.iid !== iid) return;');
    expect(gl).toMatch(/function cancelLoad\(\) \{[\s\S]*?mrLoading = null;/);
  });
  it('Rust 側は GET のコマンドだけ（書き込みのコマンドはない）', () => {
    expect(src('lib/api.ts')).toContain("invoke<GitLabMrThread[]>('gitlab_mr_discussions', { project, iid })");
    expect(Object.keys(SRC).some((k) => /gitlab_(post|create|add)_?note/i.test(SRC[k]))).toBe(false);
  });
  it('コメント一覧に GitLab の印', () => {
    expect(src('components/CommentsPanel.svelte')).toContain('isGitLabSource(c.importedFrom)');
  });
});
