/**
 * フォントがこの PC に入っているかを調べる（外部からは読み込まない。Windows に入っているフォントだけを使う）。
 * 指定したフォントで描いた幅が、代わりのフォント（monospace と serif の両方）と同じなら「無い」とみなす。
 */

/** CSS の font-family の先頭のフォント名（引用符を外す） */
export function firstFamily(stack: string): string {
  const m = /^\s*(?:"([^"]+)"|'([^']+)'|([^,]+))/.exec(stack);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

const cache = new Map<string, boolean>();
const SAMPLE = 'あア亜漢字 mmmWWWiiil 0123 ->';

export function fontAvailable(stack: string): boolean {
  const fam = firstFamily(stack);
  if (!fam || /^(sans-serif|serif|monospace)$/i.test(fam)) return true;
  const hit = cache.get(fam);
  if (hit !== undefined) return hit;
  let ok = true;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) {
      const width = (font: string) => {
        ctx.font = `40px ${font}`;
        return ctx.measureText(SAMPLE).width;
      };
      ok = ['monospace', 'serif'].some((base) => width(`"${fam}", ${base}`) !== width(base));
    }
  } catch {
    ok = true; // 調べられないときは選べるままにする
  }
  cache.set(fam, ok);
  return ok;
}
