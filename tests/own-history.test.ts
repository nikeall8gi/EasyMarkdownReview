import { beforeEach, describe, expect, it } from 'vitest';
import { baseFor, defaultSides, forgetHistory, historyBase, noOwnCommits, pathMissing, pruneBases, recallHistory, rememberHistory, saveBase } from '../src/lib/gitlabHistory';
import { defaultSettings, mergeSettings } from '../src/lib/settings';
import type { GitLabCommit } from '../src/lib/types';

const c = (id: string, parentIds: string[] = []): GitLabCommit => ({ id, shortId: id, title: id, authorName: '', committedDate: '', parentIds });

describe('［このブランチのみ］', () => {
  beforeEach(forgetHistory);

  it('オンで、基準と違うブランチのときだけ絞り込む', () => {
    expect(historyBase(true, 'feature/x', 'main')).toBe('main');
    expect(historyBase(false, 'feature/x', 'main')).toBeNull();
    expect(historyBase(true, 'main', 'main')).toBeNull();
    expect(historyBase(true, 'feature/x', undefined)).toBeNull();
    expect(historyBase(true, '', 'main')).toBeNull();
  });

  it('既定は「1 つ前 ⇔ 最新」。絞り込んで 1 件だけなら、左はその親', () => {
    expect(defaultSides([c('b'), c('a')], 'main', 'f')).toEqual({ left: 'a', right: 'b' });
    expect(defaultSides([c('b', ['p'])], 'main', 'f')).toEqual({ left: 'p', right: 'b' });
    expect(defaultSides([c('b', ['p'])], null, 'f')).toEqual({ left: 'b', right: 'b' });
    // 1 件も無ければ、基準のブランチ ⇔ 今のブランチ
    expect(defaultSides([], 'main', 'f')).toEqual({ left: 'main', right: 'f' });
    expect(defaultSides([], null, 'f')).toEqual({ left: '', right: '' });
  });

  it('取った履歴を、ブランチ・ファイル・基準ごとに覚える', () => {
    const v = { commits: [c('a')], more: false, page: 1 };
    rememberHistory('g/p', 'feature/x', 'a.md', 'main', v);
    expect(recallHistory('g/p', 'feature/x', 'a.md', 'main')).toBe(v);
    expect(recallHistory('g/p', 'feature/x', 'a.md', null)).toBeUndefined();
    expect(recallHistory('g/p', 'feature/x', 'b.md', 'main')).toBeUndefined();
    forgetHistory();
    expect(recallHistory('g/p', 'feature/x', 'a.md', 'main')).toBeUndefined();
  });

  it('基準：左右個別指定ではそのブランチだけ、ファイル比較ではプロジェクト全体に覚える', () => {
    let b = saveBase({}, 'g/p', 'feature/x', 'develop', true);
    expect(baseFor(b, 'g/p', 'feature/x', 'main')).toBe('develop');
    expect(baseFor(b, 'g/p', 'feature/y', 'main')).toBe('main');
    expect(baseFor(b, 'g/q', 'feature/x', 'main')).toBe('main');
    b = saveBase(b, 'g/p', 'feature/y', 'release/1', false);
    expect(baseFor(b, 'g/p', 'feature/x', 'main')).toBe('develop');
    expect(baseFor(b, 'g/p', 'feature/y', 'main')).toBe('release/1');
    // ファイル比較で選び直すと、そのブランチだけの指定より優先する
    b = saveBase(b, 'g/p', 'feature/x', 'main', false);
    expect(baseFor(b, 'g/p', 'feature/x', 'main')).toBe('main');
  });

  it('基準：消えたブランチの指定だけを外す（ほかのプロジェクトには触らない）', () => {
    const b = saveBase(saveBase({ 'g/pp': 'gone' }, 'g/p', 'f', 'gone', true), 'g/p', 'f2', 'develop', true);
    expect(pruneBases(b, 'g/p', ['main', 'develop'])).toEqual({ 'g/pp': 'gone', 'g/p\nf2': 'develop' });
    const ok = { 'g/p': 'main' };
    expect(pruneBases(ok, 'g/p', ['main'])).toBe(ok);
  });

  it('ファイルがそのブランチに無いことを、なるべく通信せずに見分ける', async () => {
    let n = 0;
    const all = (commits: GitLabCommit[]) => async () => (n++, { commits, more: false, page: 1 });
    // フォルダの一覧を読んであれば通信しない
    expect(await pathMissing('g/p', 'f', 'd/a.md', ['d/a.md'], all([]))).toBe(false);
    expect(await pathMissing('g/p', 'f', 'd/x.md', ['d/a.md'], all([c('a')]))).toBe(true);
    expect(n).toBe(0);
    // 読んでいなければ 1 回だけ取り、覚えておく
    expect(await pathMissing('g/p', 'f', 'd/a.md', undefined, all([]))).toBe(true);
    expect(await pathMissing('g/p', 'f', 'd/a.md', undefined, all([]))).toBe(true);
    expect(await pathMissing('g/p', 'f', 'd/b.md', undefined, all([c('b')]))).toBe(false);
    expect(n).toBe(2);
    // 取れなかったときは「無い」とは言わない
    expect(await pathMissing('g/p', 'f', 'd/c.md', undefined, async () => undefined)).toBe(false);
  });

  it('0 件の案内に基準のブランチ名が入る', () => {
    expect(noOwnCommits('develop')).toContain('develop');
  });

  it('設定：既定はオン。壊れた値は捨てる', () => {
    expect(defaultSettings().gitlabOwnOnly).toBe(true);
    expect(mergeSettings({ gitlabOwnOnly: false }, '').gitlabOwnOnly).toBe(false);
    const m = mergeSettings({ gitlabOwnOnly: 'x', gitlabBases: { 'g/p': 'develop', bad: 1, empty: ' ' } } as never, '');
    expect(m.gitlabOwnOnly).toBe(true);
    expect(m.gitlabBases).toEqual({ 'g/p': 'develop' });
    expect(mergeSettings({ gitlabBases: null } as never, '').gitlabBases).toEqual({});
  });
});
