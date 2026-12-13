<script lang="ts">
  /**
   * 表記チェックの結果（右の欄）。文書を開いたまま、表記ゆれ・全角英数字・半角カナ・句読点・辞書の当たりを並べる。
   * 押すとその文字を選んで行へ移り、［コメントにする］で「誤字脱字」のコメントを付ける。PC の中だけで動く。
   * リンクと画像の切れ（ファイル・見出しが見つからない）も同じ一覧に出す（PC の中のファイルがあるかを見るだけ）。
   * 文体の混在・読みにくい文（長い文・読点の多い文・二重否定）・用語集（CSV）の言い換えも出す。
   */
  import { api, dirname, isVirtualPath, resolvePath } from '../lib/api';
  import { app, type DocTab } from '../lib/state/app.svelte';
  import { checkLinks, LINK_NOTE } from '../lib/linkCheck';
  import { checkNotation, isSentenceKind, KIND_LABEL, notationCommentBody, snippet, type NotationHit, type NotationIssue, type NotationOptions } from '../lib/notation';
  import type { ReviewComment, Side } from '../lib/types';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  /** リンク切れの短い言い方（一覧の幅に収める） */
  const SHORT_NOTE: Record<string, string> = $derived({ [LINK_NOTE.file]: tl('ファイルなし'), [LINK_NOTE.anchor]: tl('見出しなし'), [LINK_NOTE.image]: tl('画像なし') });

  let { tab }: { tab: DocTab } = $props();

  let open = $state<Record<string, boolean>>({});

  const docSide = $derived<Side>(tab.kind === 'preview' ? 'single' : app.notationSide);
  const doc = $derived(tab.kind === 'preview' ? tab.doc : tab.kind === 'compare' ? tab[app.notationSide] : null);
  const text = $derived(doc?.text ?? '');
  /** 結果：文書を直している間は少し待ってから調べ直す（大きな文書でも入力が重くならないように） */
  let notationIssues = $state.raw<NotationIssue[]>([]);
  let shownDoc: unknown = null;
  // 用語集は、表記チェックを開いたとき（と設定でファイルを変えたとき）に読む
  $effect(() => {
    void app.settings.notation.glossaryPath;
    void app.loadGlossary();
  });
  $effect(() => {
    const t = text;
    const o: NotationOptions = JSON.parse(JSON.stringify(app.settings.notation));
    const g = app.glossary.pairs;
    const same = shownDoc === doc;
    const id = setTimeout(() => {
      notationIssues = t ? checkNotation(t, o, g) : [];
      shownDoc = doc;
    }, same ? 250 : 0);
    return () => clearTimeout(id);
  });
  /** リンク切れ：ファイルがあるかを見に行くので、入力が止まってから調べる（古い結果は捨てる） */
  let linkIssues = $state.raw<NotationIssue[]>([]);
  let linkSeq = 0;
  $effect(() => {
    const t = text;
    const path = doc?.path ?? '';
    const on = app.settings.notation.links;
    const my = ++linkSeq;
    if (!on || !t) {
      linkIssues = [];
      return;
    }
    const io = isVirtualPath(path) || !path ? null : { pathKind: api.pathKind, readText: (p: string) => api.readTextFile(p).then((d) => d.text), resolve: (rel: string) => resolvePath(dirname(path), rel) };
    const id = setTimeout(() => {
      void checkLinks(t, io).then((r) => {
        if (my === linkSeq) linkIssues = r;
      });
    }, 400);
    return () => clearTimeout(id);
  });
  const issues = $derived([...notationIssues, ...linkIssues]);
  const lines = $derived(text.replace(/\r\n?/g, '\n').split('\n'));
  const total = $derived(issues.reduce((n, i) => n + i.hits.length, 0));
  const opt = $derived(app.settings.notation);
  const nothingOn = $derived(!opt.variants && !opt.fullwidthAlnum && !opt.halfwidthKana && !opt.punctuation && !opt.dictionary.trim() && !opt.links && !opt.style && !opt.readability && !opt.glossaryPath);

  /** 付けたコメントの印（同じ側・同じ行・同じ本文） */
  const commented = $derived(new Set(tab.comments.map((c) => `${c.side}|${c.lineStart}|${c.body}`)));
  const keyOf = (i: NotationIssue, h: NotationHit) => `${docSide}|${h.line}|${notationCommentBody(i, h)}`;
  const doneCount = (i: NotationIssue) => i.hits.filter((h) => commented.has(keyOf(i, h))).length;
  const left = $derived(issues.reduce((n, i) => n + i.hits.length - doneCount(i), 0));

  function reveal(h: NotationHit) {
    const ctl = app.controller();
    if (ctl?.revealRange) ctl.revealRange(docSide, h.line, h.from, h.to);
    else ctl?.revealComment?.({ side: docSide, lineStart: h.line, lineEnd: h.line } as ReviewComment);
  }

  /** 分類：表記は「誤字脱字」、リンク切れは「指摘」、読みにくい文は「提案」（無ければ先頭の分類） */
  const category = (i: NotationIssue) => {
    const [id, name] = i.kind === 'link' ? ['issue', tl('指摘')] : isSentenceKind(i.kind) ? ['suggest', tl('提案')] : ['typo', tl('誤字脱字')];
    return app.settings.categories.find((c) => c.id === id || c.name === name)?.name ?? app.settings.categories[0]?.name ?? '';
  };

  function addComments(list: { i: NotationIssue; h: NotationHit }[]): number {
    let n = 0;
    for (const { i, h } of list) {
      if (commented.has(keyOf(i, h))) continue;
      app.saveComment(tab.id, { side: docSide, lineStart: h.line, lineEnd: h.line, quote: lines[h.line - 1] ?? '', origin: 'text' }, { category: category(i), body: notationCommentBody(i, h) }, null);
      n++;
    }
    return n;
  }

  function commentOne(i: NotationIssue, h: NotationHit) {
    if (addComments([{ i, h }])) app.toast(tl('コメントにしました'), 'success', 1500);
  }

  async function commentIssue(i: NotationIssue) {
    const n = addComments(i.hits.map((h) => ({ i, h })));
    app.toast(n ? tl('「{text}」の {n} か所をコメントにしました', { text: i.text, n }) : tl('すべてコメント済みです'), n ? 'success' : 'info', 2500);
  }

  async function commentAll() {
    const list = issues.flatMap((i) => i.hits.map((h) => ({ i, h }))).filter(({ i, h }) => !commented.has(keyOf(i, h)));
    if (!list.length) return app.toast(tl('すべてコメント済みです'), 'info', 2000);
    if (list.length > 20 && !(await app.confirm(tl('{length} 件のコメントを付けますか？', { length: list.length }), tl('1 か所に 1 件ずつ付けます'), tl('付ける')))) return;
    const n = addComments(list);
    app.toast(tl('{n} 件のコメントを付けました', { n }), 'success', 2500);
  }

  function menu(e: MouseEvent, i: NotationIssue, h?: NotationHit) {
    e.preventDefault();
    app.openMenu(e.clientX, e.clientY, [
      ...(h ? [{ label: tl('該当箇所へ移動'), icon: 'goTo' as const, action: () => reveal(h) }, { label: tl('この箇所をコメントにする'), icon: 'commentAdd' as const, action: () => commentOne(i, h) }] : []),
      { label: tl('「{text}」をすべてコメントにする', { text: i.text }), icon: 'commentAdd', action: () => commentIssue(i) },
      { separator: true },
      ...(i.kind === 'link'
        ? [{ label: tl('リンク先をコピー'), icon: 'copy' as const, action: () => navigator.clipboard.writeText(i.text) }]
        : isSentenceKind(i.kind)
          ? h
            ? [{ label: tl('この行をコピー'), icon: 'copy' as const, action: () => navigator.clipboard.writeText(lines[h.line - 1] ?? '') }]
            : []
          : [{ label: tl('「{text}」→「{suggestion}」をコピー', { text: i.text, suggestion: i.suggestion }), icon: 'copy' as const, action: () => navigator.clipboard.writeText(`${i.text}\t${i.suggestion}`) }]),
      { label: tl('表記チェックの設定…'), icon: 'settings', action: () => app.openSettings('notation') },
    ]);
  }
</script>

<div class="np" data-tour="notation">
  <div class="bar">
    {#if tab.kind === 'compare'}
      <select class="select small" bind:value={app.notationSide} aria-label={tl('調べる側')}>
        <option value="right">{tl('右（新）を調べる')}</option>
        <option value="left">{tl('左（旧）を調べる')}</option>
      </select>
    {/if}
    <span class="sum">{#if issues.length}<b>{total}</b> {tl('か所・{length} 種類', { length: issues.length })}{:else if text}{tl('問題なし')}{/if}</span>
    <span class="sp"></span>
    <button class="btn subtle icon small" title={tl('表記チェックの設定（辞書・用語集・調べる項目）')} aria-label={tl('表記チェックの設定')} onclick={() => app.openSettings('notation')}><Icon name="settings" size={14} /></button>
  </div>
  {#if app.glossary.error && opt.glossaryPath}
    <div class="gerr" role="alert"><Icon name="warning" size={14} /><span title={app.glossary.error}>{tl('用語集を読めません')}</span><button class="btn subtle small" onclick={() => app.loadGlossary(true)}>{tl('読み直す')}</button></div>
  {/if}

  <div class="list">
    {#if !doc}
      <div class="empty muted">{tl('文書を開くと、表記ゆれを調べます')}</div>
    {:else if nothingOn}
      <div class="empty muted">{tl('調べる項目がすべてオフです')}<button class="btn small" onclick={() => app.openSettings('notation')}>{tl('設定を開く')}</button></div>
    {:else if !issues.length}
      <div class="empty muted">
        <Icon name="check" size={28} />
        <p>{tl('表記・文・リンクの問題は見つかりませんでした')}</p>
        <p class="xs">{tl('表記ゆれ・文体・読みにくい文・辞書・用語集・リンク切れなどを調べます。コードと URL は除きます')}</p>
      </div>
    {:else}
      {#each issues as i (i.key)}
        {@const done = doneCount(i)}
        <div class="is" class:done={done === i.hits.length}>
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="hd" onclick={() => (open[i.key] = !open[i.key])} oncontextmenu={(e) => menu(e, i)}>
            <Icon name={open[i.key] ? 'chevronDown' : 'chevronRight'} size={12} />
            <span class="kind k-{i.kind}">{tl(KIND_LABEL[i.kind])}</span>
            {#if i.kind === 'link'}
              <span class="pair" title="{i.text}：{tl(i.note ?? '')}"><span class="lk">{i.text}</span><span class="nt">{SHORT_NOTE[i.note ?? ''] ?? i.note}</span></span>
            {:else if isSentenceKind(i.kind)}
              <span class="pair"><span class="sx">{i.text}</span></span>
            {:else}
              <span class="pair" title={i.note ?? ''}><s>{i.text}</s><Icon name="arrowRight" size={12} /><b>{i.suggestion}</b>{#if i.kind === 'style'}<span class="nt">{i.note}</span>{/if}</span>
            {/if}
            <span class="n" title={done ? tl('コメント済み {done} か所', { done }) : ''}>{done ? `${done}/` : ''}{i.hits.length}</span>
            <button class="btn subtle icon small" title={tl('すべてコメントにする')} aria-label={tl('「{text}」をすべてコメントにする', { text: i.text })} disabled={done === i.hits.length} onclick={(e) => (e.stopPropagation(), commentIssue(i))}><Icon name="commentAdd" size={14} /></button>
          </div>
          {#if open[i.key]}
            {#each i.hits as h (h.line + ':' + h.from)}
              {@const sn = snippet(lines[h.line - 1] ?? '', h.from, h.to)}
              {@const has = commented.has(keyOf(i, h))}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="hit" onclick={() => reveal(h)} ondblclick={() => commentOne(i, h)} oncontextmenu={(e) => menu(e, i, h)} title={tl('押すと移動、ダブルクリックでコメントにする')}>
                <span class="ln">L{h.line}</span>
                {#if h.note}<span class="nt">{h.note}</span>{/if}
                <span class="tx">{sn.pre}<mark>{sn.hit}</mark>{sn.post}</span>
                {#if has}<span class="ok" title={tl('コメント済み')}><Icon name="check" size={12} /></span>{/if}
              </div>
            {/each}
          {/if}
        </div>
      {/each}
    {/if}
  </div>

  {#if issues.length}
    <footer>
      <button class="btn primary" disabled={!left} onclick={commentAll}><Icon name="commentAdd" size={16} />{left ? (left === total ? tl('すべてコメントにする') : tl('残り {left} か所をコメントにする', { left })) : tl('すべてコメント済み')}</button>
    </footer>
  {/if}
</div>

<style>
  .np {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--stroke2);
  }
  .select.small {
    min-height: 26px;
    padding: 2px 6px;
    font-size: 12px;
  }
  .sum {
    font-size: 12px;
    color: var(--fg2);
    white-space: nowrap;
  }
  .sum b {
    color: var(--fg1);
  }
  .sp {
    flex: 1;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .is {
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: 6px;
  }
  .is.done {
    opacity: 0.65;
  }
  .hd {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 4px 4px 8px;
    cursor: pointer;
    font-size: 12.5px;
    min-width: 0;
  }
  .kind {
    flex: none;
    font-size: 11px;
    padding: 0 6px;
    border-radius: 8px;
    background: var(--bg2);
    color: var(--fg2);
  }
  .k-variant {
    background: color-mix(in srgb, #ca5010 14%, transparent);
    color: #b5470d;
  }
  .k-link {
    background: color-mix(in srgb, #d13438 14%, transparent);
    color: var(--danger);
  }
  .nt {
    flex: none;
    font-size: 11px;
    color: var(--fg3);
  }
  .lk {
    min-width: 0;
    font-family: var(--code-font, monospace);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .k-glossary {
    background: color-mix(in srgb, #0f6cbd 14%, transparent);
    color: var(--brand-fg);
  }
  .k-style {
    background: color-mix(in srgb, #8764b8 16%, transparent);
    color: #7a5aab;
  }
  :global(:root[data-theme='dark']) .k-style {
    color: #c3a8ec;
  }
  :global(:root[data-theme='dark']) .k-variant {
    color: #f2a06b;
  }
  .k-long,
  .k-commas,
  .k-negative {
    background: color-mix(in srgb, #107c10 14%, transparent);
    color: var(--success, #107c10);
  }
  .sx {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .gerr {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--stroke2);
    font-size: 12px;
    color: var(--danger);
  }
  .gerr span {
    flex: 1;
    min-width: 0;
  }
  .k-dictionary {
    background: color-mix(in srgb, #0f6cbd 14%, transparent);
    color: var(--brand-fg);
  }
  .pair {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .pair s {
    color: var(--fg2);
    text-decoration-color: var(--danger);
  }
  .n {
    margin-left: auto;
    flex: none;
    font-size: 12px;
    color: var(--fg3);
    font-variant-numeric: tabular-nums;
  }
  .hit {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 3px 8px 3px 26px;
    font-size: 12px;
    cursor: pointer;
    border-top: 1px solid var(--stroke2);
  }
  .hit:hover {
    background: var(--bg-hover, var(--bg2));
  }
  .ln {
    flex: none;
    width: 40px;
    color: var(--fg3);
    font-variant-numeric: tabular-nums;
  }
  .tx {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  mark {
    background: color-mix(in srgb, #ffb900 45%, transparent);
    color: inherit;
    border-radius: 2px;
  }
  .ok {
    flex: none;
    color: var(--success, #107c10);
  }
  .empty {
    padding: 24px 16px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .empty p {
    margin: 0;
  }
  .xs {
    font-size: 11.5px;
  }
  footer {
    padding: 8px 10px;
    border-top: 1px solid var(--stroke2);
    display: flex;
  }
  footer .btn {
    flex: 1;
    justify-content: center;
  }
</style>
