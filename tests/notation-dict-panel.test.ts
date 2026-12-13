import { describe, expect, it } from 'vitest';
import { checkNotation, DEFAULT_NOTATION, dictionaryEntries, dictionaryLine, maskCode, mermaidLabels, parseDictionary, putDictionaryEntry } from '../src/lib/notation';

const opt = (dictionary: string) => ({ ...DEFAULT_NOTATION, dictionary });

describe('Mermaid の図の文字も辞書で調べる', () => {
  const md = ['```mermaid', 'flowchart LR', '  A[申請者] --> B{上長承認}', '  B -->|承認| C[経理確認 (一次)]', '  B -->|差戻し| A', '```', ''].join('\n');

  it('ノードの名前と矢印の文字に辞書が当たる', () => {
    const r = checkNotation(md, opt('差戻し,差戻\n経理確認,経理チェック'));
    expect(r.map((i) => [i.text, i.hits.map((h) => h.line)])).toEqual([
      ['経理確認', [4]],
      ['差戻し', [5]],
    ]);
  });

  it('ID・矢印・キーワード・%% のメモは調べない', () => {
    expect(mermaidLabels('  B -->|承認| C[経理確認]').trim()).toBe('承認    経理確認');
    expect(mermaidLabels('%% 差戻し').trim()).toBe('');
    expect(mermaidLabels('  Alice->>Bob: 差戻しです').trim()).toBe('差戻しです');
    expect(mermaidLabels('title 承認の流れ').trim()).toBe('承認の流れ');
    // 位置は変えない
    expect(mermaidLabels('A[x] --> B').length).toBe('A[x] --> B'.length);
  });

  it('ふつうのコードブロックと、文のチェック（文体・長い文）は図を除いたまま', () => {
    expect(checkNotation('```js\n差戻し\n```\n', opt('差戻し,差戻'))).toEqual([]);
    expect(maskCode(md).join('').trim()).toBe('');
    const long = '```mermaid\nflowchart LR\n  A["' + 'あ'.repeat(150) + '"]\n```\n';
    expect(checkNotation(long, { ...DEFAULT_NOTATION, readability: true }).filter((i) => i.kind === 'long')).toEqual([]);
  });
});

describe('辞書を一覧から直す', () => {
  it('行の番号つきで読み、メモと空行は飛ばす', () => {
    expect(dictionaryEntries('# メモ\nレビュ,レビュー\n\n下記,以下,社内の決まり')).toEqual([
      { line: 1, from: 'レビュ', to: 'レビュー' },
      { line: 3, from: '下記', to: '以下', note: '社内の決まり' },
    ]);
  });

  it(', や " を含む語はくくって書き、読み直すと同じ', () => {
    const p = { from: '1,000円', to: '1000円', note: 'Say "yes"' };
    expect(dictionaryLine(p)).toBe('"1,000円",1000円,"Say ""yes"""');
    expect(parseDictionary(dictionaryLine(p))).toEqual([p]);
  });

  it('足す・同じ「誤」を直す・行を直す・消す（メモの行は残す）', () => {
    let s = '# 社内\r\nレビュ,レビュー\r\n';
    s = putDictionaryEntry(s, { from: '下記', to: '以下' });
    expect(s).toBe('# 社内\r\nレビュ,レビュー\r\n下記,以下');
    s = putDictionaryEntry(s, { from: 'レビュ', to: 'レビュー', note: '長音' });
    expect(s).toBe('# 社内\r\nレビュ,レビュー,長音\r\n下記,以下');
    s = putDictionaryEntry(s, { from: '下記', to: '次' }, 2);
    expect(s).toBe('# 社内\r\nレビュ,レビュー,長音\r\n下記,次');
    s = putDictionaryEntry(s, null, 1);
    expect(s).toBe('# 社内\r\n下記,次');
    expect(putDictionaryEntry('', { from: 'A→B', to: 'A⇒B' })).toBe('A→B,A⇒B');
  });
});
