<script lang="ts">
  /** 右列：コメント一覧（分類フィルター・対応状況・Markdown 書き出し） */
  import { app, isDocTab, type DocTab } from '../lib/state/app.svelte';
  import { lineLabel, sortComments } from '../lib/exportMd';
  import type { ReviewComment } from '../lib/types';
  import { api } from '../lib/api';
  import { isGitLabSource } from '../lib/mrComments';
  import Icon from './Icon.svelte';
  import NotationPanel from './NotationPanel.svelte';
  import { tl } from '../lib/i18n.svelte';
  import { pickComments, shownPicked } from '../lib/commentPick';
  import { untrack } from 'svelte';

  let filterCat = $state<string>('all');
  let filterStatus = $state<'all' | 'open' | 'done'>('all');

  const tab = $derived(isDocTab(app.active) ? (app.active as DocTab) : null);
  const list = $derived(
    tab
      ? sortComments(tab.comments).filter(
          (c) => (filterCat === 'all' || c.categoryId === filterCat) && (filterStatus === 'all' || c.status === filterStatus),
        )
      : [],
  );
  const openCount = $derived(tab ? tab.comments.filter((c) => c.status !== 'done').length : 0);

  function catColor(c: ReviewComment) {
    return app.settings.categories.find((x) => x.id === c.categoryId)?.color ?? '#707070';
  }
  /** 設定にない（直接入力された）分類 */
  const extraCats = $derived(tab ? [...new Map(tab.comments.filter((c) => !app.settings.categories.some((x) => x.id === c.categoryId)).map((c) => [c.categoryId, c.categoryName])).entries()] : []);

  function select(c: ReviewComment) {
    app.selectedCommentId = c.id;
    app.controller()?.revealComment?.(c);
  }

  // ---- 複数選択（クリック・Ctrl+クリック・Shift+クリック・Ctrl+A）
  let picked = $state<string[]>([]);
  let anchor: string | null = null;
  let listEl = $state<HTMLDivElement>();
  const ids = $derived(list.map((c) => c.id));
  /** 選んだもののうち、いま一覧に出ているもの */
  const sel = $derived(shownPicked(ids, picked));
  const allPicked = $derived(ids.length > 0 && sel.length === ids.length);

  // 本文側でコメントを選んだら、一覧の選択もそれ 1 件にする
  $effect(() => {
    const id = app.selectedCommentId;
    untrack(() => {
      if (id && !picked.includes(id)) {
        picked = [id];
        anchor = id;
      }
    });
  });
  // タブを切り替えたら選び直し
  $effect(() => {
    void tab?.id;
    untrack(() => {
      picked = app.selectedCommentId ? [app.selectedCommentId] : [];
      anchor = app.selectedCommentId;
    });
  });

  function clickCard(e: MouseEvent, c: ReviewComment) {
    listEl?.focus({ preventScroll: true });
    if (e.ctrlKey || e.metaKey) {
      picked = pickComments(picked, ids, c.id, 'toggle', anchor);
      anchor = c.id;
      if (picked.includes(c.id)) app.selectedCommentId = c.id;
      return;
    }
    if (e.shiftKey) {
      picked = pickComments(picked, ids, c.id, 'range', anchor);
      app.selectedCommentId = c.id;
      return;
    }
    picked = [c.id];
    anchor = c.id;
    select(c);
  }
  /** Shift・Ctrl を押したままのクリックで、本文の文字が選ばれないように */
  function downCard(e: MouseEvent) {
    if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
  }
  function pickAll() {
    picked = allPicked ? [] : [...ids];
    anchor = ids[0] ?? null;
  }
  const pickedComments = () => (tab ? tab.comments.filter((c) => sel.includes(c.id)) : []);

  async function removePicked() {
    const t = tab;
    const target = [...sel];
    if (!t || !target.length) return;
    if (target.length === 1) return remove(t.comments.find((c) => c.id === target[0])!);
    if (await app.confirm(tl('{n} 件のコメントを削除しますか？', { n: target.length }), tl('元に戻せません'), tl('削除'))) {
      app.deleteComments(t, target);
      picked = [];
    }
  }
  function statusPicked(status: 'open' | 'done') {
    if (tab && sel.length) app.setCommentsStatus(tab, sel, status);
  }
  function copyPicked() {
    const text = pickedComments()
      .map((c) => `[${c.categoryName}] ${c.fileName} ${lineLabel(c)}\n> ${c.quote}\n${c.body}`)
      .join('\n\n');
    void navigator.clipboard.writeText(text);
    app.toast(tl('{n} 件のコメントをコピーしました', { n: sel.length }), 'success');
  }

  function onListKey(e: KeyboardEvent) {
    if (!tab || e.altKey) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key;
    const stop = () => (e.preventDefault(), e.stopPropagation());
    if (ctrl && k.toLowerCase() === 'a') {
      stop();
      picked = [...ids];
      anchor = ids[0] ?? null;
    } else if (k === 'Delete') {
      stop();
      void removePicked();
    } else if (k === 'Escape' && picked.length) {
      stop();
      picked = [];
    } else if (k === 'Enter' && sel.length === 1) {
      stop();
      edit(tab.comments.find((c) => c.id === sel[0])!);
    } else if ((k === 'ArrowDown' || k === 'ArrowUp') && ids.length) {
      stop();
      const cur = ids.indexOf(app.selectedCommentId ?? '');
      const next = cur < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, cur + (k === 'ArrowDown' ? 1 : -1)));
      const c = list[next];
      if (e.shiftKey) {
        picked = pickComments(picked, ids, c.id, 'range', anchor);
        app.selectedCommentId = c.id;
      } else {
        picked = [c.id];
        anchor = c.id;
        select(c);
      }
    }
  }

  function edit(c: ReviewComment) {
    if (!tab) return;
    app.openCommentDialog(tab.id, { side: c.side, lineStart: c.lineStart, lineEnd: c.lineEnd, quote: c.quote, origin: c.origin }, c);
  }

  async function remove(c: ReviewComment) {
    const t = tab;
    if (t && (await app.confirm(tl('コメントを削除しますか？'), tl('元に戻せません'), tl('削除')))) app.deleteComment(t, c.id);
  }

  function menu(e: MouseEvent, c: ReviewComment) {
    e.preventDefault();
    if (!tab) return;
    if (sel.length > 1 && sel.includes(c.id)) return bulkMenu(e);
    if (!picked.includes(c.id)) {
      picked = [c.id];
      anchor = c.id;
      app.selectedCommentId = c.id;
    }
    app.openMenu(e.clientX, e.clientY, [
      { label: tl('該当箇所へ移動'), icon: 'goTo', action: () => select(c) },
      { label: tl('編集・対応を記入'), icon: 'edit', action: () => edit(c) },
      { label: c.status === 'done' ? tl('未対応に戻す') : tl('対応済みにする'), icon: 'check', action: () => app.toggleDone(tab!, c.id) },
      { separator: true },
      { label: tl('コメントをコピー'), icon: 'copy', action: () => navigator.clipboard.writeText(`[${c.categoryName}] ${c.fileName} ${lineLabel(c)}\n> ${c.quote}\n${c.body}`) },
      { separator: true },
      { label: tl('削除'), icon: 'trash', danger: true, shortcut: 'Delete', action: () => remove(c) },
    ]);
  }

  /** 複数選んでいるときの右クリック */
  function bulkMenu(e: MouseEvent) {
    const n = sel.length;
    app.openMenu(e.clientX, e.clientY, [
      { label: tl('{n} 件を対応済みにする', { n }), icon: 'check', action: () => statusPicked('done') },
      { label: tl('{n} 件を未対応に戻す', { n }), icon: 'history', action: () => statusPicked('open') },
      { separator: true },
      { label: tl('選んだコメントを Markdown で書き出し…'), icon: 'export', action: () => app.exportComments(tab!, false, sel) },
      { label: tl('選んだコメントをコピー'), icon: 'copy', action: copyPicked },
      { separator: true },
      { label: tl('{n} 件を削除', { n }), icon: 'trash', danger: true, shortcut: 'Delete', action: () => removePicked() },
    ]);
  }

  // ---- 過去の指摘（書き出したレビュー md）の取り込み
  const offer = $derived(tab ? app.reviewOffers[tab.id] : undefined);
  const importSide = $derived(app.settings.reviewImportSide);

  async function importMenu(e: MouseEvent) {
    if (!tab) return;
    const t = tab;
    const btn = e.currentTarget as HTMLElement;
    const r = btn.getBoundingClientRect();
    const files = await app.findReviewFiles(t, importSide);
    const sideItems =
      t.kind === 'compare'
        ? [
            { label: tl('取り込み先：左（旧）'), icon: importSide === 'left' ? ('check' as const) : undefined, action: () => app.update('reviewImportSide', 'left') },
            { label: tl('取り込み先：右（新）'), icon: importSide === 'right' ? ('check' as const) : undefined, action: () => app.update('reviewImportSide', 'right') },
            { separator: true },
          ]
        : [];
    app.openMenu(r.left, r.top, [
      ...sideItems,
      ...(files.length
        ? files.slice(0, 8).map((f) => ({ label: f.name, icon: 'fileMd' as const, action: () => app.importReviewFile(t, f.path) }))
        : [{ label: tl('保存先フォルダに過去の指摘はありません'), disabled: true }]),
      { separator: true },
      { label: tl('ファイルを選んで取り込む…'), icon: 'file', action: () => app.pickAndImportReview(t) },
      { label: tl('フォルダを選んで探す…'), icon: 'folderOpen', action: () => pickFolder(t, r) },
    ], btn);
  }

  async function pickFolder(t: DocTab, r: DOMRect) {
    const [dir] = await api.pickPaths(true, false, tl('過去の指摘（レビュー md）を探すフォルダを選択'));
    if (!dir) return;
    const files = await app.findReviewFiles(t, importSide, dir);
    if (files.length === 0) return app.toast(tl('このフォルダにレビュー md（名前_レビュー_日付.md）はありません'), 'info', 5000);
    if (files.length === 1) return app.importReviewFile(t, files[0].path);
    app.openMenu(r.left, r.top, files.slice(0, 12).map((f) => ({ label: f.name, icon: 'fileMd' as const, action: () => app.importReviewFile(t, f.path) })));
  }

  const sideShort = (s: string) => (s === 'left' ? tl('左') : s === 'right' ? tl('右') : '');
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  $effect(() => {
    const id = app.selectedCommentId;
    if (id) document.getElementById(`cm-${id}`)?.scrollIntoView({ block: 'nearest' });
  });
</script>

<aside class="panel" data-tour="comments">
  <header>
    <div class="views" role="tablist" aria-label={tl('右の欄の表示')}>
      <button class="vt" class:on={app.rightView === 'comments'} role="tab" aria-selected={app.rightView === 'comments'} onclick={() => (app.rightView = 'comments')}>
        <Icon name="comment" size={16} /><span class="lbl">{tl('コメント')}</span>{#if tab}<span class="badge">{tab.comments.length}</span>{/if}
      </button>
      <button class="vt" class:on={app.rightView === 'notation'} role="tab" aria-selected={app.rightView === 'notation'} title={tl('表記ゆれ・文体・読みにくい文・用語集・リンク切れなどを調べる')} data-tour="notation-tab" onclick={() => (app.rightView = 'notation')}>
        <Icon name="notation" size={16} /><span class="lbl">{tl('表記チェック')}</span>
      </button>
    </div>
    <span class="sp"></span>
    <button class="btn subtle icon small" title={tl('閉じる (Ctrl+Shift+M)')} onclick={() => (tab ? app.setPane('right', false) : (app.notationDict = false))}><Icon name="close" size={16} /></button>
  </header>

  {#if app.rightView === 'notation'}
    <NotationPanel tab={tab ?? null} />
  {:else if !tab}
    <div class="empty muted">{tl('比較またはプレビューを開くと、ここにコメントが表示されます。')}</div>
  {:else}
    <div class="filters">
      <div class="chips">
        <button class="chip" class:on={filterCat === 'all'} onclick={() => (filterCat = 'all')}>{tl('すべて')}</button>
        {#each app.settings.categories as c}
          <button class="chip" class:on={filterCat === c.id} style="--c:{c.color}" onclick={() => (filterCat = c.id)}><span class="dot"></span>{c.name}</button>
        {/each}
        {#each extraCats as [id, name]}
          <button class="chip" class:on={filterCat === id} style="--c:#707070" onclick={() => (filterCat = id)}><span class="dot"></span>{name}</button>
        {/each}
      </div>
      <!-- 未対応の数は見出しではなくここに出す（見出しのタブの名前を縮めないため） -->
      <div class="strow">
        <label class="all" title={tl('表示中のコメントをすべて選択 (Ctrl+A)')}>
          <input type="checkbox" checked={allPicked} indeterminate={sel.length > 0 && !allPicked} disabled={!ids.length} onchange={pickAll} />{tl('全選択')}
        </label>
        <select class="select small" bind:value={filterStatus} aria-label={tl('状態で絞り込み')}>
          <option value="all">{tl('すべての状態')}</option>
          <option value="open">{tl('未対応のみ')}</option>
          <option value="done">{tl('対応済みのみ')}</option>
        </select>
        {#if openCount}<span class="badge open" title={tl('未対応')}>{tl('未対応 {openCount}', { openCount })}</span>{/if}
      </div>
    </div>

    {#if offer?.length}
      <div class="offer" role="status">
        <Icon name="import" size={16} />
        <div class="otext">
          <b>{tl('過去の指摘があります')}</b>
          <span title={offer[0].path}>{offer[0].name}{offer.length > 1 ? tl(' ほか {p} 件', { p: offer.length - 1 }) : ''}</span>
        </div>
        <button class="btn small primary" onclick={() => app.importReviewFile(tab!, offer[0].path)}>{tl('取り込む')}</button>
        <button class="btn subtle icon small" title={tl('閉じる')} onclick={() => app.dismissReviewOffer(tab!.id)}><Icon name="close" size={14} /></button>
      </div>
    {/if}

    {#if sel.length > 1}
      <div class="bulk" role="toolbar" aria-label={tl('選んだコメントの操作')}>
        <span class="n">{tl('{n} 件を選択', { n: sel.length })}</span>
        <span class="sp"></span>
        <button class="btn subtle icon small" title={tl('対応済みにする')} onclick={() => statusPicked('done')}><Icon name="check" size={14} /></button>
        <button class="btn subtle icon small" title={tl('未対応に戻す')} onclick={() => statusPicked('open')}><Icon name="history" size={14} /></button>
        <button class="btn subtle icon small" title={tl('選んだコメントを Markdown で書き出し…')} onclick={() => app.exportComments(tab!, false, sel)}><Icon name="export" size={14} /></button>
        <button class="btn subtle icon small" title={tl('選んだコメントをコピー')} onclick={copyPicked}><Icon name="copy" size={14} /></button>
        <button class="btn subtle icon small danger" title={tl('削除 (Delete)')} onclick={removePicked}><Icon name="trash" size={14} /></button>
        <button class="btn subtle icon small" title={tl('選択を解除 (Esc)')} onclick={() => (picked = [])}><Icon name="close" size={14} /></button>
      </div>
    {/if}

    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="list" bind:this={listEl} tabindex="0" role="listbox" aria-multiselectable="true" aria-label={tl('コメント一覧')} onkeydown={onListKey}>
      {#if list.length === 0}
        <div class="empty muted">
          {#if tab.comments.length === 0}
            <Icon name="commentAdd" size={28} />
            <p>{tl('本文を')}<strong>{tl('右クリック →「コメントを追加」')}</strong><br />{tl('（または')} <kbd>Ctrl</kbd>+<kbd>M</kbd>{tl('）で指摘を書き込めます。')}</p>
          {:else}
            {tl('条件に一致するコメントはありません。')}
          {/if}
        </div>
      {/if}
      {#each list as c (c.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div id="cm-{c.id}" class="cm" class:sel={app.selectedCommentId === c.id} class:pk={sel.length > 1 && sel.includes(c.id)} class:done={c.status === 'done'} style="--c:{catColor(c)}" onmousedown={downCard} onclick={(e) => clickCard(e, c)} oncontextmenu={(e) => menu(e, c)} ondblclick={() => edit(c)}>
          <div class="top">
            <span class="cat"><span class="dot"></span>{c.categoryName}</span>
            <span class="loc">{sideShort(c.side)} {lineLabel(c)}</span>
            {#if c.origin === 'preview'}<span class="from ic" title={tl('プレビューから指摘')} aria-label={tl('プレビューから指摘')}><Icon name="book" size={12} /></span>{/if}
            {#if isGitLabSource(c.importedFrom)}<span class="from gl" title={tl('{importedFrom} のコメントから取り込み（GitLab へは送りません）', { importedFrom: c.importedFrom })}>GitLab</span>
            {:else if c.importedFrom}<span class="from" title={tl('過去の指摘（{importedFrom}）から取り込み', { importedFrom: c.importedFrom })}>{tl('取込')}</span>{/if}
            <span class="sp"></span>
            <button class="btn subtle icon small" title={c.status === 'done' ? tl('未対応に戻す') : tl('対応済みにする')} onclick={(e) => (e.stopPropagation(), app.toggleDone(tab!, c.id))}>
              <Icon name="check" size={14} />
            </button>
            <button class="btn subtle icon small" title={tl('その他')} onclick={(e) => (e.stopPropagation(), menu(e, c))}><Icon name="more" size={14} /></button>
          </div>
          {#if c.quote}<div class="quote">{c.quote}</div>{/if}
          <div class="body">{c.body}</div>
          {#if c.response}<div class="resp"><b>{tl('対応')}</b>{c.response}</div>{/if}
          <div class="meta">{tl('{author}・{fmt}{p}{p2}', { author: c.author, fmt: fmt(c.createdAt), p: c.updatedAt ? tl('（編集済）') : '', p2: c.status === 'done' ? tl('・対応済み') : '' })}</div>
        </div>
      {/each}
    </div>

    <footer>
      <button class="btn primary" onclick={() => app.exportComments(tab!)} disabled={tab.comments.length === 0} title="Ctrl+Shift+E">
        <Icon name="export" size={16} />{tl('Markdown で書き出し')}
      </button>
      <button class="btn icon" title={tl('過去の指摘（書き出した md）を取り込む')} aria-label={tl('過去の指摘を取り込む')} onclick={importMenu} data-tour="comment-import"><Icon name="import" size={16} /></button>
      <button class="btn icon" title={tl('レビュー結果の一覧表（すべての文書のコメント）')} aria-label={tl('レビュー結果の一覧表')} onclick={() => app.openReviewTable()} data-tour="comment-table"><Icon name="table" size={16} /></button>
      <button class="btn icon" title={tl('Markdown をクリップボードへコピー')} onclick={() => app.exportComments(tab!, true)} disabled={tab.comments.length === 0}><Icon name="copy" size={16} /></button>
    </footer>
  {/if}
</aside>

<style>
  .panel {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg2);
    min-width: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 8px 8px 8px;
    border-bottom: 1px solid var(--stroke2);
  }
  .views {
    display: flex;
    gap: 2px;
    min-width: 0;
  }
  .vt {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font: inherit;
    font-size: 13px;
    color: var(--fg2);
    white-space: nowrap;
    cursor: pointer;
    position: relative;
    /* 英語などで欄が狭いときは、名前を「…」で縮める（全体は title で見られる） */
    flex: 0 1 auto;
    min-width: 0;
  }
  .vt > :global(svg),
  .vt .badge {
    flex: none;
  }
  .lbl {
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .vt:hover {
    background: var(--bg-hover, var(--bg1));
  }
  .vt.on {
    color: var(--fg1);
    font-weight: 600;
  }
  .vt.on::after {
    content: '';
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: -9px;
    height: 2px;
    border-radius: 1px;
    background: var(--brand);
  }
  .badge.open {
    flex: none;
    background: color-mix(in srgb, #f2610c 18%, transparent);
    color: #c2410c;
  }
  .sp {
    flex: 1;
  }
  .filters {
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    border-bottom: 1px solid var(--stroke2);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 9px;
    border-radius: 12px;
    border: 1px solid var(--stroke1);
    background: var(--bg1);
    font-size: 12px;
  }
  .chip.on {
    background: var(--bg-selected);
    border-color: var(--brand-stroke);
    color: var(--brand-fg);
    font-weight: 600;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--c, var(--fg3));
  }
  .strow {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .strow .select {
    flex: 1;
    min-width: 0;
  }
  .select.small {
    min-height: 26px;
    /* 右端の山形と文字が重ならないよう、右だけ広く空ける */
    padding: 2px 24px 2px 8px;
    background-position: right 6px center;
    font-size: 12px;
  }
  .list {
    flex: 1;
    overflow: auto;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
    padding: 28px 16px;
    line-height: 1.7;
  }
  .cm {
    padding: 8px 10px 8px 12px;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-left: 4px solid var(--c);
    border-radius: var(--radius-l);
    box-shadow: var(--shadow2);
    cursor: default;
  }
  .cm:hover {
    border-color: var(--stroke1);
    border-left-color: var(--c);
  }
  .cm.sel {
    box-shadow: 0 0 0 2px var(--brand-stroke);
  }
  .cm.pk {
    background: var(--bg-selected);
    border-color: var(--brand-stroke);
    border-left-color: var(--c);
  }
  .list:focus {
    outline: none;
  }
  .all {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    white-space: nowrap;
    cursor: pointer;
  }
  .bulk {
    display: flex;
    align-items: center;
    gap: 2px;
    margin: 8px 8px 0;
    padding: 2px 4px 2px 10px;
    border-radius: var(--radius-l);
    border: 1px solid var(--brand-stroke);
    background: var(--bg-selected);
  }
  .bulk .n {
    font-size: 12px;
    font-weight: 600;
    color: var(--brand-fg);
    white-space: nowrap;
  }
  .bulk .danger {
    color: var(--danger);
  }
  .cm.done {
    opacity: 0.6;
  }
  .cm.done .body {
    text-decoration: line-through;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .cat {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 700;
    color: var(--c);
  }
  .loc {
    font-size: 12px;
    color: var(--fg3);
  }
  .from {
    font-size: 11px;
    font-weight: 700;
    padding: 0 4px;
    border-radius: var(--radius-m);
    background: var(--bg5);
    color: var(--fg3);
  }
  .from.ic {
    display: inline-flex;
    align-items: center;
    padding: 1px 3px;
  }
  .from.gl {
    background: var(--brand-bg2);
    color: var(--brand-fg);
  }
  .quote {
    margin-top: 4px;
    padding-left: 8px;
    border-left: 2px solid var(--stroke1);
    font-size: 12px;
    color: var(--fg3);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .body {
    margin-top: 4px;
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
  }
  .resp {
    margin-top: 6px;
    padding: 4px 8px;
    border-radius: var(--radius-m, 4px);
    background: color-mix(in srgb, #107c10 10%, transparent);
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
  }
  .resp b {
    margin-right: 6px;
    color: #107c10;
  }
  .meta {
    margin-top: 4px;
    font-size: 11px;
    color: var(--fg4);
  }
  .offer {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 8px 0;
    padding: 8px 10px;
    border-radius: var(--radius-l);
    border: 1px solid var(--brand-stroke);
    background: var(--bg-selected);
    font-size: 12px;
  }
  .otext {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .otext span {
    color: var(--fg3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  footer {
    display: flex;
    gap: 6px;
    padding: 10px;
    border-top: 1px solid var(--stroke2);
  }
  footer .primary {
    flex: 1;
  }
</style>
