/**
 * 書き出すファイル（レビュー md・CSV・用語集のひな形）の言語と、どの言語で書いたものでも読み戻せること
 */
import { afterEach, describe, expect, it } from 'vitest';
import { buildCommentsMarkdown, exportFileName } from '../src/lib/exportMd';
import { isReviewFileFor, isReviewFileName, looksLikeReviewMarkdown, parseReviewMarkdown } from '../src/lib/importMd';
import { readReviewTargets, reviewCsvFileName, reviewTableCsv, statusText } from '../src/lib/reviewTable';
import { changeKind, changeKindLabel, mrChangesCsv, mrCsvFileName } from '../src/lib/gitlabCsv';
import { glossaryTemplate, parseGlossary } from '../src/lib/notation';
import { DEFAULT_CATEGORIES, defaultCategories, localizeCategories, resolveCategory } from '../src/lib/settings';
import { fileAlts } from '../src/lib/fileText';
import { setLang } from '../src/lib/i18n.svelte';
import type { GitLabMrChange, ReviewComment } from '../src/lib/types';

const base: ReviewComment = {
  id: 'c-1',
  side: 'right',
  path: 'C:\\Docs\\v2\\spec.md',
  fileName: 'spec.md',
  lineStart: 4,
  lineEnd: 5,
  quote: 'within 3 business days',
  categoryId: 'issue',
  categoryName: 'Issue',
  author: 'Yamada',
  body: 'Please explain why.',
  createdAt: '2026-12-01T01:02:00.000Z',
  status: 'open',
  origin: 'text',
};
const done: ReviewComment = { ...base, id: 'c-2', lineStart: 9, lineEnd: 9, body: 'Scope?', status: 'done', response: 'Included', respondedBy: 'Sato', respondedAt: '2026-12-02T03:00:00.000Z' };
const ctx = { title: 'spec.md', rightPath: 'C:\\Docs\\v2\\spec.md', reviewer: 'Yamada', categories: DEFAULT_CATEGORIES, now: new Date(2026, 11, 3) };

/** 埋め込み（HTML コメント）を消し、見出しだけから読ませる */
const withoutData = (md: string) => md.split('\n').filter((l) => !l.startsWith('<!-- emr:comment')).join('\n');

afterEach(() => setLang('ja'));

describe('レビュー md の言語', () => {
  it('英語の画面では英語の見出しで書き、ファイル名も英語', () => {
    setLang('en');
    const md = buildCommentsMarkdown([base, done], ctx);
    expect(md).toContain('# Review comments: spec.md');
    expect(md).toContain('| No | Category | Side | Line | Quoted text | Comment | Author | Date | Status | Response |');
    expect(md).toContain('| Resolved | Included |');
    expect(md).toContain('L4-5 (Right (new))');
    expect(md).toContain('- Author: Yamada | Date: ');
    expect(md).toContain('**Response** (Sato');
    expect(md).not.toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/);
    expect(exportFileName('spec.md', new Date(2026, 11, 3))).toBe('spec_review_20261203.md');
  });

  it('日本語の画面ではこれまでと同じ日本語の見出し', () => {
    const md = buildCommentsMarkdown([base, done], ctx);
    expect(md).toContain('# レビューコメント一覧: spec.md');
    expect(md).toContain('| No | 分類 | 対象 | 行 | 該当箇所 | コメント | 記入者 | 日時 | 状態 | 対応 |');
    expect(md).toContain('L4-5（右（新））');
    expect(md).toContain('**対応**（Sato');
    expect(exportFileName('spec.md', new Date(2026, 11, 3))).toBe('spec_レビュー_20261203.md');
  });

  it.each([
    ['英語で書いて日本語で読む', 'en', 'ja'],
    ['日本語で書いて英語で読む', 'ja', 'en'],
  ])('%s（埋め込みが無くても見出しから読める）', (_, write, read) => {
    setLang(write);
    const md = withoutData(buildCommentsMarkdown([base, done], ctx));
    const name = exportFileName('spec.md', new Date(2026, 11, 3));
    setLang(read);
    expect(looksLikeReviewMarkdown(md)).toBe(true);
    expect(isReviewFileFor('spec.md', name)).toBe(true);
    // 一覧表・フォルダ検索でも、どの言語で書き出したものでも見つける
    expect(isReviewFileName(name)).toBe(true);
    expect(isReviewFileName('spec.md')).toBe(false);
    expect(readReviewTargets(md)).toMatchObject({ title: 'spec.md', right: 'C:\\Docs\\v2\\spec.md' });
    const got = parseReviewMarkdown(md);
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ side: 'right', lineStart: 4, lineEnd: 5, author: 'Yamada', body: 'Please explain why.', status: 'open', categoryName: 'Issue' });
    expect(got[1]).toMatchObject({ status: 'done', response: 'Included' });
  });

  it('人が英語の表で状態を「Resolved」に直しても読める', () => {
    setLang('en');
    const md = buildCommentsMarkdown([base], ctx).replace('| Open |', '| Resolved |');
    expect(parseReviewMarkdown(md)[0].status).toBe('done');
  });
});

describe('一覧表・GitLab の CSV の言語', () => {
  const row = { id: '1', doc: 'spec.md', where: 'C:\\Docs', open: null, from: '', c: base };

  it('英語の見出し・状態・ファイル名', () => {
    setLang('en');
    expect(reviewTableCsv([row])).toContain('No,Document,Side,Line,Category,Quoted text,Comment,Author,Date,Status,Response,Location,Source');
    expect(reviewTableCsv([row])).toContain(',Open,,C:\\Docs,This PC');
    expect(statusText(done)).toBe('Resolved');
    expect(reviewCsvFileName(new Date(2026, 11, 3))).toBe('review_list_20261203.csv');
  });

  it('GitLab の変更の種類は画面の言語で、印の class 名は変わらない', () => {
    const ch = { newPath: 'a.md', oldPath: 'a.md', newFile: true, deletedFile: false, renamedFile: false } as GitLabMrChange;
    expect(changeKind(ch)).toBe('追加');
    expect(changeKindLabel('追加')).toBe('追加');
    setLang('en');
    expect(changeKind(ch)).toBe('追加');
    expect(changeKindLabel('追加')).toBe('Added');
    expect(changeKindLabel('名前変更')).toBe('Renamed');
    expect(mrChangesCsv([ch])).toContain('No,Changed file,Status\r\n1,a.md,Added');
    expect(mrCsvFileName('grp/docs', 12, new Date(2026, 11, 3))).toBe('docs_MR12_changed_files_20261203.csv');
  });
});

describe('用語集のひな形', () => {
  it('英語の見出しのひな形も、そのまま用語集として読める（見出しの行は組にしない）', () => {
    setLang('en');
    const t = glossaryTemplate();
    expect(t).toContain('Avoid,Use,Note');
    const { pairs } = parseGlossary(t);
    // 見出しの行（Avoid → Use）は組にせず、見本の 3 行だけ（「問合せ、問い合せ」は 2 組）
    expect([...new Set(pairs.map((p) => p.to))]).toEqual(['ユーザー', '問い合わせ', 'ください']);
    expect(pairs.some((p) => p.to === 'Use')).toBe(false);
    expect(pairs[0].note).toBe('長音を付ける');
  });
});

describe('既定の分類の名前', () => {
  it('名前を変えていない既定の分類だけ、言語に合わせて名前を変える', () => {
    const ja = defaultCategories();
    ja[1] = { ...ja[1], name: '問い' };
    setLang('en');
    const next = localizeCategories(ja, fileAlts)!;
    expect(next.map((c) => c.name)).toEqual(['Issue', '問い', 'Suggestion', 'Typo', 'To check']);
    expect(localizeCategories(next, fileAlts)).toBeNull();
    setLang('ja');
    expect(localizeCategories(next, fileAlts)!.map((c) => c.name)).toEqual(['指摘', '問い', '提案', '誤字脱字', '要確認']);
  });

  it('別の言語の既定の名前で取り込んでも、同じ分類になる', () => {
    setLang('en');
    const cats = defaultCategories();
    expect(resolveCategory(cats, '指摘', fileAlts)).toEqual({ id: 'issue', name: 'Issue' });
    expect(resolveCategory(cats, '独自', fileAlts)).toEqual({ id: 'custom:独自', name: '独自' });
  });
});
