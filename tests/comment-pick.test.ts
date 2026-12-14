import { describe, expect, it } from 'vitest';
import { pickComments, shownPicked } from '../src/lib/commentPick';

const ids = ['a', 'b', 'c', 'd', 'e'];

describe('コメント一覧の複数選択', () => {
  it('クリックはその 1 件だけ', () => {
    expect(pickComments(['a', 'b'], ids, 'c', 'one', 'a')).toEqual(['c']);
  });

  it('Ctrl+クリックで足す・外す', () => {
    expect(pickComments(['a'], ids, 'c', 'toggle', 'a')).toEqual(['a', 'c']);
    expect(pickComments(['a', 'c'], ids, 'a', 'toggle', 'c')).toEqual(['c']);
  });

  it('Shift+クリックは起点からの範囲（上向きも）', () => {
    expect(pickComments(['b'], ids, 'd', 'range', 'b')).toEqual(['b', 'c', 'd']);
    expect(pickComments(['d'], ids, 'a', 'range', 'd')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('起点が一覧に無いときの Shift+クリックはその 1 件', () => {
    expect(pickComments([], ids, 'c', 'range', 'z')).toEqual(['c']);
  });

  it('絞り込みで隠れたコメントは操作の対象にしない', () => {
    expect(shownPicked(['a', 'c', 'e'], ['e', 'b', 'a'])).toEqual(['a', 'e']);
  });
});
