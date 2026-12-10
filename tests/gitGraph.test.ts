/**
 * ブランチの流れの図（レーンの配置）と、GitLab のサンプル画面の検査。
 */
import { describe, it, expect } from 'vitest';
import { branchKind, graphColor, labelColor, layoutGraph } from '../src/lib/gitGraph';
import { SAMPLE_COMMITS, SAMPLE_FILE_HISTORY, SAMPLE_HEADS, SAMPLE_MR_DETAIL, SAMPLE_TREE, SAMPLE_FILE } from '../src/lib/gitlabSample';

const C = (id: string, ...parentIds: string[]) => ({ id, parentIds });

describe('ブランチの流れの図', () => {
  it('feature は 1 本ずつ別の色。札は線と同じ色で、main・develop・release・hotfix の色とは重ならない', () => {
    const names = Array.from({ length: 7 }, (_, i) => `feature/${i}`);
    const commits = [...names.map((n) => C(n, 'a')), C('m', 'a'), C('a')];
    const heads = { ...Object.fromEntries(names.map((n) => [n, [n]])), m: ['main'] };
    const l = layoutGraph(commits, heads);
    const used = names.map((_, i) => graphColor(l.rows[i].color));
    expect(new Set(used).size).toBe(7);
    const fixed = ['main', 'develop', 'release/1', 'hotfix/1'].map((n) => graphColor(branchKind(n)));
    expect(used.filter((c) => fixed.includes(c))).toEqual([]);
    names.forEach((n, i) => expect(labelColor(l, i, n)).toBe(l.rows[i].color));
    // 自分の線が無いブランチの札は、その行の線の色
    expect(labelColor(l, 7, 'feature/same')).toBe(l.rows[7].color);
    expect(labelColor(l, 7, 'develop')).toBe(1);
  });

  it('feature が 100 本あっても、隣の列とは違う色。続きを読み込んでも色は変わらない', () => {
    const names = Array.from({ length: 100 }, (_, i) => `feature/${i}`);
    const commits = [...names.map((n) => C(n, 'a')), C('a')];
    const heads = Object.fromEntries(names.map((n) => [n, [n]]));
    const l = layoutGraph(commits, heads);
    const byLane = l.rows.slice(0, 100).sort((x, y) => x.lane - y.lane);
    for (let i = 1; i < 100; i++) expect(byLane[i].color).not.toBe(byLane[i - 1].color);
    const more = layoutGraph([...commits, C('z')], heads);
    expect(more.rows.slice(0, 100).map((r) => r.color)).toEqual(layoutGraph(commits, heads).rows.slice(0, 100).map((r) => r.color));
  });

  it('一直線の履歴は 1 列', () => {
    const { rows, maxWidth } = layoutGraph([C('c', 'b'), C('b', 'a'), C('a')], { c: ['main'] });
    expect(maxWidth).toBe(1);
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 0]);
    expect(rows.every((r) => r.branch === 'main')).toBe(true);
    expect(rows[2].segs.filter((s) => s.kind === 'bottom')).toEqual([]); // 最初のコミットの下に線はない
  });

  it('ブランチごとに 1 列。main が左、feature は右。枝分かれは分岐元で、マージはマージした行で曲がる', () => {
    // main: m(マージ) ← a2 ← a、feature: f ← a、m は a2 と f のマージ
    const { rows, maxWidth } = layoutGraph([C('m', 'a2', 'f'), C('f', 'a'), C('a2', 'a'), C('a')], { m: ['main'], f: ['feature/x'] });
    expect(maxWidth).toBe(2);
    expect(rows.map((r) => r.lane)).toEqual([0, 1, 0, 0]);
    expect(rows[1].branch).toBe('feature/x');
    expect(rows[0].merge).toBe(true);
    // マージ：m の行で 0 列 → 1 列へ曲がる
    expect(rows[0].segs).toContainEqual(expect.objectContaining({ kind: 'bottom', from: 0, to: 1 }));
    // 分岐元：a の行で、上の 1 列から a（0 列）へ曲がる
    expect(rows[3].segs).toContainEqual(expect.objectContaining({ kind: 'top', from: 1, to: 0 }));
    // feature の列は a2 の行を素通りする
    expect(rows[2].segs).toContainEqual(expect.objectContaining({ kind: 'pass', from: 1, to: 1 }));
  });

  it('ブランチの種類で色が決まる', () => {
    expect(branchKind('main')).toBe(0);
    expect(branchKind('master')).toBe(0);
    expect(branchKind('develop')).toBe(1);
    expect(branchKind('feature/画面')).toBe(2);
    expect(branchKind('release/1.0')).toBe(3);
    expect(branchKind('hotfix/1.0.1')).toBe(4);
    expect(branchKind('topic')).toBe(5);
  });

  it('名前の分からない流れ（削除済みのブランチ）や、親が一覧にない（さらに読み込む前）でも描ける', () => {
    const { rows } = layoutGraph([C('b', 'zz'), C('x', 'a'), C('a', 'yy')]);
    expect(rows).toHaveLength(3);
    // 親が一覧にない 1 つ目の親は、一番下まで線を伸ばす
    expect(rows[0].segs).toContainEqual(expect.objectContaining({ kind: 'bottom' }));
    expect(rows[2].segs.some((s) => s.kind === 'pass' && s.from === rows[0].lane)).toBe(true);
  });

  it('範囲の重ならないブランチは同じ列を使い回す', () => {
    // f1 は上の方、f2 は下の方（それぞれ main から分岐してすぐマージ）
    const list = [C('m2', 'm1', 'f1'), C('f1', 'm1'), C('m1', 'm0', 'f2'), C('f2', 'm0'), C('m0')];
    const { rows, maxWidth } = layoutGraph(list, { m2: ['main'], f1: ['feature/a'], f2: ['feature/b'] });
    expect(maxWidth).toBe(2);
    expect(rows[1].lane).toBe(rows[3].lane);
  });

  it('git-flow のサンプル：main・hotfix・release・develop・feature の順に左から並ぶ', () => {
    const { rows, maxWidth } = layoutGraph(SAMPLE_COMMITS, SAMPLE_HEADS);
    expect(rows).toHaveLength(SAMPLE_COMMITS.length);
    expect(maxWidth).toBeLessThanOrEqual(5);
    expect(rows.filter((r) => r.merge).length).toBe(5);
    const laneOf = (b: string) => rows.find((r) => r.branch === b)!.lane;
    expect(laneOf('main')).toBe(0);
    expect(laneOf('main')).toBeLessThan(laneOf('develop'));
    expect(laneOf('develop')).toBeLessThan(laneOf('feature/用語集'));
    expect(laneOf('release/1.0')).toBeLessThan(laneOf('develop'));
    // 親はすべてサンプルの中にある
    const ids = new Set(SAMPLE_COMMITS.map((c) => c.id));
    for (const c of SAMPLE_COMMITS) for (const p of c.parentIds ?? []) expect(ids.has(p)).toBe(true);
  });

  it('サンプルの GitLab 画面はファイル・履歴・マージリクエストがそろっている', () => {
    expect(SAMPLE_TREE.docs.some((i) => i.path === SAMPLE_FILE)).toBe(true);
    expect(SAMPLE_FILE_HISTORY.length).toBeGreaterThanOrEqual(2);
    expect(SAMPLE_MR_DETAIL.changes.some((c) => c.newFile)).toBe(true);
    expect(SAMPLE_MR_DETAIL.changes.some((c) => c.deletedFile)).toBe(true);
  });
});
