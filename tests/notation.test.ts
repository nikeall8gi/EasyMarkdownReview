import { describe, expect, it } from 'vitest';
import { checkNotation, DEFAULT_NOTATION, maskMarkdown, notationCommentBody, parseDictionary, snippet, toFullKana } from '../src/lib/notation';
import { mergeSettings } from '../src/lib/settings';

const opt = (o: Partial<typeof DEFAULT_NOTATION> = {}) => ({ ...DEFAULT_NOTATION, ...o });
const brief = (text: string, o = {}) => checkNotation(text, opt(o)).map((i) => `${i.kind}:${i.text}→${i.suggestion}@${i.hits.map((h) => `${h.line}:${h.from}`).join(',')}`);

describe('表記チェック', () => {
  it('両方の書き方があるときだけ、多い方に揃える（カタカナ語の一部は数えない）', () => {
    const t = ['サーバーを起動する。', 'サーバーの設定', 'サーバ名を入力', 'ユーザー', 'スーパーサーバーズ'].join('\n');
    expect(brief(t)).toEqual(['variant:サーバ→サーバー@3:0']);
    // 片方だけなら何も出さない
    expect(brief('サーバ名\nサーバの設定')).toEqual([]);
    // 同数なら表の先頭の書き方
    expect(brief('サーバ\nサーバー')).toEqual(['variant:サーバ→サーバー@1:0']);
    expect(checkNotation('サーバ\nサーバ\nサーバー', opt())[0]).toMatchObject({ text: 'サーバー', suggestion: 'サーバ', majorityCount: 2 });
  });

  it('長い書き方の一部を短い書き方として数えない', () => {
    expect(brief('申し込み\n申込み\n申込み')).toEqual(['variant:申し込み→申込み@1:0']);
    expect(brief('取消し\n取消\n取消')).toEqual(['variant:取消し→取消@1:0']);
  });

  it('動詞として活用している所は、名詞の書き方と混ぜて数えない', () => {
    // 「取消して」を「取消て」に直すよう勧めない
    expect(brief('取消ボタン\n取消の確認\n注文を取消して\n予約を取消してから')).toEqual([]);
    expect(brief('申込みます\n申込\n申込\n申込む')).toEqual([]);
    // 送り仮名が同じ書き方どうしなら、動詞でも揃える
    expect(brief('取り消して\n取り消した\n取消して')).toEqual(['variant:取消し→取り消し@3:0']);
    // 名詞と動詞は別々に数える（名詞は「取消」が多いが、動詞の「取り消して」は直さない）
    expect(brief('取消\n取消\n取り消し\n取り消して')).toEqual(['variant:取り消し→取消@3:0']);
    // 名詞の後ろの助詞はそのまま名詞
    expect(brief('取消しを押す\n取消\n取消')).toEqual(['variant:取消し→取消@1:0']);
  });

  it('コード・URL・リンク先・HTML コメント・front matter は調べない', () => {
    const t = ['---', 'title: サーバ', '---', 'サーバー', '`サーバ`', '```', 'サーバ', '```', '[サーバー](https://x.test/サーバ)', '<!-- サーバ', 'サーバ -->', 'http://ｓｅｒｖｅｒ.test'].join('\n');
    expect(brief(t)).toEqual([]);
    const m = maskMarkdown('a `b` c');
    expect(m[0]).toBe('a     c');
  });

  it('句読点・全角英数字・半角カナ', () => {
    const t = 'これは、例です。\nそれは、例です．\nＡＢＣ１２３を使う\nｶﾞｲﾄﾞを読む';
    expect(brief(t)).toEqual(['punct:．→。@2:7', 'fullwidth:ＡＢＣ１２３→ABC123@3:0', 'halfkana:ｶﾞｲﾄﾞ→ガイド@4:0']);
    expect(brief(t, { punctuation: false, fullwidthAlnum: false, halfwidthKana: false })).toEqual([]);
    expect(toFullKana('ﾊﾟｿｺﾝ｡')).toBe('パソコン。');
  });

  it('辞書は常に出し、組み込みより先に並べる。長い語を先に当てる', () => {
    expect(parseDictionary('# 説明\nレビュ,レビュー\n 下記 , 以下 \nだめな行\n同じ,同じ\n見積,見積もり,送り仮名を付ける')).toEqual([
      { from: 'レビュ', to: 'レビュー' },
      { from: '下記', to: '以下' },
      { from: '見積', to: '見積もり', note: '送り仮名を付ける' },
    ]);
    const d = 'ログイン画面,サインイン画面\nログイン,サインイン';
    expect(brief('ログイン画面を開く\nログインする', { dictionary: d })).toEqual(['dictionary:ログイン画面→サインイン画面@1:0', 'dictionary:ログイン→サインイン@2:0']);
  });

  it('コメントの本文と抜き出し', () => {
    const [i] = checkNotation('サーバ\nサーバー\nサーバー', opt());
    expect(notationCommentBody(i)).toBe('「サーバ」→「サーバー」：表記を揃えてください（この文書では「サーバー」が 2 か所）');
    expect(snippet('あいうえおかきくけこさしすせそ', 5, 7, 3)).toEqual({ pre: '…うえお', hit: 'かき', post: 'くけこ…' });
  });

  it('設定は壊れた値を既定に戻す', () => {
    const s = mergeSettings({ notation: { variants: 'x', punctuation: false, dictionary: 5 } }, 'u');
    expect(s.notation).toEqual({ ...DEFAULT_NOTATION, punctuation: false });
  });
});
