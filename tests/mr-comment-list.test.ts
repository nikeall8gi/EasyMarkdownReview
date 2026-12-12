import { describe, expect, it } from 'vitest';
import { filterMrThreads, MR_GENERAL, mrCommentsCsv, mrCommentsCsvFileName, mrPlaceLabel, mrThreadFiles, mrThreadRows } from '../src/lib/mrComments';
import { sampleMrThreads } from '../src/lib/gitlabSample';
import type { GitLabMrThread } from '../src/lib/types';

const HEAD = 'h'.repeat(40);
const note = (id: number, name: string, body: string, pos: { path: string; oldLine?: number; newLine?: number; headSha?: string } | null = null, resolved = false) => ({
  id,
  body,
  author: { name, username: name.toLowerCase() },
  createdAt: `2026-12-0${id}T10:00:00+09:00`,
  updatedAt: '',
  resolvable: !!pos,
  resolved,
  position: pos ? { oldPath: pos.path, newPath: pos.path, oldLine: pos.oldLine ?? null, newLine: pos.newLine ?? null, headSha: pos.headSha ?? HEAD } : null,
});
const threads: GitLabMrThread[] = [
  { id: 'b', notes: [note(2, 'Suzuki', '=根拠を書いて', { path: 'docs/b.md', newLine: 9 }), note(3, 'Sato', '書きました')] },
  { id: 'a', notes: [note(1, 'Yamada', '範囲が曖昧', { path: 'docs/a.md', oldLine: 3, headSha: 'old' }, true)] },
  { id: 'g', notes: [note(4, 'Suzuki', '全体として問題なし')] },
  { id: 'c', notes: [note(5, 'Sato', '略語の説明', { path: 'docs/b.md', newLine: 2 })] },
];

describe('MR のコメントを並べて読む', () => {
  const rows = mrThreadRows(threads, HEAD);

  it('MR 全体 → ファイル → 行の順に並べ、状態と場所を読む', () => {
    expect(rows.map((r) => r.id)).toEqual(['g', 'a', 'c', 'b']);
    expect(rows.map((r) => r.status)).toEqual(['note', 'done', 'open', 'open']);
    expect(rows.map(mrPlaceLabel)).toEqual(['MR 全体', '旧 L3', '新 L2', '新 L9']);
    expect(rows.find((r) => r.id === 'a')!.old).toBe(true);
    expect(rows.find((r) => r.id === 'b')!.replies).toHaveLength(1);
  });

  it('状態・ファイル・文字で絞り込む（返信の本文と記入者も探す）', () => {
    const f = (o: Partial<{ status: 'all' | 'open' | 'done'; file: string; text: string }>) => filterMrThreads(rows, { status: 'all', file: '', text: '', ...o }).map((r) => r.id);
    expect(f({ status: 'open' })).toEqual(['c', 'b']);
    expect(f({ status: 'done' })).toEqual(['a']);
    expect(f({ file: 'docs/b.md' })).toEqual(['c', 'b']);
    expect(f({ file: MR_GENERAL })).toEqual(['g']);
    expect(f({ text: '書きました' })).toEqual(['b']);
    expect(f({ text: 'yamada' })).toEqual(['a']);
  });

  it('ファイルの選択肢は件数つき、MR 全体が先頭', () => {
    expect(mrThreadFiles(rows)).toEqual([
      { value: MR_GENERAL, label: 'MR 全体', count: 1 },
      { value: 'docs/a.md', label: 'docs/a.md', count: 1 },
      { value: 'docs/b.md', label: 'docs/b.md', count: 2 },
    ]);
  });

  it('CSV は BOM・CRLF、数式に見える文字は先頭に \' を付け、返信を 1 つのセルに', () => {
    const csv = mrCommentsCsv(rows, (s) => s.slice(0, 10));
    expect(csv.startsWith('\uFEFFNo,ファイル,位置,状態,記入者,日時,コメント,返信\r\n')).toBe(true);
    expect(csv).toContain('1,MR 全体,,,Suzuki,2026-12-04,全体として問題なし,\r\n');
    expect(csv).toContain(`4,docs/b.md,新 L9,未解決,Suzuki,2026-12-02,'=根拠を書いて,Sato：書きました\r\n`);
    expect(mrCommentsCsvFileName('grp/経費 精算', 12, new Date(2026, 11, 5))).toBe('経費 精算_MR12_コメント一覧_20261205.csv');
  });

  it('ツアーのサンプルは、行のもの・解決済み・MR 全体を含む', () => {
    const s = mrThreadRows(sampleMrThreads(), 'x');
    expect(new Set(s.map((r) => r.status))).toEqual(new Set(['note', 'open', 'done']));
  });
});
