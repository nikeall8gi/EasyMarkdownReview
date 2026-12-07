/**
 * 設定画面の見直し
 * - 文章は短く：説明に「。」を使わない（1 項目 1 文。かっこの中の「。」や、文の途中の「。」で変になるのを防ぐ）
 * - 選び方は絵で見せる（テーマ・メモリ・比較の表示・変化点の色・図の見た目はカード）
 * - 数字の入力欄の文字は小さくしない
 * - 既定のフォントは Meiryo UI 14／Cascadia Mono 15／メイリオ 15。以前の既定のままの人は新しい既定に移す
 */
import { describe, it, expect } from 'vitest';
// @ts-ignore 型定義（@types/node）を入れずに、テストでだけ Node の fs を使う
import { readFileSync } from 'node:fs';
import { DEFAULT_FONTS, DEFAULT_FONT_SIZES, FONT_CHOICES, defaultSettings, mergeSettings } from '../src/lib/settings';
import { firstFamily } from '../src/lib/fonts';

const SRC = import.meta.glob('../src/components/*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const view = SRC['../src/components/SettingsView.svelte'];
const markup = view.slice(view.indexOf('</script>'), view.indexOf('<style>'));
const style = view.slice(view.indexOf('<style>'));

describe('設定画面の文章', () => {
  it('説明文に「。」を使わない（画面に出る文字すべて）', () => {
    const script = view.slice(0, view.indexOf('</script>')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(markup.match(/[^\n]*。[^\n]*/g) ?? []).toEqual([]);
    expect(script.match(/'[^'\n]*。[^'\n]*'/g) ?? []).toEqual([]);
  });

  it('説明は短い（1 項目 60 文字まで）', () => {
    const long = [...markup.matchAll(/<div class="lbl">[\s\S]*?<span>([^<{]+)/g)]
      .map((m) => m[1].trim())
      .filter((t) => t.length > 60);
    expect(long).toEqual([]);
  });

  it('見た目を選ぶ項目は絵のカードで選ぶ', () => {
    for (const art of ['theme-light', 'theme-dark', 'theme-system', 'mem-standard', 'mem-large', 'view-text', 'view-side', 'view-inline', 'color-red', 'color-redgreen', 'mm-classic', 'mm-neo']) {
      expect(markup, art).toContain(`art: '${art}'`);
      expect(SRC['../src/components/SettingsArt.svelte'], art).toContain(`'${art}'`);
    }
    // セキュリティは通信の流れを図で示す
    expect(markup).toContain('class="secart"');
  });

  it('数字の入力欄の文字は 15px 以上（分類の番号の小さい文字が効かない）', () => {
    expect(markup).not.toContain('class="input num"');
    const m = /\.numbox input \{[^}]*font-size:\s*(\d+)px/.exec(style);
    expect(Number(m?.[1])).toBeGreaterThanOrEqual(15);
    expect(style).not.toMatch(/^\s*\.num \{/m);
  });
});

describe('フォント', () => {
  it('既定は Meiryo UI 14／Cascadia Mono 15／メイリオ 15', () => {
    expect(firstFamily(DEFAULT_FONTS.ui)).toBe('Meiryo UI');
    expect(firstFamily(DEFAULT_FONTS.code)).toBe('Cascadia Mono');
    expect(firstFamily(DEFAULT_FONTS.preview)).toBe('Meiryo');
    expect(DEFAULT_FONT_SIZES).toEqual({ ui: 14, code: 15, preview: 15 });
    const s = defaultSettings('u');
    expect([s.uiFontFamily, s.codeFontFamily, s.previewFontFamily]).toEqual([DEFAULT_FONTS.ui, DEFAULT_FONTS.code, DEFAULT_FONTS.preview]);
    expect([s.uiFontSize, s.codeFontSize, s.previewFontSize]).toEqual([14, 15, 15]);
  });

  it('画面の既定（CSS）も同じフォント', () => {
    const root = readFileSync('src/styles/fluent.css', 'utf8');
    expect(root).toContain(`--ui-font: ${DEFAULT_FONTS.ui};`);
    expect(root).toContain(`--code-font: ${DEFAULT_FONTS.code};`);
    expect(root).toContain(`--preview-font: ${DEFAULT_FONTS.preview};`);
    expect(root).toContain('--preview-size: 15px;');
  });

  it('以前の既定のままの人は新しい既定に移し、自分で選んだフォントはそのまま', () => {
    const old = {
      uiFontFamily: '"Segoe UI Variable Text", "Segoe UI", "Yu Gothic UI", "Meiryo UI", sans-serif',
      codeFontFamily: '"BIZ UDGothic", "Cascadia Mono", Consolas, "MS Gothic", monospace',
      previewFontFamily: '"BIZ UDPGothic", "Yu Gothic UI", "Segoe UI", Meiryo, sans-serif',
      previewFontSize: 16,
    };
    const a = mergeSettings(old, 'u');
    expect([a.uiFontFamily, a.codeFontFamily, a.previewFontFamily, a.previewFontSize]).toEqual([DEFAULT_FONTS.ui, DEFAULT_FONTS.code, DEFAULT_FONTS.preview, 15]);
    // 自分で選んだもの
    const mine = mergeSettings({ uiFontFamily: '"Yu Gothic UI", "Segoe UI", sans-serif', previewFontSize: 16 }, 'u');
    expect(mine.uiFontFamily).toBe('"Yu Gothic UI", "Segoe UI", sans-serif');
    expect(mine.previewFontSize).toBe(16);
    // 移した後（fontDefaultsVer: 2）は、以前の既定を選び直しても戻さない
    const again = mergeSettings({ ...old, fontDefaultsVer: 2 }, 'u');
    expect(again.uiFontFamily).toBe(old.uiFontFamily);
  });

  it('選択肢を増やした（それぞれ 8 種類以上、先頭は既定、重複なし）', () => {
    for (const k of ['ui', 'code', 'preview'] as const) {
      const list = FONT_CHOICES[k];
      expect(list.length, k).toBeGreaterThanOrEqual(8);
      expect(list[0].value).toBe(DEFAULT_FONTS[k]);
      expect(list[0].label).toContain('（標準）');
      expect(new Set(list.map((c) => c.value)).size).toBe(list.length);
      expect(new Set(list.map((c) => c.label)).size).toBe(list.length);
    }
  });

  it('フォントは外部から読み込まない（Windows に入っているものだけ）', () => {
    const all = [...FONT_CHOICES.ui, ...FONT_CHOICES.code, ...FONT_CHOICES.preview].map((c) => c.value).join(' ');
    expect(all).not.toMatch(/url\(|https?:|@import/);
    expect(SRC['../src/components/FontPicker.svelte']).not.toMatch(/https?:\/\/|FontFace|@font-face/);
  });
});
