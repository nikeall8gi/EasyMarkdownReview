<script lang="ts">
  /** 通知（Fluent 2 の Toast）。右下に出し、しばらくすると消える。マウスを載せている間は消えない */
  import { app, type Toast } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { raised = false }: { raised?: boolean } = $props();

  /** 出ている時間を数える。マウスを載せたら止め、離したら数え直す */
  function life(el: HTMLElement, t: Toast) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => (clearTimeout(timer), (timer = setTimeout(() => app.dismissToast(t.id), t.ms)));
    const stop = () => clearTimeout(timer);
    go();
    el.addEventListener('mouseenter', stop);
    el.addEventListener('mouseleave', go);
    el.addEventListener('focusin', stop);
    el.addEventListener('focusout', go);
    return { destroy: stop };
  }

  /** Fluent 2 の Toast のように、見出し（太字）と本文に分ける。改行か「：」（英語は「: 」）の前を見出しにする。
   *  区切りの無い長い文は、太字にせず本文として出す（読みやすさのため） */
  function parts(text: string): { title: string; body: string } {
    const at = [text.indexOf('\n'), text.indexOf('：'), text.indexOf(': ')].filter((i) => i > 0).sort((a, b) => a - b)[0] ?? -1;
    const sep = at >= 0 && text.startsWith(': ', at) ? 2 : 1;
    if (at <= 0 || at > 40 || at + sep >= text.length) return text.length > 24 ? { title: '', body: text } : { title: text, body: '' };
    return { title: text.slice(0, at), body: text.slice(at + sep).trim() };
  }
</script>

<div class="toasts" class:raised role="region" aria-label={tl('通知')}>
  {#each app.toasts as t (t.id)}
    {@const p = parts(t.text)}
    <div class="toast {t.kind}" role={t.kind === 'error' || t.kind === 'warning' ? 'alert' : 'status'} use:life={t}>
      <svg class="mark" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        {#if t.kind === 'warning'}
          <path d="M8.7 3.1a1.5 1.5 0 0 1 2.6 0l6.3 11.4a1.5 1.5 0 0 1-1.3 2.2H3.7a1.5 1.5 0 0 1-1.3-2.2z" fill="currentColor" /><path class="in" d="M10 7.2v4.2M10 13.9v.1" />
        {:else}
          <circle cx="10" cy="10" r="8" fill="currentColor" />
          <path class="in" d={t.kind === 'success' ? 'M6.6 10.3l2.3 2.3 4.6-4.8' : t.kind === 'error' ? 'M7.3 7.3l5.4 5.4M12.7 7.3l-5.4 5.4' : 'M10 9.3v4.2M10 6.5v.1'} />
        {/if}
      </svg>
      <div class="text">
        {#if p.title}<div class="title">{p.title}</div>{/if}
        {#if p.body}<div class="body" class:only={!p.title}>{p.body}</div>{/if}
      </div>
      <button class="x" title={tl('閉じる')} aria-label={tl('通知を閉じる')} onclick={() => app.dismissToast(t.id)}><Icon name="close" size={14} /></button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 16px;
    bottom: 40px;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 340px;
    max-width: calc(100vw - 32px);
    pointer-events: none;
  }
  /* 右下の案内（はじめての方へ）と重ならないように上へ */
  .toasts.raised {
    bottom: 190px;
  }
  .toast {
    display: grid;
    grid-template-columns: 16px 1fr auto;
    gap: 8px;
    align-items: start;
    padding: 12px;
    border-radius: var(--radius-m);
    background: var(--bg1);
    color: var(--fg1);
    font-size: 14px;
    line-height: 20px;
    box-shadow: var(--shadow8);
    border: 1px solid var(--stroke3);
    pointer-events: auto;
    animation: toast-in 0.2s var(--ease);
  }
  .mark {
    margin-top: 2px;
    color: var(--fg2);
  }
  .in {
    fill: none;
    stroke: var(--bg1);
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .success .mark {
    color: var(--success);
  }
  .warning .mark {
    color: var(--warning);
  }
  .error .mark {
    color: var(--danger);
  }
  .text {
    min-width: 0;
    overflow-wrap: anywhere;
    white-space: pre-line;
  }
  .title {
    font-weight: 600;
  }
  /* Fluent 2 の ToastBody（本文 14px・前景色 1） */
  .body {
    margin-top: 4px;
    color: var(--fg1);
  }
  .body.only {
    margin-top: 0;
  }
  .x {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg2);
  }
  .x:hover {
    background: var(--bg-hover);
  }
  @keyframes toast-in {
    from {
      opacity: 0;
      transform: translateX(16px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .toast {
      animation: none;
    }
  }
</style>
