/**
 * 履歴から選ぶ入力欄は、WebView2 の <datalist>（幅・配色を変えられず、長いパスの末尾が切れて黒い一覧になる）を使わず、
 * ComboInput で表示する。パスはファイル名を大きく、フォルダーを下に小さく表示する。
 */
import { describe, it, expect } from 'vitest';

const SRC = import.meta.glob('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('履歴から選ぶ入力欄', () => {
  it('<datalist> を使っていない', () => {
    const used = Object.entries(SRC)
      .filter(([p, s]) => !p.endsWith('ComboInput.svelte') && (/<datalist/.test(s) || /\slist="/.test(s)))
      .map(([p]) => p);
    expect(used).toEqual([]);
  });

  it('ファイルまたはフォルダーの選択では、パスの表示（ファイル名＋フォルダー）を使う', () => {
    const sel = SRC['../src/components/SelectView.svelte'];
    expect(sel.match(/<ComboInput kind="path"/g)?.length).toBe(2);
    const combo = SRC['../src/components/ComboInput.svelte'];
    expect(combo).toContain('class="nm"');
    expect(combo).toContain('class="dir"');
    // 一覧はダイアログの枠に切られないよう最前面（popover）に出す
    expect(combo).toContain('popover="manual"');
  });

  it('一覧を開いている間の Esc・Enter・↑↓ は、画面全体のキー操作より一覧を優先する', () => {
    const app = SRC['../src/App.svelte'];
    expect(app).toMatch(/aria-expanded'\) === 'true'/);
  });
});
