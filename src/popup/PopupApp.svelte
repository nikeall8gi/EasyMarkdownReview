<script lang="ts">
  /**
   * ポップアップ（別ウィンドウ）のプレビュー。
   * アプリ本体のウィンドウで表示中のタブを BroadcastChannel（ウィンドウ間のローカル通信）で受け取り表示する。
   * コメントはアプリ本体のウィンドウへ送り、本体側で保存する。
   */
  import { onMount } from 'svelte';
  import PreviewPane, { type FollowLines } from '../components/PreviewPane.svelte';
  import CommentDialog from '../components/CommentDialog.svelte';
  import ContextMenu from '../components/ContextMenu.svelte';
  import FindDialog from '../components/FindDialog.svelte';
  import Icon from '../components/Icon.svelte';
  import { app, type MenuItem } from '../lib/state/app.svelte';
  import { api, basename } from '../lib/api';
  import { POPUP_CHANNEL, type FromPopup, type PopupState, type ToPopup } from '../lib/popupSync';
  import { applyLook, isTextInput, zoomDelta } from '../lib/ui';
  import type { CommentAnchor } from '../lib/types';
  import { clampRatio } from '../lib/settings';
  import { tl } from '../lib/i18n.svelte';

  let st = $state<PopupState | null>(null);
  /** メインのウィンドウで画面中央に表示している行（スクロール連動がオンのとき追従する） */
  let follow = $state<FollowLines | null>(null);
  let localMode = $state<'side' | 'inline' | 'new' | null>(null);
  let zoom = $state(100);
  let selected = $state<string | null>(null);
  /**
   * 入力中のコメント。開いたときの文書（タブ）と選択肢を覚えておき、
   * 入力中に本体で別のタブへ切り替えても、入力を消さず・別の文書に付けない
   */
  let dialog = $state<{
    anchor: CommentAnchor;
    tabId: string;
    file: string;
    categories: PopupState['categories'];
    userName: string;
    authors: string[];
    extraCategories: string[];
  } | null>(null);
  function openDialog(a: CommentAnchor) {
    if (!st?.tabId) return;
    dialog = { anchor: a, tabId: st.tabId, file: basename(fileOf(a)), categories: $state.snapshot(st.categories), userName: st.userName, authors: [...st.authors], extraCategories: [...st.extraCategories] };
  }
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  let findOpen = $state(false);
  let findbar = $state<FindDialog | null>(null);
  let counts = $state({ total: 0, index: -1 });
  /** 差分箇所のみ表示するか（このウィンドウの設定。ローカルストレージに保存） */
  let diffOnly = $state(localStorage.getItem('emr-popup-diff-only') === '1');
  /** 並列表示の左右の幅（ポップアップ専用。本体とは独立） */
  let split = $state(clampRatio(Number(localStorage.getItem('emr-popup-split') ?? '0.5'), 0.5));
  function saveSplit(r: number) {
    split = r;
    localStorage.setItem('emr-popup-split', String(r));
  }
  /** スクロールをアプリ本体のテキスト比較に連動させるか */
  let syncScroll = $state(localStorage.getItem('emr-popup-sync') !== '0');
  $effect(() => {
    localStorage.setItem('emr-popup-diff-only', diffOnly ? '1' : '0');
    localStorage.setItem('emr-popup-sync', syncScroll ? '1' : '0');
  });
  let bc: BroadcastChannel;

  const mode = $derived(st ? (st.compare ? (localMode ?? (st.mode === 'single' ? 'side' : st.mode)) : 'single') : 'single');
  // 倍率は本体と別（本体の倍率と掛け合わせると、右上の % と実際の大きさが合わなくなる）
  const opts = $derived(st ? { ...st.opts, fontSize: Math.round((st.opts.fontSize * zoom) / st.opts.zoom), zoom } : null);

  // FindDialog などはアクティブタブのコントローラーを使うので、ポップアップ用の ID を割り当てる
  app.activeId = 'popup';

  function send(m: FromPopup) {
    bc?.postMessage(m);
  }

  $effect(() => {
    if (!st) return;
    applyLook({ ...st.look, uiFont: st.look.uiFont, uiSize: st.look.uiSize });
    document.title = st.title ? tl('{title} - プレビュー', { title: st.title }) : tl('プレビュー - EasyMarkdownReview');
  });

  function onKey(e: KeyboardEvent) {
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (k === 'F5' || (ctrl && /^[rRpPuUjJ]$/.test(k)) || k === 'F7') e.preventDefault();
    if (e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) e.preventDefault();
    if (dialog || menu || document.querySelector('.mm-viewer')) return;
    const c = app.controller();
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.altKey && !ctrl) {
      if (k === 'ArrowDown') return (done(), c?.next());
      if (k === 'ArrowUp') return (done(), c?.prev());
      if (k === 'Home') return (done(), c?.first());
      if (k === 'End') return (done(), c?.last());
    }
    // 見え消しの図を変更前／変更後に切り替える（プレビューが受け取る）
    if (e.altKey && !ctrl && !e.shiftKey && e.code === 'KeyB') return (done(), void window.dispatchEvent(new Event('emr-old-figure')));
    const z = zoomDelta(e);
    if (z !== null) return (done(), (zoom = z === 'reset' ? 100 : Math.min(300, Math.max(50, zoom + z))));
    if (k === 'F3') return (done(), findOpen ? findbar?.find(e.shiftKey ? -1 : 1) : openFind());
    if (k === 'Escape' && findOpen) return (done(), c?.clearFind?.(), (findOpen = false));
    if (!ctrl || isTextInput(e.target)) return;
    const l = k.toLowerCase();
    if (l === 'f') return (done(), openFind());
    if (l === 'm') return (done(), commentHere());
    if (st?.compare && (l === '2' || l === '3' || l === '4')) return (done(), (localMode = l === '2' ? 'side' : l === '3' ? 'inline' : 'new'));
  }

  function openFind() {
    findOpen = true;
    queueMicrotask(() => findbar?.focus());
  }

  function commentHere() {
    const a = app.controller()?.commentAtCursor?.();
    if (a) openDialog(a);
  }

  function onWheel(e: WheelEvent) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoom = Math.min(300, Math.max(50, zoom + (e.deltaY < 0 ? 10 : -10)));
  }

  onMount(() => {
    bc = new BroadcastChannel(POPUP_CHANNEL);
    bc.onmessage = (ev: MessageEvent<ToPopup>) => {
      const m = ev.data;
      if (m.type === 'state') {
        if (st?.tabId !== m.state.tabId) localMode = null;
        st = keepSame(st, m.state);
      } else if (m.type === 'select') selected = m.id;
      else if (m.type === 'follow' && m.tabId === st?.tabId) follow = { left: m.left, right: m.right };
    };
    send({ type: 'hello' });
    // ポップアップには辞書の欄が無いので、［辞書に追加…］は本体のウィンドウで開く
    app.openDictionary = (from?: string) => {
      send({ type: 'openDictionary', text: from ?? '' });
      app.toast(tl('本体のウィンドウで辞書を開きました'), 'info', 2500);
    };
    const bye = () => send({ type: 'bye' });
    window.addEventListener('beforeunload', bye);
    window.addEventListener('wheel', onWheel, { passive: false });
    const onOpenExternal = (e: Event) => api.openExternal((e as CustomEvent<{ url: string }>).detail.url).catch(() => {});
    window.addEventListener('emr-open-external', onOpenExternal);
    return () => {
      bye();
      window.removeEventListener('beforeunload', bye);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('emr-open-external', onOpenExternal);
      bc.close();
    };
  });

  /**
   * 本体の変更のたびに全体を描き直さないよう、中身の変わっていない部分は前のものを使い続ける
   * （プレビューは文書・コメント・表示の設定が変わったときだけ描き直す）
   */
  function keepSame(prev: PopupState | null, next: PopupState): PopupState {
    if (!prev || prev.tabId !== next.tabId) return next;
    const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
    for (const k of ['left', 'right', 'single', 'comments', 'opts'] as const) {
      if (same(prev[k], next[k])) (next as unknown as Record<string, unknown>)[k] = prev[k];
    }
    return next;
  }

  const fileOf = (a: CommentAnchor) => (a.side === 'left' ? st?.left?.path : a.side === 'right' ? st?.right?.path : st?.single?.path) ?? '';
</script>

<svelte:window onkeydowncapture={onKey} oncontextmenu={(e) => !e.defaultPrevented && !isTextInput(e.target) && e.preventDefault()} />

<div class="popup">
  <header>
    <Icon name="popup" size={18} />
    <span class="ttl" title={st?.title}>{st?.title || tl('プレビュー')}</span>
    {#if st?.compare}
      <div class="seg" role="radiogroup" aria-label={tl('表示切替')}>
        <button class:on={mode === 'side'} role="radio" aria-checked={mode === 'side'} onclick={() => (localMode = 'side')}><Icon name="columns" size={16} />{tl('並列')}</button>
        <button class:on={mode === 'inline'} role="radio" aria-checked={mode === 'inline'} onclick={() => (localMode = 'inline')}><Icon name="strike" size={16} />{tl('見え消し')}</button>
        <button class:on={mode === 'new'} role="radio" aria-checked={mode === 'new'} onclick={() => (localMode = 'new')}><Icon name="fileMd" size={16} />{tl('新のみ')}</button>
      </div>
      <label class="chk" title={tl('変更のないブロックを畳み、差分のある箇所だけを表示します')}>
        <input type="checkbox" bind:checked={diffOnly} />{tl('差分箇所のみ')}
      </label>
      <div class="nav">
        <button class="btn subtle icon small" title={tl('前の差分 (Alt+↑)')} onclick={() => app.controller()?.prev()}><Icon name="up" size={16} /></button>
        <span class="cnt">{counts.total ? `${counts.index >= 0 ? counts.index + 1 : '-'} / ${counts.total}` : tl('差分なし')}</span>
        <button class="btn subtle icon small" title={tl('次の差分 (Alt+↓)')} onclick={() => app.controller()?.next()}><Icon name="down" size={16} /></button>
      </div>
    {/if}
    <span class="sp"></span>
    <label class="chk" title={tl('このウィンドウとアプリ本体の{p}を、同じ箇所までスクロールします', { p: st?.compare === false ? tl('ソース表示') : tl('テキスト比較') })}>
      <input type="checkbox" bind:checked={syncScroll} />{st?.compare === false ? tl('ソースとスクロール連動') : tl('テキスト比較とスクロール連動')}
    </label>
    <button class="btn subtle icon small" title={tl('検索 (Ctrl+F)')} onclick={openFind}><Icon name="search" size={16} /></button>
    <button class="btn subtle small" title={tl('文字と図の大きさを元に戻す (Ctrl+0)')} onclick={() => (zoom = 100)}>{zoom}%</button>
  </header>
  <main>
    {#if st && opts && (st.single || (st.left && st.right))}
      {#key st.tabId}
        <PreviewPane
          diffOnly={!!st.compare && diffOnly}
          {split}
          onSplit={saveSplit}
          onWide={(wide) => send({ type: 'wide', wide })}
          onViewLine={(side, line) => syncScroll && st?.tabId && send({ type: 'scroll', tabId: st.tabId, side, line })}
          follow={syncScroll ? follow : null}
          {mode}
          left={st.left}
          right={st.right}
          single={st.single}
          comments={st.comments}
          selectedCommentId={selected}
          {opts}
          onAddComment={openDialog}
          onSelectComment={(id) => {
            selected = id;
            if (st?.tabId) send({ type: 'selectComment', tabId: st.tabId, id });
          }}
          onOpenLocal={(path) => send({ type: 'openLocal', path })}
          onCounts={(total, index) => (counts = { total, index })}
          onMenu={(x, y, items) => (menu = { x, y, items })}
          register={(c) => (c ? app.controllers.set('popup', c) : app.controllers.delete('popup'))}
        />
      {/key}
    {:else}
      <div class="empty">
        <Icon name="popup" size={36} />
        <p>{tl('アプリ本体のウィンドウで比較またはプレビューのタブを選ぶと、ここに表示されます。')}</p>
      </div>
    {/if}
    {#if findOpen}
      <FindDialog bind:this={findbar} replaceMode={false} canReplace={false} onClose={() => (findOpen = false)} />
    {/if}
  </main>
</div>

{#if dialog}
  {@const d = dialog}
  <CommentDialog
    anchor={d.anchor}
    editing={null}
    categories={d.categories}
    author={d.userName}
    authors={d.authors}
    extraCategories={d.extraCategories}
    fileLabel={d.file}
    onSave={(input) => send({ type: 'addComment', tabId: d.tabId, anchor: $state.snapshot(d.anchor), ...input })}
    onClose={() => (dialog = null)}
  />
{/if}

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => (menu = null)} />
{/if}

<div class="toasts">
  {#each app.toasts as t (t.id)}
    <div class="toast card">{t.text}</div>
  {/each}
</div>

<style>
  .popup {
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--bg1);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 42px;
    padding: 0 10px;
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
    color: var(--fg2);
  }
  .ttl {
    font-weight: 600;
    color: var(--fg1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .seg {
    display: flex;
    padding: 2px;
    border-radius: var(--radius-l);
    background: var(--bg4);
    flex: none;
  }
  .seg button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg2);
  }
  .seg button.on {
    background: var(--bg1);
    color: var(--brand-fg);
    font-weight: 600;
    box-shadow: var(--shadow2);
  }
  .nav {
    display: flex;
    align-items: center;
  }
  .cnt {
    min-width: 60px;
    text-align: center;
    font-size: 12px;
  }
  .chk {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    user-select: none;
    white-space: nowrap;
  }
  .sp {
    flex: 1;
  }
  main {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .empty {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: var(--fg3);
  }
  .toasts {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    z-index: 1000;
    display: flex;
    flex-direction: column;
    gap: 6px;
    pointer-events: none;
  }
  .toast {
    padding: 8px 14px;
    box-shadow: var(--shadow16);
  }
</style>
