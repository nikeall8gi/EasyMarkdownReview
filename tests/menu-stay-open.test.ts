/** メニュー：チェックは続けて選べる・カーソルが離れたら閉じる。比較ボタンは常に見える */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { closeOnLeave, LEAVE_MS } from '../src/lib/closeOnLeave';

const SRC = import.meta.glob('../src/**/*.{ts,svelte}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const src = (p: string) => SRC[`../src/${p}`];

describe('カーソルが離れたらメニューを閉じる', () => {
  let el: HTMLElement;
  let hover = true;
  const move = (x: number, y: number) => window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
  beforeEach(() => {
    vi.useFakeTimers();
    hover = true;
    el = document.createElement('div');
    el.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 400, width: 200, height: 300, x: 100, y: 100, toJSON: () => '' }) as DOMRect;
    el.matches = (() => hover) as unknown as typeof el.matches;
  });
  afterEach(() => vi.useRealTimers());

  it('離れて少し待つと閉じる。すぐ戻れば閉じない', () => {
    const close = vi.fn();
    const off = closeOnLeave(() => [el, null], close);
    move(200, 200);
    move(600, 600);
    vi.advanceTimersByTime(LEAVE_MS - 50);
    move(200, 200);
    vi.advanceTimersByTime(LEAVE_MS * 2);
    expect(close).not.toHaveBeenCalled();
    move(600, 600);
    vi.advanceTimersByTime(LEAVE_MS);
    expect(close).toHaveBeenCalledTimes(1);
    off();
  });
  it('ウィンドウの外へ出ても閉じる', () => {
    const close = vi.fn();
    const off = closeOnLeave(() => [el], close);
    move(200, 200);
    document.documentElement.dispatchEvent(new MouseEvent('pointerleave'));
    vi.advanceTimersByTime(LEAVE_MS);
    expect(close).toHaveBeenCalledTimes(1);
    off();
  });
  it('キーボードで開いたときは、一度カーソルが入るまで閉じない', () => {
    hover = false;
    const close = vi.fn();
    const off = closeOnLeave(() => [el], close);
    move(600, 600);
    vi.advanceTimersByTime(LEAVE_MS * 2);
    expect(close).not.toHaveBeenCalled();
    off();
  });
  it('閉じたあとは見張らない', () => {
    const close = vi.fn();
    const off = closeOnLeave(() => [el], close);
    move(600, 600);
    off();
    vi.advanceTimersByTime(LEAVE_MS * 2);
    expect(close).not.toHaveBeenCalled();
  });
});

describe('チェックの項目は、選んでもメニューを閉じない', () => {
  it('メニューバーとツールバーの一覧', () => {
    expect(src('components/MenuBar.svelte')).toContain('if (it.checked === undefined) close();');
    expect(src('components/ContextMenu.svelte')).toContain('if (it.checked === undefined) onClose();');
  });
  it('ツールバーの一覧は、チェックの状態をその場で反映する', () => {
    const t = src('components/Toolbar.svelte');
    expect(t).toContain('drop(e, () => app.controller()?.viewMenu?.() ?? []);');
    expect(t).not.toContain("'check'");
  });
});

describe('比較ボタンは、スクロールしなくても見える', () => {
  it('左右個別指定は、コミットが多くても欄を伸ばさず、ボタンを下に固定する', () => {
    const f = src('components/GitLabFreeCompare.svelte').replace(/\r\n/g, '\n');
    expect(f).toContain('flex: 1 0 340px;\n    min-height: 0;');
    expect(f).toContain('.acts {\n    position: sticky;');
  });
  it('ファイル比較・マージリクエストも同じ', () => {
    expect(src('components/GitLabView.svelte').replace(/\r\n/g, '\n')).toContain('.hist > .acts {\n    position: sticky;');
  });
});
