/**
 * コミットメッセージの表示（MR の差分一覧・差分の箇所・カーソルのある行）。
 * Git で求める部分は src-tauri/tests/gitlab_git.rs（範囲のコミットと blame・2 回目は通信しない）で確かめる
 */
import { describe, expect, it } from 'vitest';
import { EditorState, EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { MergeView } from '@codemirror/merge';
import { i18n } from '../src/lib/i18n.svelte';
import { ago, blockText, commitsOfLines, rangeOfPaths, rememberRange, noteText, type BlameNotes } from '../src/lib/commitNotes';
import { commitLens, setLensOpts, setNotes } from '../src/lib/editor/commitLens';
import { gitlabDocPath, NULL_SHA } from '../src/lib/api';
import type { GitLabCommit } from '../src/lib/types';

const commit = (n: number, title: string, date: string): GitLabCommit => ({ id: String(n).repeat(40), shortId: String(n).repeat(8), title, authorName: '佐藤 花子', committedDate: date });
const A = commit(1, '二行目を直す', '2026-12-01T10:00:00+09:00');
const B = commit(2, '四行目を足す', '2026-12-03T10:00:00+09:00');
const notes: BlameNotes = { commits: [A, B], lines: [-1, 0, -1, 1] };

describe('行ごとのコミット', () => {
  it('範囲より前からある行（-1）は数えず、新しい順・重なりなしで返す', () => {
    expect(commitsOfLines(notes, 1, 1)).toEqual([]);
    expect(commitsOfLines(notes, 1, 4).map((c) => c.title)).toEqual(['四行目を足す', '二行目を直す']);
    expect(commitsOfLines(notes, 2, 2).map((c) => c.title)).toEqual(['二行目を直す']);
    // 行の数を超えても落ちない
    expect(commitsOfLines(notes, 4, 9).length).toBe(1);
  });

  it('ブロックの見出しは、いちばん新しいコミットと「ほか n 件」', () => {
    const now = new Date('2026-12-05T10:00:00+09:00').getTime();
    expect(ago(B.committedDate, now)).toBe('2 日前');
    expect(ago('2026-12-05T09:58:00+09:00', now)).toBe('2 分前');
    expect(ago('2025-12-01T10:00:00+09:00', now)).toBe('1 年前');
    expect(ago('読めない')).toBe('');
    expect(blockText([B, A])).toMatch(/^四行目を足す · 佐藤 花子 · .+（ほか 1 件）$/);
    expect(blockText([])).toBe('');
    expect(noteText(A)).toMatch(/^二行目を直す · 佐藤 花子/);
  });

  it('英語では単数・複数を言い分ける（1 day ago / 2 days ago）', () => {
    const now = new Date('2026-12-05T10:00:00+09:00').getTime();
    i18n.lang = 'en';
    try {
      expect(ago('2026-12-04T10:00:00+09:00', now)).toBe('1 day ago');
      expect(ago(B.committedDate, now)).toBe('2 days ago');
      expect(ago('2026-12-05T09:59:00+09:00', now)).toBe('1 minute ago');
      expect(ago('2025-12-01T10:00:00+09:00', now)).toBe('1 year ago');
      expect(ago('2026-12-05T09:59:50+09:00', now)).toBe('just now');
    } finally {
      i18n.lang = 'ja';
    }
  });
});

describe('比較の左右から範囲を求める', () => {
  const base = 'a'.repeat(40);
  const head = 'b'.repeat(40);
  it('GitLab の同じプロジェクトの 2 つの版：左..右', () => {
    expect(rangeOfPaths(gitlabDocPath('g/p', base, 'docs/旧.md'), gitlabDocPath('g/p', head, 'docs/新.md'))).toEqual({ range: { project: 'g/p', from: base, to: head }, path: 'docs/新.md', oldPath: 'docs/旧.md' });
  });
  it('手元のファイル・別のプロジェクト・削除（右がなし）は出さない', () => {
    expect(rangeOfPaths('C:/a.md', gitlabDocPath('g/p', head, 'a.md'))).toBeNull();
    expect(rangeOfPaths(gitlabDocPath('g/q', base, 'a.md'), gitlabDocPath('g/p', head, 'a.md'))).toBeNull();
    expect(rangeOfPaths(gitlabDocPath('g/p', base, 'a.md'), gitlabDocPath('g/p', NULL_SHA, 'a.md'))).toBeNull();
  });
  it('追加されたファイル（左がなし）は、MR の分岐点から', () => {
    const c = 'c'.repeat(40);
    expect(rangeOfPaths(gitlabDocPath('g/p', NULL_SHA, 'n.md'), gitlabDocPath('g/p', c, 'n.md'))).toBeNull();
    rememberRange('g/p', base, c);
    expect(rangeOfPaths(gitlabDocPath('g/p', NULL_SHA, 'n.md'), gitlabDocPath('g/p', c, 'n.md'))?.range).toEqual({ project: 'g/p', from: base, to: c });
  });
});

describe('コード差分の表示（CodeMirror）', () => {
  function build() {
    const parent = document.createElement('div');
    document.body.append(parent);
    const mv = new MergeView({
      a: { doc: '1\n2\n3\n', extensions: [] },
      b: { doc: '1\n二\n3\n四\n', extensions: [commitLens()] },
      parent,
    });
    return mv;
  }

  it('変わった塊の上に、その行を変えたコミットを出す', () => {
    const mv = build();
    expect(mv.b.dom.querySelectorAll('.cm-commitLens').length).toBe(0);
    mv.b.dispatch({ effects: setNotes.of(notes) });
    const lens = [...mv.b.dom.querySelectorAll('.cm-commitLens')].map((e) => e.textContent ?? '');
    expect(lens.length).toBe(2);
    expect(lens[0]).toMatch(/^二行目を直す/);
    expect(lens[1]).toMatch(/^四行目を足す/);
    // 古い側には出さない
    expect(mv.a.dom.querySelectorAll('.cm-commitLens').length).toBe(0);
    mv.destroy();
  });

  it('カーソルのある行の行末に、その行のコミットを出す。範囲より前からある行には出さない', () => {
    const mv = build();
    mv.b.dispatch({ effects: setNotes.of(notes) });
    const at = (line: number) => {
      mv.b.dispatch({ selection: EditorSelection.cursor(mv.b.state.doc.line(line).from) });
      return [...mv.b.dom.querySelectorAll('.cm-commitNote')].map((e) => e.textContent ?? '');
    };
    expect(at(1)).toEqual([]);
    expect(at(2)[0]).toMatch(/^二行目を直す · 佐藤 花子/);
    expect(at(4)[0]).toMatch(/^四行目を足す/);
    // 消すと出さない
    mv.b.dispatch({ effects: setNotes.of(null) });
    expect(mv.b.dom.querySelectorAll('.cm-commitNote, .cm-commitLens').length).toBe(0);
    mv.destroy();
  });

  it('複数行の塊でも、件名と枠はカーソルのある行に付く', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const mv = new MergeView({ a: { doc: 'x\n', extensions: [] }, b: { doc: 'p\nq\nr\n', extensions: [commitLens()] }, parent });
    mv.b.dispatch({ effects: setNotes.of({ commits: [A], lines: [0, 0, 0] }) });
    for (const [line, text] of [[1, 'p'], [2, 'q'], [3, 'r']] as const) {
      mv.b.dispatch({ selection: EditorSelection.cursor(mv.b.state.doc.line(line).from) });
      const notesNow = [...mv.b.dom.querySelectorAll('.cm-commitNote')];
      expect(notesNow.length).toBe(1);
      // 件名はその行の中（行末）に置く
      expect(notesNow[0].closest('.cm-line')?.textContent).toBe(text + (notesNow[0].textContent ?? ''));
      const frames = [...mv.b.dom.querySelectorAll('.cm-cursorFrame')];
      expect(frames.length).toBe(1);
      expect(frames[0]).toBe(notesNow[0].closest('.cm-line'));
    }
    mv.destroy();
  });

  it('設定［GitLens］で、塊の上・行末・枠をそれぞれ消せる', () => {
    const mv = build();
    mv.b.dispatch({ effects: setNotes.of(notes), selection: EditorSelection.cursor(mv.b.state.doc.line(2).from) });
    const count = () => ['.cm-commitLens', '.cm-commitNote', '.cm-cursorFrame'].map((s) => mv.b.dom.querySelectorAll(s).length);
    expect(count()).toEqual([2, 1, 1]);
    mv.b.dispatch({ effects: setLensOpts.of({ lens: false, blame: true, frame: true }) });
    expect(count()).toEqual([0, 1, 1]);
    mv.b.dispatch({ effects: setLensOpts.of({ lens: true, blame: false, frame: true }) });
    expect(count()).toEqual([2, 0, 1]);
    mv.b.dispatch({ effects: setLensOpts.of({ lens: true, blame: true, frame: false }) });
    expect(count()).toEqual([2, 1, 0]);
    // 最初から消して作る
    const parent = document.createElement('div');
    const off = new MergeView({ a: { doc: '1\n', extensions: [] }, b: { doc: '二\n', extensions: [commitLens({ lens: false, blame: false, frame: false })] }, parent });
    off.b.dispatch({ effects: setNotes.of({ commits: [A], lines: [0] }) });
    expect(off.b.dom.querySelectorAll('.cm-commitLens, .cm-commitNote, .cm-cursorFrame').length).toBe(0);
    off.destroy();
    mv.destroy();
  });

  it('MergeView でない編集画面でも落ちない（塊の見出しは出さず、カーソルの行だけ）', () => {
    const v = new EditorView({ state: EditorState.create({ doc: 'a\nb', extensions: [commitLens()] }), parent: document.body });
    v.dispatch({ effects: setNotes.of({ commits: [A], lines: [0, -1] }) });
    expect(v.dom.querySelectorAll('.cm-commitLens').length).toBe(0);
    expect(v.dom.querySelector('.cm-commitNote')?.textContent).toMatch(/^二行目を直す/);
    v.destroy();
  });
});
