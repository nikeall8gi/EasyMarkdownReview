import { describe, it, expect } from 'vitest';
import { renderDoc } from '../src/lib/markdown/render';
import { alignBlocks } from '../src/lib/markdown/align';
import { markModified } from '../src/lib/markdown/inlineDiff';

const statuses = (a: string, b: string) => alignBlocks(renderDoc(a).blocks, renderDoc(b).blocks).map((r) => r.status);

describe('ブロック分割（すべての Markdown 要素がプレビューに出る）', () => {
  it('どの種類のブロックも欠落しない', () => {
    const md = [
      '# 見出し', '', '段落', '', '- 箇条書き', '', '1. 番号', '', '> 引用', '', '```js', 'const a = 1;', '```', '',
      '    インデントのコード', '', '---', '', '| a | b |', '|---|---|', '| 1 | 2 |', '', '<div>HTML</div>', '',
      '```mermaid', 'graph TD', 'A-->B', '```', '',
    ].join('\n');
    const r = renderDoc(md);
    expect(r.blocks.map((b) => b.type)).toEqual([
      'heading', 'paragraph', 'bullet_list', 'ordered_list', 'blockquote', 'code', 'code_block', 'hr', 'table', 'html_block', 'mermaid',
    ]);
    const code = r.blocks.find((b) => b.type === 'code')!;
    expect(code.el.tagName).toBe('PRE');
    expect(code.el.textContent).toContain('const a = 1;');
    expect([code.lineStart, code.lineEnd]).toEqual([11, 13]);
  });
});

describe('プレビュー差分：ブロックの対応付け', () => {
  it('同じ文書はすべて same', () => {
    const md = '# 見出し\n\n本文です。\n\n- a\n- b\n';
    expect(statuses(md, md)).toEqual(['same', 'same', 'same']);
  });

  it('追加・削除・変更を判別する', () => {
    const a = '# 見出し\n\n変更前の段落です。内容はほぼ同じ。\n\n削除される段落\n';
    const b = '# 見出し\n\n変更後の段落です。内容はほぼ同じ。\n\n```js\nconsole.log(1)\n```\n';
    const s = statuses(a, b);
    expect(s[0]).toBe('same');
    expect(s).toContain('modified');
    expect(s.filter((x) => x === 'added' || x === 'removed').length).toBeGreaterThanOrEqual(2);
  });

  it('全行の左右が漏れなく対応する', () => {
    const a = renderDoc('A\n\nB\n\nC\n\nD\n').blocks;
    const b = renderDoc('A\n\nX\n\nC\n\nE\n\nF\n').blocks;
    const rows = alignBlocks(a, b);
    expect(rows.filter((r) => r.left).map((r) => r.left!.index)).toEqual(a.map((x) => x.index));
    expect(rows.filter((r) => r.right).map((r) => r.right!.index)).toEqual(b.map((x) => x.index));
  });
});

describe('プレビュー差分：語単位の強調', () => {
  function els(a: string, b: string) {
    const x = document.createElement('p');
    x.textContent = a;
    const y = document.createElement('p');
    y.textContent = b;
    return [x, y] as const;
  }

  it('並列表示：削除語・追加語に印を付ける', () => {
    const [x, y] = els('今日は晴れです', '今日は雨です');
    const r = markModified(x, y, 'side');
    expect(r.changed).toBe(true);
    expect(x.querySelector('.emr-del')?.textContent).toContain('晴れ');
    expect(y.querySelector('.emr-ins')?.textContent).toContain('雨');
    expect(x.textContent).toBe('今日は晴れです');
    expect(y.textContent).toBe('今日は雨です');
  });

  it('見え消し：新しい側に削除語を取り消し線で挿入する', () => {
    const [x, y] = els('今日は晴れです', '今日は雨です');
    markModified(x, y, 'inline');
    const del = y.querySelector('.emr-del');
    expect(del?.textContent).toContain('晴れ');
    expect(y.querySelector('.emr-ins')?.textContent).toContain('雨');
    expect(y.textContent).toContain('晴れ');
    expect(y.textContent).toContain('雨');
  });

  it('同じ内容なら changed=false', () => {
    const [x, y] = els('同じ文章', '同じ文章');
    expect(markModified(x, y, 'side').changed).toBe(false);
  });
});
