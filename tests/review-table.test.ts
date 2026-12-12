/** レビュー結果の一覧表：集める・重ねない・絞り込む・並べ替える・CSV */
import { describe, it, expect } from 'vitest';
import type { ReviewComment } from '../src/lib/types';
import { buildCommentsMarkdown } from '../src/lib/exportMd';
import { filterReviewRows, readReviewTargets, reviewChoices, reviewCsvFileName, reviewTableCsv, rowsFromMarkdown, rowsFromStored, sortReviewRows, emptyReviewFilter } from '../src/lib/reviewTable';

const C = (id: string, over: Partial<ReviewComment> = {}): ReviewComment => ({
  id, side: 'right', path: '', fileName: 'a.md', lineStart: 3, lineEnd: 3, quote: '引用', categoryId: 'issue', categoryName: '指摘',
  author: '佐藤', body: `本文${id}`, createdAt: '2026-12-01T01:00:00.000Z', status: 'open', origin: 'text', ...over,
});
const md = (cs: ReviewComment[], ctx: { leftPath?: string; rightPath?: string; singlePath?: string }) => buildCommentsMarkdown(cs, { title: 't', reviewer: 'r', categories: [], ...ctx });

describe('この PC のコメント', () => {
  it('比較・プレビューの文書ごとに集め、ツアーのサンプルは除く', () => {
    const rows = rowsFromStored([
      { key: 'cmp:C:\\d\\v1\\要件.md|C:\\d\\v2\\要件.md', comments: [C('1'), C('2')] },
      { key: 'doc:C:\\d\\手順.md', comments: [C('3')] },
      { key: 'doc:tour-sample:サンプル.md', comments: [C('4')] },
      { key: 'other', comments: [C('5')] },
    ]);
    expect(rows.map((r) => r.c.id)).toEqual(['1', '2', '3']);
    expect(rows[0].doc).toBe('要件.md');
    expect(rows[0].open).toEqual({ kind: 'compare', left: 'C:\\d\\v1\\要件.md', right: 'C:\\d\\v2\\要件.md' });
    expect(rows[2]).toMatchObject({ doc: '手順.md', open: { kind: 'preview', path: 'C:\\d\\手順.md' } });
  });
  it('左右で名前が違えば「旧 ⇔ 新」', () => {
    expect(rowsFromStored([{ key: 'cmp:C:\\a\\旧.md|C:\\a\\新.md', comments: [C('1')] }])[0].doc).toBe('旧.md ⇔ 新.md');
  });
});

describe('フォルダのレビュー md', () => {
  it('書き出しの対象を読み、同じ文書は新しいファイルの内容だけを使う', () => {
    const ctx = { leftPath: 'C:\\d\\v1\\要件.md', rightPath: 'C:\\d\\v2\\要件.md' };
    expect(readReviewTargets(md([C('1')], ctx))).toMatchObject({ left: ctx.leftPath, right: ctx.rightPath, single: '' });
    const { rows, skipped } = rowsFromMarkdown([
      { name: '要件_レビュー_20261201.md', text: md([C('1'), C('2')], ctx), modified: 1 },
      { name: '要件_レビュー_20261205.md', text: md([C('1', { status: 'done', response: '直した' })], ctx), modified: 5 },
      { name: 'メモ.md', text: '# メモ', modified: 9 },
    ]);
    expect(skipped).toEqual(['メモ.md']);
    expect(rows.map((r) => [r.c.id, r.c.status, r.from])).toEqual([
      ['1', 'done', '要件_レビュー_20261205.md'],
      ['2', 'open', '要件_レビュー_20261201.md'],
    ]);
    expect(rows[0].open).toEqual({ kind: 'compare', left: ctx.leftPath, right: ctx.rightPath });
  });
  it('GitLab の文書は開き直さない', () => {
    const { rows } = rowsFromMarkdown([{ name: 'x_レビュー_1.md', text: md([C('1')], { singlePath: '文書/経費@22222222:docs/要件.md' }), modified: 1 }]);
    expect(rows[0]).toMatchObject({ doc: '要件.md', open: null });
  });
});

describe('絞り込み・並べ替え・CSV', () => {
  const rows = rowsFromStored([
    { key: 'doc:C:\\b.md', comments: [C('1', { status: 'done', author: '山田', categoryName: '質問', lineStart: 9 }), C('2', { lineStart: 2, createdAt: '2026-12-03T00:00:00Z' })] },
    { key: 'doc:C:\\a.md', comments: [C('3', { body: '=SUM(A1)', quote: '改行\nあり' })] },
  ]);
  it('状態・分類・記入者・文字', () => {
    const f = emptyReviewFilter();
    expect(filterReviewRows(rows, { ...f, status: 'open' }).map((r) => r.c.id)).toEqual(['2', '3']);
    expect(filterReviewRows(rows, { ...f, category: '質問' }).map((r) => r.c.id)).toEqual(['1']);
    expect(filterReviewRows(rows, { ...f, author: '佐藤', text: 'sum' }).map((r) => r.c.id)).toEqual(['3']);
    expect(reviewChoices(rows, (c) => c.author)).toEqual([{ value: '佐藤', count: 2 }, { value: '山田', count: 1 }]);
  });
  it('既定は文書 → 行の順、日時は新しい順にもできる', () => {
    expect(sortReviewRows(rows).map((r) => r.c.id)).toEqual(['3', '2', '1']);
    expect(sortReviewRows(rows, 'date', true)[0].c.id).toBe('2');
    expect(sortReviewRows(rows, 'status').at(-1)!.c.id).toBe('1');
  });
  it('CSV は BOM・CRLF で、数式に見える値は実行させない', () => {
    const csv = reviewTableCsv(sortReviewRows(rows));
    expect(csv.startsWith('\uFEFFNo,文書,対象,行,分類,該当箇所,コメント,記入者,日時,状態,対応,文書の場所,読み込み元\r\n')).toBe(true);
    expect(csv).toContain(`1,a.md,右（新）,L3,指摘,"改行\nあり",'=SUM(A1),佐藤,`);
    expect(csv).toContain(',この PC\r\n');
    expect(reviewCsvFileName(new Date(2026, 11, 12))).toBe('レビュー一覧_20261212.csv');
  });
});
