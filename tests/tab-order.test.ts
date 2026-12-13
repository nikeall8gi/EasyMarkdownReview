/**
 * タブの並べ替え：ドラッグ・右クリックの［左へ移動］［右へ移動］。
 */
import { describe, it, expect } from 'vitest';
import { dropSlot, moveItem } from '../src/lib/tabOrder';

const SRC = import.meta.glob('../src/**/*.{ts,svelte}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

describe('moveItem', () => {
  it('右端のタブを先頭へ・先頭を末尾へ動かす', () => {
    const a = ['a', 'b', 'c'];
    expect(moveItem(a, 2, 0)).toBe(true);
    expect(a).toEqual(['c', 'a', 'b']);
    expect(moveItem(a, 0, 2)).toBe(true);
    expect(a).toEqual(['a', 'b', 'c']);
  });
  it('範囲外の位置は端に寄せ、同じ位置・無いタブは何もしない', () => {
    const a = ['a', 'b', 'c'];
    expect(moveItem(a, 0, 99)).toBe(true);
    expect(a).toEqual(['b', 'c', 'a']);
    expect(moveItem(a, 1, 1)).toBe(false);
    expect(moveItem(a, -1, 0)).toBe(false);
    expect(a).toEqual(['b', 'c', 'a']);
  });
});

describe('dropSlot', () => {
  // ドラッグ中のタブを除いた 2 つのタブの中央が 100 と 300
  it('マウスより左にあるタブの数が入れる位置', () => {
    expect(dropSlot([100, 300], 50)).toBe(0);
    expect(dropSlot([100, 300], 200)).toBe(1);
    expect(dropSlot([100, 300], 400)).toBe(2);
  });
});

describe('タブバー', () => {
  const bar = src('components/TabBar.svelte');
  it('HTML のドラッグ（ファイルのドロップと競合する）ではなく、ポインターで並べ替える', () => {
    expect(bar).toContain('onpointerdown={(e) => down(e, t)}');
    expect(bar).toContain('setPointerCapture');
    expect(bar).not.toContain('draggable');
    expect(bar).toContain('app.moveTab(drag.id, drag.slot)');
  });
  it('少し動かすまではクリック・閉じるボタンからは始めない', () => {
    expect(bar).toMatch(/Math\.abs\(dx\) < 6/);
    expect(bar).toContain(".closest('.close')");
  });
  it('右クリックで左右へ移動できる', () => {
    expect(bar).toContain("label: tl('左へ移動')");
    expect(bar).toContain("label: tl('右へ移動')");
  });
  it('ツアー・使い方で案内する', () => {
    expect(src('components/Tour.svelte')).toContain('[data-tour="tabs"]');
    expect(src('components/HelpView.svelte')).toContain('タブの並びを変えたい');
  });
});
