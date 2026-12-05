// 外部通信の遮断を最優先で有効化（必ず最初の import にすること）
import './lib/security/install';
import './styles/fluent.css';
import './styles/preview.css';
import { mount } from 'svelte';

const target = document.getElementById('app')!;
const isPopup = new URLSearchParams(location.search).get('view') === 'popup';

// メイン画面とポップアップで必要なコードだけを読み込む
const Component = isPopup ? (await import('./popup/PopupApp.svelte')).default : (await import('./App.svelte')).default;

mount(Component, { target });
