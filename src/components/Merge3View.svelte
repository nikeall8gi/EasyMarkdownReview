<script lang="ts">
  /**
   * 3 者比較：左＝自分・中央＝元・右＝相手 を行でそろえて並べ、誰が何を変えたかを色で見せる（WinMerge の 3 者比較と同じ並び）。
   * - 青＝自分だけの変更、緑＝相手だけの変更、紫＝両方が同じ変更、赤＝衝突（両方が違う変更）
   * - 変わった行の中は、元と違う文字に印を付ける
   * - 衝突ごとに使う側を選び、マージ結果を保存・コピーできる（選んでいない衝突は Git と同じ印を入れる）
   * - 変わっていない所は前後 3 行を残して畳む（大きな文書でも軽く）
   */
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { api, dirname, displayPath, isVirtualPath } from '../lib/api';
  import { app, MERGE3_LABEL, type DocState, type Merge3Side, type Merge3Tab, type ViewController } from '../lib/state/app.svelte';
  import { normalizeLine } from '../lib/diff/lineDiff';
  import { changedSpans, merge3, merge3Counts, mergeResult, splitLines, type Merge3Chunk, type Merge3Kind, type Merge3Pick } from '../lib/diff/merge3';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { tab }: { tab: Merge3Tab } = $props();

  const SIDES: Merge3Side[] = ['mine', 'base', 'theirs'];
  const CONTEXT = 3;
  const KIND_TEXT: Record<Exclude<Merge3Kind, 'stable'>, string> = $derived({ mine: tl('自分の変更'), theirs: tl('相手の変更'), same: tl('両方が同じ変更'), conflict: tl('衝突') });
  const PICK_TEXT: Record<Merge3Pick, string> = $derived({ mine: tl('自分'), theirs: tl('相手'), both: tl('両方'), base: tl('元のまま') });

  const ready = $derived(!!(tab.mine && tab.base && tab.theirs));
  const lines = $derived({ mine: splitLines(tab.mine?.text ?? ''), base: splitLines(tab.base?.text ?? ''), theirs: splitLines(tab.theirs?.text ?? '') });
  const key = $derived.by(() => {
    const o = { ignoreWhitespace: app.settings.ignoreWhitespace, ignoreCase: app.settings.ignoreCase, ignoreBlankLines: false };
    return o.ignoreWhitespace === 'none' && !o.ignoreCase ? (s: string) => s : (s: string) => normalizeLine(s, o);
  });
  const chunks = $derived<Merge3Chunk[]>(ready ? merge3(lines.base, lines.mine, lines.theirs, key) : []);
  const changes = $derived(chunks.flatMap((c, i) => (c.kind === 'stable' ? [] : [i])));
  const counts = $derived(merge3Counts(chunks));
  const conflicts = $derived(chunks.flatMap((c, i) => (c.kind === 'conflict' ? [i] : [])));
  const unresolved = $derived(conflicts.filter((i) => !tab.picks[i]).length);
  // 比べ方（空白・大文字小文字の無視）を変えて、まとまりの分け方が変わったら、衝突の選択を外して知らせる
  // （選択はまとまりの番号で覚えているので、そのままだと別の箇所に付いてしまう）
  $effect(() => {
    const layout = chunks.map((c) => `${c.kind}:${c.base}:${c.mine}:${c.theirs}`).join(';');
    untrack(() => {
      if (tab.pickLayout !== undefined && tab.pickLayout !== layout && Object.keys(tab.picks).length) {
        tab.picks = {};
        app.toast(tl('比べ方が変わったため、衝突の選択を外しました'), 'warning', 5000);
      }
      if (ready) tab.pickLayout = layout;
    });
  });
  /** 畳んだ所のうち、開いたもの（まとまりの番号） */
  let opened = $state<Record<number, boolean>>({});

  $effect(() => {
    tab.diffCount = changes.length;
    if (tab.diffIndex >= changes.length) tab.diffIndex = -1;
  });

  /** 表示する行の範囲。畳んだ所は fold として出す */
  type Part = { ci: number; from: number; to: number } | { ci: number; fold: number; at: number };
  const parts = $derived.by(() => {
    const out: Part[] = [];
    chunks.forEach((c, ci) => {
      const n = c.base[1] - c.base[0];
      const rows = c.kind === 'stable' ? n : Math.max(n, c.mine[1] - c.mine[0], c.theirs[1] - c.theirs[0]);
      if (c.kind !== 'stable' || !tab.only || opened[ci] || n <= CONTEXT * 2 + 1) return void out.push({ ci, from: 0, to: rows });
      const head = ci === 0 ? 0 : CONTEXT;
      const tail = ci === chunks.length - 1 ? 0 : CONTEXT;
      if (head) out.push({ ci, from: 0, to: head });
      out.push({ ci, fold: n - head - tail, at: head });
      if (tail) out.push({ ci, from: n - tail, to: n });
    });
    return out;
  });

  /** まとまりの中の行 r の、ある側の行番号（0 から。その側に行が無ければ -1） */
  function lineAt(c: Merge3Chunk, side: Merge3Side, r: number): number {
    const [a, b] = c[side];
    return a + r < b ? a + r : -1;
  }
  function cellClass(c: Merge3Chunk, side: Merge3Side): string {
    if (c.kind === 'stable') return '';
    if (c.kind === 'conflict') return side === 'base' ? 'k-conflict-base' : 'k-conflict';
    if (side === 'base') return 'k-base';
    if (c.kind === 'same') return 'k-same';
    return c.kind === side ? `k-${side}` : '';
  }
  /** 変わった行の中で、元と違う文字（元の同じ位置の行と比べる） */
  function spans(c: Merge3Chunk, side: Merge3Side, r: number): { text: string; changed: boolean }[] | null {
    if (c.kind === 'stable' || side === 'base' || !cellClass(c, side)) return null;
    const i = lineAt(c, side, r);
    const b = lineAt(c, 'base', r);
    if (i < 0 || b < 0) return null;
    const t = lines[side][i];
    return t.length + lines.base[b].length > 4000 ? null : changedSpans(lines.base[b], t);
  }

  // ---------------------------------------------------------------- 差分の移動
  let scroller = $state<HTMLDivElement>(null!);
  async function go(n: number) {
    if (!changes.length) return;
    tab.diffIndex = Math.max(0, Math.min(changes.length - 1, n));
    await tick();
    scroller?.querySelector(`#m3-${tab.id}-${changes[tab.diffIndex]}`)?.scrollIntoView({ block: 'center' });
  }
  /** 今見えている所の次・前の変更へ（何も選んでいなければ） */
  function step(d: 1 | -1) {
    if (tab.diffIndex < 0) return go(d === 1 ? 0 : changes.length - 1);
    return go(tab.diffIndex + d);
  }
  let ctl: ViewController;
  onMount(() => {
    ctl = { next: () => step(1), prev: () => step(-1), first: () => go(0), last: () => go(changes.length - 1), current: () => go(tab.diffIndex) };
    app.controllers.set(tab.id, ctl);
  });
  onDestroy(() => {
    if (app.controllers.get(tab.id) === ctl) app.controllers.delete(tab.id);
  });

  // ---------------------------------------------------------------- ファイル・結果
  async function pick(side: Merge3Side) {
    const [p] = await api.pickPaths(false, false, tl('{p}のファイルを選択', { p: tl(MERGE3_LABEL[side]) }));
    if (p) await app.setMerge3Side(tab.id, side, p);
  }
  function sideMenu(e: MouseEvent, side: Merge3Side) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const others = SIDES.filter((s) => s !== side);
    app.openMenu(r.left, r.bottom + 2, [
      { label: tl('ファイルを選択…'), icon: 'fileMd', disabled: !!tab.demo, action: () => pick(side) },
      { separator: true },
      ...others.map((o) => ({ label: tl('{p}と入れ替え', { p: tl(MERGE3_LABEL[o]) }), icon: 'swap' as const, disabled: !!tab.demo, action: () => app.swapMerge3(tab.id, side, o) })),
      { separator: true },
      { label: tl('パスをコピー'), icon: 'copy', disabled: !tab[side], action: () => navigator.clipboard.writeText(tab[side]?.path ?? '') },
    ], el);
  }
  function compare2(a: Merge3Side, b: Merge3Side) {
    const l = tab[a];
    const r = tab[b];
    if (l && r) void app.openCompare(l.path, r.path);
  }
  function setPick(ci: number, p: Merge3Pick | null) {
    const next = { ...tab.picks };
    if (p) next[ci] = p;
    else delete next[ci];
    tab.picks = next;
  }
  function pickAll(p: Merge3Pick | null) {
    tab.picks = p ? Object.fromEntries(conflicts.map((i) => [i, p])) : {};
  }
  function result() {
    const name = (d: DocState | null, s: Merge3Side) => `${tl(MERGE3_LABEL[s])}（${d?.name ?? ''}）`;
    return mergeResult(lines.base, lines.mine, lines.theirs, chunks, tab.picks, { mine: name(tab.mine, 'mine'), base: name(tab.base, 'base'), theirs: name(tab.theirs, 'theirs') });
  }
  async function copyResult() {
    const r = result();
    await navigator.clipboard.writeText(r.text);
    app.toast(r.unresolved ? tl('コピーしました（選んでいない衝突 {unresolved} か所は印を入れました）', { unresolved: r.unresolved }) : tl('マージ結果をコピーしました'), r.unresolved ? 'info' : 'success', 3500);
  }
  async function saveResult() {
    const r = result();
    if (r.unresolved && !(await app.confirm(tl('衝突が {unresolved} か所残っています', { unresolved: r.unresolved }), tl('選んでいない衝突には、自分・元・相手を並べた印（<<<<<<< など）を入れて保存します'), tl('印を入れて保存')))) return;
    const d = tab.mine ?? tab.base!;
    const stem = (tab.base?.name ?? d.name).replace(/\.[^.]+$/, '');
    const dir = isVirtualPath(d.path) ? null : dirname(d.path);
    try {
      const saved = await api.saveTextAs(tl('{stem}_マージ.md', { stem }), r.text, d.encoding, d.bom, d.eol === 'Mixed' || d.eol === 'None' ? 'LF' : d.eol, dir);
      if (saved) app.toast(tl('保存しました：{saved}', { saved }), 'success', 5000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }
  function resultMenu(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    app.openMenu(r.left, r.bottom + 2, [
      { label: tl('マージ結果を保存…'), icon: 'save', disabled: !!tab.demo, action: saveResult },
      { label: tl('マージ結果をコピー'), icon: 'copy', action: copyResult },
      { separator: true },
      { label: tl('すべての衝突で自分を使う'), disabled: !conflicts.length, action: () => pickAll('mine') },
      { label: tl('すべての衝突で相手を使う'), disabled: !conflicts.length, action: () => pickAll('theirs') },
      { label: tl('衝突の選択をすべて外す'), disabled: !Object.keys(tab.picks).length, action: () => pickAll(null) },
    ], el);
  }
</script>

{#snippet head(side: Merge3Side)}
  {@const d = tab[side]}
  <div class="col-head s-{side}" class:empty={!d} data-drop-side={tab.demo ? undefined : side}>
    <span class="who">{tl(MERGE3_LABEL[side])}</span>
    <span class="nm" title={d ? displayPath(d.path) : ''}>{d ? d.name : tl('ファイルを選択、またはドロップ')}</span>
    <button class="btn subtle icon small" title={tl('{p}のファイル・入れ替え', { p: tl(MERGE3_LABEL[side]) })} aria-label={tl('{p}のファイル・入れ替え', { p: tl(MERGE3_LABEL[side]) })} onclick={(e) => sideMenu(e, side)}><Icon name="chevronDown" size={14} /></button>
  </div>
{/snippet}

<div class="m3" data-tour="merge3">
  <div class="bar">
    <span class="chip c-mine" title={tl('自分だけが変えた所')}>{tl('自分 {mine}', { mine: counts.mine })}</span>
    <span class="chip c-theirs" title={tl('相手だけが変えた所')}>{tl('相手 {theirs}', { theirs: counts.theirs })}</span>
    <span class="chip c-same" title={tl('両方が同じに変えた所')}>{tl('同じ {same}', { same: counts.same })}</span>
    <span class="chip c-conflict" class:zero={!counts.conflict} title={tl('両方が違うように変えた所')}>{tl('衝突 {conflict}', { conflict: counts.conflict })}{#if counts.conflict}{tl('（未選択 {unresolved}）', { unresolved })}{/if}</span>
    <label class="ck" title={tl('変わっていない所は前後 {CONTEXT} 行だけ出します', { CONTEXT })}><input type="checkbox" bind:checked={tab.only} />{tl('変更箇所のみ')}</label>
    <span class="sp"></span>
    <button class="btn small" disabled={!ready || !!tab.demo} title={tl('2 つずつ並べて比べる')} onclick={(e) => {
      const el = e.currentTarget as HTMLElement;
      const r = el.getBoundingClientRect();
      app.openMenu(r.left, r.bottom + 2, [
        { label: tl('元と自分を比較'), icon: 'compare', action: () => compare2('base', 'mine') },
        { label: tl('元と相手を比較'), icon: 'compare', action: () => compare2('base', 'theirs') },
        { label: tl('自分と相手を比較'), icon: 'compare', action: () => compare2('mine', 'theirs') },
      ], el);
    }}><Icon name="compare" size={14} />{tl('2 つで比較')}<Icon name="chevronDown" size={12} /></button>
    <button class="btn small primary" disabled={!ready} data-tour="merge3-result" onclick={resultMenu}><Icon name="save" size={14} />{tl('マージ結果')}<Icon name="chevronDown" size={12} /></button>
  </div>

  <div class="grid-head">
    {@render head('mine')}{@render head('base')}{@render head('theirs')}
  </div>

  {#if !ready}
    <div class="waiting">
      {#each SIDES as side (side)}
        <div class="drop card" class:set={!!tab[side]} data-drop-side={side}>
          <Icon name={tab[side] ? 'check' : 'fileMd'} size={24} />
          <strong>{tl(MERGE3_LABEL[side])}{side === 'base' ? tl('（直す前）') : side === 'mine' ? tl('（自分が直した）') : tl('（相手が直した）')}</strong>
          <span class="muted small">{tab[side]?.name ?? tl('ここへドロップ')}</span>
          <button class="btn small" onclick={() => pick(side)}><Icon name="folderOpen" size={14} />{tl('ファイルを選択…')}</button>
        </div>
      {/each}
    </div>
  {:else}
    <div class="scroll" bind:this={scroller} style:font-family="var(--code-font, {app.settings.codeFontFamily})" style:font-size="{app.settings.codeFontSize}px">
      {#if !changes.length}<div class="none muted"><Icon name="check" size={16} />{tl('3 つの文書に違いはありません')}</div>{/if}
      {#each parts as p (p.ci + ':' + ('fold' in p ? 'f' : p.from))}
        {@const c = chunks[p.ci]}
        {#if 'fold' in p}
          <button class="fold" onclick={() => (opened[p.ci] = true)}>{tl('⋯ 変更のない {fold} 行（押すと表示）⋯', { fold: p.fold })}</button>
        {:else}
          {#if c.kind !== 'stable' && p.from === 0}
            {@const ni = changes.indexOf(p.ci)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="ch k-{c.kind}" class:cur={tab.diffIndex === ni} id="m3-{tab.id}-{p.ci}" onclick={() => (tab.diffIndex = ni)}>
              <span class="lbl">{KIND_TEXT[c.kind]}</span>
              {#if c.kind === 'conflict'}
                <span class="picks" role="group" aria-label={tl('マージ結果で使う側')}>
                  {#each ['mine', 'theirs', 'both', 'base'] as const as k (k)}
                    <button class="pk" class:on={tab.picks[p.ci] === k} aria-pressed={tab.picks[p.ci] === k} title={tl('マージ結果で{p}を使う', { p: PICK_TEXT[k] })} onclick={(e) => (e.stopPropagation(), setPick(p.ci, tab.picks[p.ci] === k ? null : k))}>{PICK_TEXT[k]}</button>
                  {/each}
                </span>
                {#if !tab.picks[p.ci]}<span class="muted small">{tl('未選択')}</span>{/if}
              {/if}
            </div>
          {/if}
          <div class="block" class:chg={c.kind !== 'stable'} class:cur={c.kind !== 'stable' && tab.diffIndex === changes.indexOf(p.ci)}>
            {#each { length: p.to - p.from } as _, k (k)}
              {@const r = p.from + k}
              <div class="row">
                {#each SIDES as side (side)}
                  {@const i = lineAt(c, side, r)}
                  {@const sp = spans(c, side, r)}
                  <span class="ln">{i >= 0 ? i + 1 : ''}</span>
                  <span class="tx {i >= 0 ? cellClass(c, side) : 'pad'}">{#if i < 0}{:else if sp}{#each sp as s, j (j)}{#if s.changed}<mark>{s.text}</mark>{:else}{s.text}{/if}{/each}{:else}{lines[side][i]}{/if}</span>
                {/each}
              </div>
            {/each}
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .m3 {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg1);
    min-width: 0;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    padding: 6px 10px;
    background: var(--bg2);
    border-bottom: 1px solid var(--stroke2);
    font-size: 12px;
  }
  .sp {
    flex: 1;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 8px;
    border-radius: 10px;
    white-space: nowrap;
    border: 1px solid transparent;
  }
  .chip::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--c);
  }
  .c-mine {
    --c: #0f6cbd;
  }
  .c-theirs {
    --c: #107c10;
  }
  .c-same {
    --c: #8764b8;
  }
  .c-conflict {
    --c: #d13438;
    color: var(--danger);
    font-weight: 600;
  }
  .c-conflict.zero {
    color: var(--fg2);
    font-weight: 400;
  }
  .ck {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 6px;
    white-space: nowrap;
  }
  .grid-head {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
  }
  .col-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 3px 6px 3px 10px;
    border-left: 1px solid var(--stroke2);
    font-size: 12px;
  }
  .col-head:first-child {
    border-left: 0;
  }
  .who {
    flex: none;
    font-weight: 700;
    padding: 0 6px;
    border-radius: 4px;
    color: #fff;
    background: var(--c, var(--fg3));
  }
  .s-mine {
    --c: #0f6cbd;
  }
  .s-base {
    --c: #616161;
  }
  .s-theirs {
    --c: #107c10;
  }
  .nm {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .col-head.empty .nm {
    color: var(--fg3);
  }
  .waiting {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    padding: 24px;
    align-content: center;
  }
  .drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 28px 12px;
    border: 2px dashed var(--stroke1);
    border-radius: var(--radius-l);
    text-align: center;
  }
  .drop.set {
    border-style: solid;
    border-color: var(--brand-stroke);
  }
  .small {
    font-size: 12px;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    line-height: 1.5;
  }
  .none {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 12px 16px;
    font-family: var(--ui-font, inherit);
    font-size: 13px;
  }
  .block {
    content-visibility: auto;
  }
  .row {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) 44px minmax(0, 1fr) 44px minmax(0, 1fr);
  }
  .ln {
    padding: 0 6px;
    text-align: right;
    color: var(--fg3);
    background: var(--bg2);
    font-size: 0.85em;
    user-select: none;
    border-left: 1px solid var(--stroke2);
  }
  .ln:first-child {
    border-left: 0;
  }
  .tx {
    padding: 0 8px;
    white-space: pre-wrap;
    word-break: break-all;
    min-height: 1.5em;
  }
  .pad {
    background: repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, var(--fg3) 14%, transparent) 4px 5px);
  }
  .k-mine {
    background: color-mix(in srgb, #0f6cbd 13%, transparent);
  }
  .k-theirs {
    background: color-mix(in srgb, #107c10 13%, transparent);
  }
  .k-same {
    background: color-mix(in srgb, #8764b8 13%, transparent);
  }
  .k-base {
    background: color-mix(in srgb, var(--fg3) 8%, transparent);
  }
  .k-conflict {
    background: color-mix(in srgb, #d13438 15%, transparent);
  }
  .k-conflict-base {
    background: color-mix(in srgb, #d13438 7%, transparent);
  }
  mark {
    background: color-mix(in srgb, #f7c948 60%, transparent);
    color: inherit;
    border-radius: 2px;
  }
  .ch {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 10px;
    font-family: var(--ui-font, inherit);
    font-size: 12px;
    border-top: 1px solid var(--stroke2);
    cursor: pointer;
  }
  .ch .lbl {
    font-weight: 600;
  }
  .ch.k-mine .lbl {
    color: #0f6cbd;
  }
  .ch.k-theirs .lbl {
    color: #107c10;
  }
  .ch.k-same .lbl {
    color: #8764b8;
  }
  .ch.k-conflict .lbl {
    color: var(--danger);
  }
  .ch.cur {
    box-shadow: inset 3px 0 0 var(--brand);
  }
  .block.cur {
    box-shadow: inset 3px 0 0 var(--brand);
  }
  .block.chg {
    border-bottom: 1px solid var(--stroke2);
  }
  .picks {
    display: inline-flex;
    gap: 2px;
  }
  .pk {
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--stroke1);
    border-radius: 4px;
    background: var(--bg1);
    color: var(--fg1);
    font: inherit;
    cursor: pointer;
  }
  .pk:hover {
    background: var(--bg-hover);
  }
  .pk.on {
    background: var(--brand);
    border-color: var(--brand);
    color: #fff;
  }
  .fold {
    display: block;
    width: 100%;
    border: 0;
    border-top: 1px dashed var(--stroke2);
    border-bottom: 1px dashed var(--stroke2);
    background: var(--bg2);
    color: var(--fg3);
    font: 12px var(--ui-font, inherit);
    padding: 2px;
    cursor: pointer;
  }
  .fold:hover {
    color: var(--fg1);
  }
</style>
