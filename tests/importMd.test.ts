/**
 * 書き出したレビュー md の取り込み（読み戻し・人が直した対応列の反映・位置の探し直し・二重取り込み防止）
 */
import { describe, it, expect } from 'vitest';
import { buildCommentsMarkdown, exportFileName } from '../src/lib/exportMd';
import { isReviewFileFor, looksLikeReviewMarkdown, mergeImported, parseReviewMarkdown, relocate } from '../src/lib/importMd';
import { DEFAULT_CATEGORIES } from '../src/lib/settings';
import type { ReviewComment } from '../src/lib/types';

const base: ReviewComment = {
  id: 'c-1',
  side: 'right',
  path: 'C:\\Docs\\v2\\要件定義書.md',
  fileName: '要件定義書.md',
  lineStart: 4,
  lineEnd: 5,
  quote: '申請から承認までの期間を 3営業日 以内に短縮する',
  categoryId: 'issue',
  categoryName: '指摘',
  author: '山田',
  body: '根拠を書いてください。\n| と \\ と --> を含む',
  createdAt: '2026-12-01T01:02:00.000Z',
  status: 'open',
  origin: 'text',
};
const second: ReviewComment = { ...base, id: 'c-2', lineStart: 9, lineEnd: 9, quote: '出張旅費精算', body: '範囲は？', categoryId: 'question', categoryName: '質問', status: 'done', response: '対象に含めます', respondedBy: '佐藤', respondedAt: '2026-12-02T03:00:00.000Z' };

const md = buildCommentsMarkdown([base, second], { title: '要件定義書.md', reviewer: '山田', categories: DEFAULT_CATEGORIES, now: new Date(2026, 11, 3) });
const opts = { sourceName: '要件定義書_レビュー_20261203.md', newId: (() => { let n = 0; return () => `new-${++n}`; })(), categoryIdOf: (n: string) => DEFAULT_CATEGORIES.find((c) => c.name === n)?.id ?? `custom:${n}` };

describe('書き出し', () => {
  it('対応列と、取り込み用の埋め込み（表示されない HTML コメント）がある', () => {
    expect(md).toContain('| 状態 | 対応 |');
    expect(md).toContain('| 対応済み | 対象に含めます |');
    expect(md).toContain('**対応**（佐藤');
    expect(md).toContain('<!-- emr:comment ');
    // 本文の --> で HTML コメントが途切れない
    expect(md.split('\n').filter((l) => l.startsWith('<!-- emr:comment')).every((l) => l.indexOf('-->') === l.length - 3)).toBe(true);
    expect(looksLikeReviewMarkdown(md)).toBe(true);
    expect(looksLikeReviewMarkdown('# 普通の文書')).toBe(false);
  });
});

describe('読み戻し', () => {
  it('書き出した内容がそのまま戻る', () => {
    const list = parseReviewMarkdown(md);
    expect(list).toHaveLength(2);
    const a = list.find((c) => c.id === 'c-1')!;
    expect(a.body).toBe(base.body);
    expect(a.quote).toBe(base.quote);
    expect(a).toMatchObject({ side: 'right', lineStart: 4, lineEnd: 5, categoryName: '指摘', author: '山田', status: 'open' });
    expect(list.find((c) => c.id === 'c-2')).toMatchObject({ status: 'done', response: '対象に含めます', respondedBy: '佐藤' });
  });

  it('人が md の表で直した「状態」「対応」を優先する（CRLF でも読める）', () => {
    const edited = md
      .replace(/\| 未対応 \|  \|/, '| 対応済 | 3 営業日の根拠を追記した |')
      .replace(/\r?\n/g, '\r\n');
    const a = parseReviewMarkdown(edited).find((c) => c.id === 'c-1')!;
    expect(a.status).toBe('done');
    expect(a.response).toBe('3 営業日の根拠を追記した');
  });

  it('埋め込みのない古い書き出しも、表と詳細から読める', () => {
    const old = md
      .split('\n')
      .filter((l) => !l.startsWith('<!-- emr'))
      .join('\n')
      .replace('| 状態 | 対応 |', '| 状態 |')
      .replace('|---|---|---|---|---|---|---|---|---|---|', '|---|---|---|---|---|---|---|---|---|');
    const list = parseReviewMarkdown(old);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ side: 'right', lineStart: 4, lineEnd: 5, categoryName: '指摘', author: '山田', quote: base.quote });
    expect(list[0].body).toContain('根拠を書いてください。');
    expect(list[1].status).toBe('done');
    // 同じ内容からは同じ識別子（二重取り込み防止に使う）
    expect(parseReviewMarkdown(old)[0].id).toBe(list[0].id);
  });
});

describe('取り込み', () => {
  const newText = ['# 要件定義書', '', '## 1. 目的', '追加した行', '', '申請から承認までの期間を 3営業日 以内に短縮することを目標とする。', '', '- 交通費精算'].join('\n');

  it('引用で位置を探し直す（行がずれても付く）。見つからなければ元の行', () => {
    expect(relocate(base, newText)).toEqual({ lineStart: 6, lineEnd: 7, found: true });
    expect(relocate({ quote: '存在しない文', lineStart: 30, lineEnd: 31 }, newText)).toEqual({ lineStart: 8, lineEnd: 8, found: false });
  });

  it('新しい指摘は取り込み先の側に付け、同じ指摘を二度取り込まない。2 回目は状態と対応だけ更新', () => {
    const list: ReviewComment[] = [];
    const target = { side: 'left' as const, path: 'C:\\Docs\\v1\\要件定義書.md', fileName: '要件定義書.md', text: newText };
    const r1 = mergeImported(list, parseReviewMarkdown(md), target, opts);
    expect(r1).toEqual({ added: 2, updated: 0, unchanged: 0, notFound: 1 });
    expect(list.every((c) => c.side === 'left' && c.path === target.path && c.importedFrom === opts.sourceName)).toBe(true);
    expect(list[0].sourceId).toBe('c-1');
    expect(list[0].id).not.toBe('c-1');

    const edited = md.replace(/\| 未対応 \|  \|/, '| 対応済 | 直した |');
    const r2 = mergeImported(list, parseReviewMarkdown(edited), target, opts);
    expect(r2).toEqual({ added: 0, updated: 1, unchanged: 1, notFound: 0 });
    expect(list).toHaveLength(2);
    expect(list.find((c) => c.sourceId === 'c-1')).toMatchObject({ status: 'done', response: '直した' });
  });

  it('自分で書き出した md を戻すと、同じコメントの状態と対応が更新される', () => {
    const list: ReviewComment[] = [structuredClone(base), structuredClone(second)];
    const edited = md.replace(/\| 未対応 \|  \|/, '| 対応済 | 修正済み |');
    const r = mergeImported(list, parseReviewMarkdown(edited), { side: 'right', path: base.path, fileName: base.fileName, text: newText }, opts);
    expect(r.added).toBe(0);
    expect(r.updated).toBe(1);
    expect(list[0]).toMatchObject({ id: 'c-1', status: 'done', response: '修正済み' });
  });

  it('レビュー md のファイル名（書き出しの名前と対になる）', () => {
    const name = exportFileName('要件定義書.md', new Date(2026, 11, 3));
    expect(isReviewFileFor('要件定義書.md', name)).toBe(true);
    expect(isReviewFileFor('要件定義書.md', '要件定義書_レビュー_20261203 (2).md')).toBe(true);
    expect(isReviewFileFor('要件定義書.md', '基本設計書_レビュー_20261203.md')).toBe(false);
    expect(isReviewFileFor('要件定義書.md', '要件定義書.md')).toBe(false);
  });
});
