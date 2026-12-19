<script lang="ts">
  /**
   * 読み込み中のウィンドウ：時間のかかる読み込み（ファイルを開く・GitLab の取得・フォルダの比べ直し）を、
   * 画面の中央に小さなウィンドウで知らせる。ステータスバーの小さな表示だけだと、固まったように見えるため。
   * すぐ終わる読み込みでちらつかないよう、少し待ってから出す。操作は止めない（後ろの画面もそのまま使える）。
   * ［裏で続ける］で隠すと、その読み込みが終わるまではステータスバーだけに出す。
   */
  import { app } from '../lib/state/app.svelte';
  import { tl } from '../lib/i18n.svelte';
  import LoadProgress from './LoadProgress.svelte';
  import type { LoadProgress as Progress } from '../lib/progress';

  /** これより早く終わる読み込みには出さない（ミリ秒） */
  const DELAY = 400;

  type Busy = { key: string; label: string; detail: string; p: Progress | null; cancel?: () => void };

  const busy = $derived.by((): Busy | null => {
    const o = app.openings.at(-1);
    if (o) return { key: `open:${o.id}`, label: tl('ファイルを開いています'), detail: o.names, p: null, cancel: () => app.cancelOpenings() };
    const t = app.active;
    // 比較の前のフォルダ比較は、画面の中に大きな進み具合が出ている
    if (t?.kind === 'folder' && !t.result) return null;
    const l = app.activeLoad();
    return l && t ? { key: `load:${t.id}`, label: l.label, detail: '', p: l.p, cancel: l.cancel } : null;
  });

  /** 取得と取得の切れ目がこれより短ければ、同じ読み込みが続いているとみなす（ミリ秒） */
  const GAP = 300;

  // GitLab は短い取得を次々に続けるので、取得の間に一瞬だけ busy が無くなる。
  // そのたびに数え直すと出ないままになるため、追っている読み込み（current）は切れ目を越えて持ち続ける
  const busyKey = $derived(busy?.key ?? '');
  let current = '';
  let last = $state<Busy | null>(null);
  let shownKey = $state('');
  let hidden = $state('');
  let since = 0;
  let elapsed = $state(0);
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  let tick: ReturnType<typeof setInterval> | undefined;

  function finish() {
    clearTimeout(showTimer);
    clearInterval(tick);
    current = '';
    last = null;
    shownKey = '';
    hidden = '';
  }

  $effect(() => {
    const key = busyKey;
    if (busy) last = busy;
    if (key) {
      clearTimeout(endTimer);
      if (key === current) return;
      finish();
      current = key;
      last = busy;
      since = Date.now();
      elapsed = 0;
      showTimer = setTimeout(() => (shownKey = key), DELAY);
      tick = setInterval(() => (elapsed = Math.floor((Date.now() - since) / 1000)), 500);
    } else if (current) {
      clearTimeout(endTimer);
      endTimer = setTimeout(finish, GAP);
    }
  });
  $effect(() => () => {
    clearTimeout(endTimer);
    finish();
  });

  /** ［中止］：切れ目を待たずに、すぐ閉じる */
  function stop(v: Busy) {
    v.cancel?.();
    clearTimeout(endTimer);
    finish();
  }

  /** 出す内容：切れ目の間は、直前の内容のまま */
  const view = $derived(busy ?? last);
  // 確認ダイアログ・設定・ヘルプ・ツアーの上には重ねない（ステータスバーには出たまま）
  const covered = $derived(!!app.ask || app.overlay !== 'none' || app.tourStep >= 0);
  const visible = $derived(!!view && !covered && shownKey === view.key && hidden !== view.key);
</script>

{#if visible && view}
  <div class="busy" role="status" aria-live="polite" data-testid="busy-window">
    <div class="head">
      <span class="spin" aria-hidden="true"></span>
      <strong>{tl('読み込み中')}</strong>
      <span class="sp"></span>
      <span class="el">{tl('{n} 秒', { n: elapsed })}</span>
    </div>
    {#if view.detail}<div class="detail" title={view.detail}>{view.detail}</div>{/if}
    <LoadProgress progress={view.p} label={view.label} />
    <div class="btns">
      <button class="btn small" title={tl('このウィンドウを閉じ、ステータスバーだけに出す')} onclick={() => (hidden = view.key)}>{tl('裏で続ける')}</button>
      {#if view.cancel}<button class="btn small" onclick={() => stop(view)}>{tl('中止')}</button>{/if}
    </div>
  </div>
{/if}

<style>
  .busy {
    position: fixed;
    top: 30%;
    left: 50%;
    transform: translateX(-50%);
    z-index: 800;
    width: min(440px, calc(100vw - 32px));
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px 12px;
    border-radius: var(--radius-l);
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    box-shadow: var(--shadow28);
    animation: pop 0.15s ease-out;
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(6px);
    }
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
  }
  .sp {
    flex: 1;
  }
  .el {
    font-size: 12px;
    color: var(--fg3);
    font-variant-numeric: tabular-nums;
  }
  .detail {
    font-size: 12px;
    color: var(--fg2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .busy :global(.lp) {
    padding: 0;
    border: none;
    background: none;
  }
  .btns {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .spin {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 2px solid var(--stroke2);
    border-top-color: var(--brand-fg);
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
