// 編集で行が増減したとき、コメントの行番号が本文に付いていく（src/lib/editor/commentLines.ts）
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { mapCommentLines } from '../src/lib/editor/commentLines';
import type { ReviewComment } from '../src/lib/types';

const c = (id: string, lineStart: number, lineEnd: number, side: ReviewComment['side'] = 'right') => ({ id, side, lineStart, lineEnd }) as ReviewComment;

function edit(doc: string, change: { from: number; to?: number; insert?: string }, comments: ReviewComment[]) {
  const s = EditorState.create({ doc });
  const tr = s.update({ changes: change });
  return mapCommentLines(comments, 'right', s.doc, tr.state.doc, tr.changes);
}

describe('コメントの行番号を編集に合わせる', () => {
  const doc = 'a\nb\nc\nd\n';

  it('上に行を足すと下へずれる・消すと上へずれる', () => {
    expect(edit(doc, { from: 0, insert: 'x\ny\n' }, [c('1', 3, 4)])).toEqual([{ id: '1', lineStart: 5, lineEnd: 6 }]);
    expect(edit(doc, { from: 0, to: 2 }, [c('1', 3, 4)])).toEqual([{ id: '1', lineStart: 2, lineEnd: 3 }]);
  });

  it('下で編集しても動かない。反対側のコメントも動かない', () => {
    expect(edit(doc, { from: 6, insert: 'z\n' }, [c('1', 1, 2), c('2', 1, 1, 'left')])).toEqual([]);
  });

  it('範囲の中で行を足すと範囲が広がる', () => {
    expect(edit(doc, { from: 3, insert: 'q\n' }, [c('1', 1, 3)])).toEqual([{ id: '1', lineStart: 1, lineEnd: 4 }]);
  });

  it('行の中の編集では動かない', () => {
    expect(edit(doc, { from: 2, insert: 'bb' }, [c('1', 2, 2)])).toEqual([]);
  });
});
