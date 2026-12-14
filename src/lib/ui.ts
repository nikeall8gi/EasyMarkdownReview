/** メイン画面・ポップアップ共通の小さな UI ヘルパー */

/** Ctrl+= / Ctrl++ / Ctrl+; （JIS 配列）/ Ctrl+- / Ctrl+0 を拡大率の変化量に変換する */
export function zoomDelta(e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'metaKey' | 'key' | 'code'>): number | 'reset' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === '=' || e.key === '+' || e.key === ';' || e.code === 'NumpadAdd') return 10;
  if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') return -10;
  if (e.key === '0' || e.code === 'Numpad0') return 'reset';
  return null;
}

export interface Look {
  dark: boolean;
  uiFont: string;
  uiSize: number;
  codeFont: string;
  previewFont: string;
  redgreen: boolean;
  /** 追加した文字に下線を付ける（省略時は付ける） */
  insUnderline?: boolean;
  blinkMode: 'off' | 'finite' | 'infinite';
}

/** テーマ・フォント・差分色・点滅をルート要素へ反映する */
export function applyLook(o: Look, root: HTMLElement = document.documentElement) {
  root.dataset.theme = o.dark ? 'dark' : 'light';
  root.classList.toggle('diff-redgreen', o.redgreen);
  root.classList.toggle('ins-no-underline', o.insUnderline === false);
  root.classList.toggle('blink-finite', o.blinkMode === 'finite');
  root.classList.toggle('blink-infinite', o.blinkMode === 'infinite');
  root.style.setProperty('--ui-font', o.uiFont);
  root.style.setProperty('--ui-size', `${o.uiSize}px`);
  root.style.setProperty('--code-font', o.codeFont);
  root.style.setProperty('--preview-font', o.previewFont);
  root.style.colorScheme = o.dark ? 'dark' : 'light';
}

/** 入力欄にフォーカスがあるか（ショートカットを横取りしないため） */
export function isTextInput(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.closest('.cm-editor')) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true;
}
