import { describe, expect, it } from 'vitest';
import { changedSpans, merge3, merge3Counts, mergeResult, splitLines } from '../src/lib/diff/merge3';
import { TOUR_LEFT, TOUR_RIGHT, TOUR_THEIRS } from '../src/lib/tourSample';

const L = (s: string) => s.split('');

describe('3 者比較（diff3）', () => {
  it('自分だけ・相手だけ・同じ変更・衝突に分ける', () => {
    // 元: a b c d e f g h
    const base = L('abcdefgh');
    const mine = L('aBcdefgXh'); // b→B（自分だけ）、g の後に X を追加（衝突）
    const theirs = L('abcDefgYh'); // d→D（相手だけ）、g の後に Y を追加（衝突）
    const c = merge3(base, mine, theirs);
    expect(c.map((x) => x.kind)).toEqual(['stable', 'mine', 'stable', 'theirs', 'stable', 'conflict', 'stable']);
    expect(merge3Counts(c)).toEqual({ mine: 1, theirs: 1, same: 0, conflict: 1 });
    const conflict = c[5];
    expect(mine.slice(...conflict.mine)).toEqual(['X']);
    expect(theirs.slice(...conflict.theirs)).toEqual(['Y']);
  });

  it('両方が同じに変えたら衝突にしない', () => {
    const c = merge3(L('abc'), L('aXc'), L('aXc'));
    expect(c.map((x) => x.kind)).toEqual(['stable', 'same', 'stable']);
  });

  it('となりの行を両方が変えたら衝突（Git と同じ）', () => {
    const c = merge3(L('abcd'), L('aBcd'), L('abCd'));
    expect(c.map((x) => x.kind)).toEqual(['stable', 'conflict', 'stable']);
    expect(c[1].base).toEqual([1, 3]);
  });

  it('マージ結果：選んだ側を使い、選んでいない衝突には印を入れる', () => {
    const base = L('abc');
    const mine = L('aXc');
    const theirs = L('aYc');
    const c = merge3(base, mine, theirs);
    const labels = { mine: '自分', base: '元', theirs: '相手' };
    expect(mergeResult(base, mine, theirs, c, { 1: 'theirs' }, labels)).toEqual({ text: 'a\nY\nc\n', unresolved: 0 });
    expect(mergeResult(base, mine, theirs, c, { 1: 'both' }, labels).text).toBe('a\nX\nY\nc\n');
    const r = mergeResult(base, mine, theirs, c, {}, labels);
    expect(r.unresolved).toBe(1);
    expect(r.text).toBe('a\n<<<<<<< 自分\nX\n||||||| 元\nb\n=======\nY\n>>>>>>> 相手\nc\n');
  });

  it('片方だけの変更はそのまま結果に入る', () => {
    const base = L('abcdef');
    const mine = L('abcdeF');
    const theirs = L('Zabcdef');
    const c = merge3(base, mine, theirs);
    expect(mergeResult(base, mine, theirs, c, {}, { mine: '', base: '', theirs: '' }).text).toBe('Z\na\nb\nc\nd\ne\nF\n');
  });

  it('ツアーのサンプルは 4 種類の変更をすべて含む', () => {
    const c = merge3(splitLines(TOUR_LEFT), splitLines(TOUR_RIGHT), splitLines(TOUR_THEIRS));
    const n = merge3Counts(c);
    expect(n.mine).toBeGreaterThan(0);
    expect(n.theirs).toBeGreaterThan(0);
    expect(n.same).toBeGreaterThan(0);
    expect(n.conflict).toBeGreaterThan(0);
  });

  it('行を分ける・行の中の違い', () => {
    expect(splitLines('a\r\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('')).toEqual([]);
    const s = changedSpans('メモリ 4GB 以上', 'メモリ 8GB 以上（推奨）');
    expect(s.map((x) => x.text).join('')).toBe('メモリ 8GB 以上（推奨）');
    expect(s.some((x) => x.changed && x.text.includes('8'))).toBe(true);
    expect(s.find((x) => x.text.includes('メモリ'))?.changed).toBe(false);
  });
});
