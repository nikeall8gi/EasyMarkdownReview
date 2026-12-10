import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSides, forgetHistory, historyBase, noOwnCommits, recallHistory, rememberHistory } from '../src/lib/gitlabHistory';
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
