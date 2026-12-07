// 外部通信の遮断を最優先で有効化（必ず最初の import にすること）
import './lib/security/install';
import './styles/fluent.css';
import './styles/preview.css';
import { mount } from 'svelte';
import { api } from './lib/api';

// 想定外のエラーを PC 内のエラーログに残す（外部へは送らない）
const logError = (source: string, e: unknown) => {
  const msg = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
  api.writeLog(source, msg).catch(() => {});
};
window.addEventListener('error', (ev) => logError('想定外のエラー', ev.error ?? ev.message));
window.addEventListener('unhandledrejection', (ev) => logError('想定外のエラー（非同期）', ev.reason));

const target = document.getElementById('app')!;
const isPopup = new URLSearchParams(location.search).get('view') === 'popup';

// メイン画面とポップアップで必要なコードだけを読み込む
const Component = isPopup ? (await import('./popup/PopupApp.svelte')).default : (await import('./App.svelte')).default;

mount(Component, { target });
