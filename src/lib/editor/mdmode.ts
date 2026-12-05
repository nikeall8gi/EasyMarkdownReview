/**
 * テキスト比較用の軽量 Markdown 色分け（表示中の行だけを逐次解析する StreamLanguage）。
 * 本格的なパーサー（lang-markdown + HTML/CSS/JS）は重いので使わない。
 */
import { StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

interface MdState {
  fence: string | null;
}

export const mdLanguage = StreamLanguage.define<MdState>({
  name: 'markdown-lite',
  startState: () => ({ fence: null }),
  copyState: (s) => ({ fence: s.fence }),
  token(stream, state) {
    if (stream.sol()) {
      const fence = stream.match(/^\s*(`{3,}|~{3,})/, false) as RegExpMatchArray | null;
      if (fence) {
        const mark = fence[1][0];
        if (state.fence === null) state.fence = mark;
        else if (state.fence === mark) state.fence = null;
        stream.skipToEnd();
        return 'meta';
      }
      if (state.fence !== null) {
        stream.skipToEnd();
        return 'monospace';
      }
      if (stream.match(/^#{1,6}\s.*$/)) return 'heading';
      if (stream.match(/^\s*>.*$/)) return 'quote';
      if (stream.match(/^\s*([-*_])(\s*\1){2,}\s*$/)) return 'contentSeparator';
      if (stream.match(/^\s*([-*+]|\d+[.)])\s/)) return 'list';
      if (stream.match(/^\s*\|/)) return 'meta';
    }
    if (state.fence !== null) {
      stream.skipToEnd();
      return 'monospace';
    }
    if (stream.match(/^`[^`]+`/)) return 'monospace';
    if (stream.match(/^\*\*[^*]+\*\*/) || stream.match(/^__[^_]+__/)) return 'strong';
    if (stream.match(/^!?\[[^\]]*\]\([^)]*\)/)) return 'link';
    if (stream.match(/^<[^>]+>/)) return 'meta';
    if (stream.match(/^\|/)) return 'meta';
    stream.next();
    return null;
  },
});

export const mdHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.heading, fontWeight: '700', color: 'var(--md-heading)' },
    { tag: t.strong, fontWeight: '700' },
    { tag: t.link, color: 'var(--brand-fg)' },
    { tag: t.quote, color: 'var(--fg3)' },
    { tag: t.list, color: 'var(--md-list)' },
    { tag: t.meta, color: 'var(--fg4)' },
    { tag: t.monospace, color: 'var(--md-code)' },
    { tag: t.contentSeparator, color: 'var(--fg4)' },
  ]),
);
