import { describe, expect, it } from 'vitest';
import { checkNotation, DEFAULT_NOTATION, notationCommentBody, glossaryTemplate, migrateDictionary, parseCsv, parseDictionary, parseGlossary, type NotationOptions } from '../src/lib/notation';
import { defaultSettings, mergeSettings } from '../src/lib/settings';

const only = (o: Partial<NotationOptions>): NotationOptions => ({ ...DEFAULT_NOTATION, variants: false, fullwidthAlnum: false, halfwidthKana: false, punctuation: false, links: false, style: false, readability: false, ...o });

describe('文体の混在', () => {
  const doc = [
    '# 概要',
    '',
    'この資料は手順をまとめたものです。',
    '申請は画面から行います。',
    '承認者は内容を確認する。',
    '詳しくは次の章を見てください。',
    '',
    '- 申請書を作る。',
    '- 上長が承認する。',
    '- 経理が支払います。',
    '',
    '| 列 | 説明である。 |',
    '',
    '```',
    'コードの中である。',
    '```',
    '体言止めの文。',
  ].join('\n');

  it('本文と箇条書きを別に数え、少ない方の文の終わりを出す', () => {
    const r = checkNotation(doc, only({ style: true }));
    expect(r.map((i) => [i.note, i.text, i.suggestion, i.majorityCount, i.hits.map((h) => [h.line, h.text])])).toEqual([
      ['本文', 'だ・である', 'です・ます', 3, [[5, '確認する']]],
      ['箇条書き', 'です・ます', 'だ・である', 2, [[10, '払います']]],
    ]);
    expect(notationCommentBody(r[0])).toBe('文体を「です・ます」に揃えてください（この文書の本文は「です・ます」が 3 文）');
  });

  it('片方の文体だけなら出さない', () => {
    expect(checkNotation('今日は晴れです。明日は雨でしょう。\n\n- 傘を持つ。\n- 早く帰る。', only({ style: true }))).toEqual([]);
  });

  it('動詞の終わり（す・く・つ など）も だ・である に数える', () => {
    const r = checkNotation('これは見本です。次も見本です。三つ目です。変わった所は色で示す。結果を書く。', only({ style: true }));
    expect(r[0].hits.map((h) => h.text)).toEqual(['色で示す', '果を書く']);
  });

  it('同じ数なら です・ます に揃える', () => {
    const r = checkNotation('これは本です。それはペンだ。', only({ style: true }));
    expect(r[0].text).toBe('だ・である');
    expect(r[0].hits[0].text).toBe('はペンだ');
  });
});

describe('読みにくい文', () => {
  it('長い文：段落の中の改行はつなぎ、字数を数える（空白は数えない）', () => {
    const a = 'あ'.repeat(60);
    const r = checkNotation(`${a}\n${a}。短い文。\n\n## ${'見'.repeat(200)}`, only({ readability: true }));
    expect(r.map((i) => [i.kind, i.text, i.hits.map((h) => [h.line, h.from, h.to, h.note])])).toEqual([['long', '100 字より長い文', [[1, 0, 60, '121 字']]]]);
    expect(notationCommentBody(r[0], r[0].hits[0])).toBe('長い文です（121 字）：2 つ以上に分けると読みやすくなります');
    expect(checkNotation(`${a}${a}。`, only({ readability: true, sentenceLength: 150 }))).toEqual([]);
  });

  it('読点の多い文', () => {
    const r = checkNotation('まず、次に、さらに、そして、最後に終わる。普通の、文。', only({ readability: true }));
    expect(r.map((i) => [i.kind, i.hits.map((h) => h.note)])).toEqual([['commas', ['読点 4 個']]]);
    expect(checkNotation('まず、次に、さらに、そして終わる。', only({ readability: true, commaLimit: 5 }))).toEqual([]);
  });

  it('二重否定（です・ます の形も）を言い方ごとにまとめる', () => {
    const r = checkNotation('できないわけではない。使えなくはない。来ないとは限りません。できないわけではない。', only({ readability: true }));
    expect(r.map((i) => [i.text, i.hits.length])).toEqual([
      ['ないわけではない', 2],
      ['なくはない', 1],
      ['ないとは限りません', 1],
    ]);
    expect(notationCommentBody(r[0])).toBe('二重否定「ないわけではない」：言い切る形にすると伝わりやすくなります');
  });
});

describe('用語集（CSV）', () => {
  it('CSV：引用符・中の改行・"" を読む', () => {
    expect(parseCsv('﻿a,"b,c","d""e"\r\n"f\ng",h\n')).toEqual([
      ['a', 'b,c', 'd"e'],
      ['f\ng', 'h'],
    ]);
  });

  it('見出しの列から「誤」「正」「説明」を決め、誤の書き方は 1 行に 1 組', () => {
    const csv = '正しい表記,誤った表記,備考\nサインイン,ログイン,画面の言葉に合わせる\nサインイン,ログオン,画面の言葉に合わせる\n以下,下記\n,空\n# メモ,x\nサーバー,サーバー\n';
    const g = parseGlossary(csv);
    expect(g.pairs).toEqual([
      { from: 'ログイン', to: 'サインイン', note: '画面の言葉に合わせる' },
      { from: 'ログオン', to: 'サインイン', note: '画面の言葉に合わせる' },
      { from: '下記', to: '以下' },
    ]);
    expect(g.skipped).toBe(1);
    // 見出しが無ければ 1 列目が誤、2 列目が正
    expect(parseGlossary('レビュ\tレビュー').pairs).toEqual([{ from: 'レビュ', to: 'レビュー' }]);
  });

  it('用語集も辞書と同じく , とタブだけで区切り、「、」「／」「|」「;」「→」は語の一部として読む', () => {
    const csv = '誤,正\nただし、,ただし\nA／B,A/B\nx|y,x｜y\na;b,a；b\nA→B,A⇒B\n"1,000円",1000円\n';
    expect(parseGlossary(csv).pairs.map((p) => [p.from, p.to])).toEqual([
      ['ただし、', 'ただし'],
      ['A／B', 'A/B'],
      ['x|y', 'x｜y'],
      ['a;b', 'a；b'],
      ['A→B', 'A⇒B'],
      ['1,000円', '1000円'],
    ]);
    // Excel のセルの中の改行は、行を分けたのと同じ
    expect(parseGlossary('誤,正\n"ログイン\nログオン",サインイン').pairs.map((p) => p.from)).toEqual(['ログイン', 'ログオン']);
  });

  it('テンプレートは Excel で開ける形で、そのまま読める（メモの行は読まない）', () => {
    const t = glossaryTemplate();
    expect(t.startsWith('\ufeff使わない書き方,正しい書き方,説明\r\n')).toBe(true);
    expect(t.replace(/\r\n/g, '')).not.toContain('\n');
    const g = parseGlossary(t);
    expect(g.pairs).toEqual([
      { from: 'ユーザ', to: 'ユーザー', note: '長音を付ける' },
      { from: '問合せ', to: '問い合わせ', note: '送り仮名をそろえる' },
      { from: '問い合せ', to: '問い合わせ', note: '送り仮名をそろえる' },
      { from: '下さい', to: 'ください', note: '補助動詞はひらがな' },
    ]);
    expect(g.skipped).toBe(0);
  });

  it('辞書が先、用語集は残りの所に当て、説明をコメントに添える', () => {
    const g = parseGlossary('誤,正,説明\nログイン,サインイン,画面に合わせる\nダイアログ,画面,\n').pairs;
    const r = checkNotation('ログインしてダイアログを開く。ログイン画面。', only({ dictionary: 'ダイアログ,小画面' }), g);
    expect(r.map((i) => [i.kind, i.text, i.suggestion, i.hits.length])).toEqual([
      ['dictionary', 'ダイアログ', '小画面', 1],
      ['glossary', 'ログイン', 'サインイン', 2],
    ]);
    expect(notationCommentBody(r[1])).toBe('「ログイン」→「サインイン」：用語集の表記に揃えてください（画面に合わせる）');
  });

  it('何千組あっても速い', () => {
    const csv = Array.from({ length: 5000 }, (_, k) => `語${k}x,語${k}y`).join('\n');
    const g = parseGlossary(csv).pairs;
    const text = Array.from({ length: 2000 }, (_, k) => `語${k}x を使う行です。`).join('\n');
    const t0 = performance.now();
    const r = checkNotation(text, only({}), g);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(r.length).toBe(2000);
  });

  it('辞書は表から貼った「誤<タブ>正」も読む', () => {
    expect(parseDictionary('レビュ\tレビュー\n下記,以下')).toEqual([
      { from: 'レビュ', to: 'レビュー' },
      { from: '下記', to: '以下' },
    ]);
  });

  it('辞書の → や = は区切りにせず、語の一部として当てる。, を含む語は "…" でくくる', () => {
    expect(parseDictionary('A→B,A⇒B\nx = y,x＝y\n"1,000円",1000円\nだめ → 行')).toEqual([
      { from: 'A→B', to: 'A⇒B' },
      { from: 'x = y', to: 'x＝y' },
      { from: '1,000円', to: '1000円' },
    ]);
    const r = checkNotation('手順は A→B の順。', only({ dictionary: 'A→B,A⇒B' }));
    expect(r.map((i) => [i.kind, i.text, i.suggestion])).toEqual([['dictionary', 'A→B', 'A⇒B']]);
  });

  it('辞書の説明（3 列目）をコメントに添える', () => {
    const [i] = checkNotation('下記の通り。', only({ dictionary: '下記,以下,社内の決まり' }));
    expect(notationCommentBody(i)).toBe('「下記」→「以下」：辞書の表記に揃えてください（社内の決まり）');
  });

  it('前の書き方（誤 → 正 など）は「誤,正」に直す。今の書き方の行とメモはそのまま', () => {
    const old = '# メモ → そのまま\r\nレビュ → レビュー\r\n下記=以下\r\n見積 -> 見積もり\r\n単価 => "円"\r\nA→B,A⇒B\r\n説明だけの行';
    expect(migrateDictionary(old)).toBe('# メモ → そのまま\r\nレビュ,レビュー\r\n下記,以下\r\n見積,見積もり\r\n単価,"""円"""\r\nA→B,A⇒B\r\n説明だけの行');
    expect(migrateDictionary(migrateDictionary(old))).toBe(migrateDictionary(old));
    expect(parseDictionary(migrateDictionary(old))).toContainEqual({ from: '単価', to: '"円"' });
    expect(mergeSettings({ notation: { dictionary: 'レビュ → レビュー' } }, 'u').notation.dictionary).toBe('レビュ,レビュー');
  });
});

describe('設定', () => {
  it('既定と、おかしな値を直す', () => {
    const d = defaultSettings().notation;
    expect([d.style, d.readability, d.sentenceLength, d.commaLimit, d.glossaryPath]).toEqual([true, true, 100, 4, '']);
    const m = mergeSettings({ notation: { style: false, sentenceLength: 5, commaLimit: 99, glossaryPath: 7 } }, '').notation;
    expect([m.style, m.readability, m.sentenceLength, m.commaLimit, m.glossaryPath]).toEqual([false, true, 40, 10, '']);
  });
});
