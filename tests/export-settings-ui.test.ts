import { describe, it, expect } from 'vitest';
import { buildCommentsMarkdown, escapeCell, exportFileName, lineLabel, sortComments } from '../src/lib/exportMd';
import { DEFAULT_CATEGORIES, defaultSettings, mergeSettings, resolveCategory, clampRatio } from '../src/lib/settings';
import { applyLook, isTextInput, zoomDelta } from '../src/lib/ui';
import type { ReviewComment } from '../src/lib/types';

function comment(p: Partial<ReviewComment>): ReviewComment {
  return {
    id: Math.random().toString(36).slice(2),
    side: 'right',
    path: 'C:\\docs\\new.md',
    fileName: 'new.md',
    lineStart: 1,
    lineEnd: 1,
    quote: '',
    categoryId: 'issue',
    categoryName: '指摘',
    author: 'レビュー者',
    body: '本文',
    createdAt: '2026-12-01T09:00:00.000Z',
    status: 'open',
    origin: 'text',
    ...p,
  };
}

describe('コメント一覧の Markdown 出力', () => {
  const ctx = {
    title: 'old.md ↔ new.md',
    leftPath: 'C:\\docs\\old.md',
    rightPath: 'C:\\docs\\new.md',
    reviewer: '山田',
    categories: DEFAULT_CATEGORIES,
    now: new Date(2026, 11, 5, 10, 30),
  };

  it('見出し・対象・件数・一覧表・詳細を出力する', () => {
    const md = buildCommentsMarkdown(
      [
        comment({ lineStart: 10, lineEnd: 12, body: '表現を統一してください', quote: '対象の文' }),
        comment({ side: 'left', lineStart: 3, lineEnd: 3, categoryName: '質問', body: 'これは削除で良い？', status: 'done' }),
      ],
      ctx,
    );
    expect(md).toContain('# レビューコメント一覧: old.md ↔ new.md');
    expect(md).toContain('- 左（旧）: `C:\\docs\\old.md`');
    expect(md).toContain('- 右（新）: `C:\\docs\\new.md`');
    expect(md).toContain('- 出力者: 山田');
    expect(md).toContain('- 出力日時: 2026-12-05 10:30');
    expect(md).toContain('件数: 2 件（未対応 1 件）');
    expect(md).toContain('| No | 分類 | 対象 | 行 | 該当箇所 | コメント | 記入者 | 日時 | 状態 |');
    // 左 → 右の順、行番号順
    const rows = md.split('\n').filter((l) => /^\| \d+ \|/.test(l));
    expect(rows[0]).toContain('| 質問 | 左（旧） | L3 |');
    expect(rows[0]).toContain('対応済');
    expect(rows[1]).toContain('| 指摘 | 右（新） | L10-12 |');
    expect(md).toContain('> 対象の文');
    expect(md).toContain('## 詳細');
  });

  it('表のセル内の | と改行をエスケープする（表が崩れない）', () => {
    const md = buildCommentsMarkdown([comment({ body: 'a|b\nc' })], ctx);
    const row = md.split('\n').find((l) => l.startsWith('| 1 |'))!;
    expect(row).toContain('a\\|b<br>c');
    expect(escapeCell('x\\y')).toBe('x\\\\y');
  });

  it('対応済を除外できる', () => {
    const md = buildCommentsMarkdown([comment({ status: 'done' })], { ...ctx, includeDone: false });
    expect(md).toContain('コメントはありません。');
  });

  it('ファイル名', () => {
    expect(exportFileName('設計書.md', new Date(2026, 0, 9))).toBe('設計書_レビュー_20260109.md');
    expect(exportFileName('a:b/c?.md', new Date(2026, 0, 9))).toBe('a_b_c__レビュー_20260109.md');
  });

  it('lineLabel / sortComments', () => {
    expect(lineLabel({ lineStart: 5, lineEnd: 5 })).toBe('L5');
    expect(lineLabel({ lineStart: 5, lineEnd: 8 })).toBe('L5-8');
    const s = sortComments([comment({ side: 'right', lineStart: 1 }), comment({ side: 'single', lineStart: 9 }), comment({ side: 'left', lineStart: 2 })]);
    expect(s.map((c) => c.side)).toEqual(['single', 'left', 'right']);
  });
});

describe('設定', () => {
  it('既定のテーマはライト。自分で選んでいない「システム設定に合わせる」もライトにし、選んだテーマは保つ', () => {
    expect(defaultSettings().theme).toBe('light');
    expect(mergeSettings({}, 'u').theme).toBe('light');
    expect(mergeSettings({ theme: 'system' }, 'u').theme).toBe('light');
    expect(mergeSettings({ theme: 'system', themeChosen: true }, 'u').theme).toBe('system');
    expect(mergeSettings({ theme: 'dark' }, 'u').theme).toBe('dark');
    expect(mergeSettings({ theme: 'purple' }, 'u').theme).toBe('light');
  });

  it('既定値：読み取り専用・ユーザー名は Windows ログイン名', () => {
    const s = defaultSettings('taro');
    expect(s.editMode).toBe(false);
    expect(s.userName).toBe('taro');
    expect(s.categories.length).toBeGreaterThan(0);
    // WQHD で読みやすい既定サイズ
    expect(s.uiFontSize).toBeGreaterThanOrEqual(14);
    expect(s.previewFontSize).toBeGreaterThanOrEqual(15);
  });

  it('保存値とマージし、不正値は既定値に戻す', () => {
    const s = mergeSettings(
      { userName: '  ', editMode: 'yes', uiFontSize: 999, categories: [{ id: 'x', name: '' }], unknownKey: 1, recent: new Array(30).fill({ kind: 'preview', paths: ['a'], at: 0 }) },
      'fallback',
    );
    expect(s.userName).toBe('fallback');
    expect(s.editMode).toBe(false);
    expect(s.uiFontSize).toBe(28);
    expect(s.categories).toEqual(DEFAULT_CATEGORIES);
    expect((s as unknown as Record<string, unknown>).unknownKey).toBeUndefined();
    expect(s.recent).toHaveLength(12);
  });

  it('ユーザー定義の分類を保持する', () => {
    const cats = [{ id: 'c1', name: '要修正', color: '#ff0000' }];
    expect(mergeSettings({ categories: cats }, 'u').categories).toEqual(cats);
  });
});

describe('コメントの分類・記入者（プルダウン選択または直接入力）', () => {
  it('既存の分類名・ID はその分類になる', () => {
    expect(resolveCategory(DEFAULT_CATEGORIES, DEFAULT_CATEGORIES[1].name)).toEqual({ id: DEFAULT_CATEGORIES[1].id, name: DEFAULT_CATEGORIES[1].name });
    expect(resolveCategory(DEFAULT_CATEGORIES, '  ' + DEFAULT_CATEGORIES[0].name + ' ')).toEqual({ id: DEFAULT_CATEGORIES[0].id, name: DEFAULT_CATEGORIES[0].name });
    expect(resolveCategory(DEFAULT_CATEGORIES, DEFAULT_CATEGORIES[2].id).id).toBe(DEFAULT_CATEGORIES[2].id);
  });
  it('設定にない名前は、その名前の分類として記録する', () => {
    expect(resolveCategory(DEFAULT_CATEGORIES, '要望')).toEqual({ id: 'custom:要望', name: '要望' });
  });
  it('空欄なら先頭の分類', () => {
    expect(resolveCategory(DEFAULT_CATEGORIES, '  ').id).toBe(DEFAULT_CATEGORIES[0].id);
  });
  it('最近使った記入者は文字列だけ・20 件まで保存する', () => {
    const many = Array.from({ length: 30 }, (_, i) => '発言者' + i);
    const s = mergeSettings({ recentAuthors: [...many, '', 3] }, 'me');
    expect(s.recentAuthors).toEqual(many.slice(0, 20));
  });
});

describe('既定値（今回の変更）', () => {
  it('変化点の点滅は既定でオフ', () => {
    expect(defaultSettings('a').blinkMode).toBe('off');
  });
  it('比較はテキスト＋下にプレビュー差分（並列）で開き、スクロールは連動する', () => {
    const d = defaultSettings('a');
    expect(d.defaultCompareView).toBe('side');
    expect(d.diffPaneFollow).toBe(true);
    expect(d.diffPaneDiffOnly).toBe(false);
  });
  it('プレビュー差分ペインの高さは 15〜85% に収める', () => {
    expect(mergeSettings({ diffPaneRatio: 2 }, 'a').diffPaneRatio).toBe(0.85);
    expect(mergeSettings({ diffPaneRatio: 0 }, 'a').diffPaneRatio).toBe(0.15);
    expect(mergeSettings({ diffPaneRatio: 0.5 }, 'a').diffPaneRatio).toBe(0.5);
  });
  it('テキスト比較とプレビュー差分の左右の幅は独立に保存し、15〜85% に収める', () => {
    const d = defaultSettings('a');
    expect([d.textSplitRatio, d.previewSplitRatio]).toEqual([0.5, 0.5]);
    const s = mergeSettings({ textSplitRatio: 0.3, previewSplitRatio: 0.7 }, 'a');
    expect([s.textSplitRatio, s.previewSplitRatio]).toEqual([0.3, 0.7]);
    expect(mergeSettings({ textSplitRatio: 1, previewSplitRatio: -1 }, 'a')).toMatchObject({ textSplitRatio: 0.85, previewSplitRatio: 0.15 });
    expect(mergeSettings({ textSplitRatio: 'x' as unknown as number }, 'a').textSplitRatio).toBe(0.5);
    // 1 ファイルの分割表示（ソースとプレビュー）も、比較とは別に保存する
    expect(d.singleSplitRatio).toBe(0.5);
    expect(mergeSettings({ singleSplitRatio: 0.3 }, 'a')).toMatchObject({ singleSplitRatio: 0.3, previewSplitRatio: 0.5 });
    expect(mergeSettings({ singleSplitRatio: 2 }, 'a').singleSplitRatio).toBe(0.85);
    // 本文の幅：既定は横いっぱい、オフにしたときだけ抑える
    expect([d.previewWide, mergeSettings({ previewWide: false }, 'a').previewWide]).toEqual([true, false]);
    expect(clampRatio(NaN, 0.4)).toBe(0.4);
  });
});

describe('UI ヘルパー', () => {
  const key = (k: string, extra: Partial<KeyboardEvent> = {}) => ({ ctrlKey: true, altKey: false, metaKey: false, key: k, code: '', ...extra });

  it('Ctrl+= / Ctrl++ / Ctrl+;（JIS）で拡大、Ctrl+- で縮小、Ctrl+0 でリセット', () => {
    expect(zoomDelta(key('='))).toBe(10);
    expect(zoomDelta(key('+'))).toBe(10);
    expect(zoomDelta(key(';'))).toBe(10);
    expect(zoomDelta(key('', { code: 'NumpadAdd' }))).toBe(10);
    expect(zoomDelta(key('-'))).toBe(-10);
    expect(zoomDelta(key('0'))).toBe('reset');
    expect(zoomDelta(key('=', { ctrlKey: false }))).toBeNull();
    expect(zoomDelta(key('=', { altKey: true }))).toBeNull();
    expect(zoomDelta(key('a'))).toBeNull();
  });

  it('applyLook', () => {
    const root = document.createElement('div');
    applyLook({ dark: true, uiFont: 'Meiryo', uiSize: 15, codeFont: 'Consolas', previewFont: 'Yu Gothic', redgreen: false, blinkMode: 'finite' }, root);
    expect(root.dataset.theme).toBe('dark');
    expect(root.classList.contains('blink-finite')).toBe(true);
    expect(root.style.getPropertyValue('--ui-size')).toBe('15px');
  });

  it('isTextInput', () => {
    expect(isTextInput(document.createElement('input'))).toBe(true);
    expect(isTextInput(document.createElement('div'))).toBe(false);
    const cm = document.createElement('div');
    cm.className = 'cm-editor';
    const inner = document.createElement('textarea');
    cm.append(inner);
    expect(isTextInput(inner)).toBe(false);
  });
});
