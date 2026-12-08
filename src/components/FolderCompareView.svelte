<script lang="ts">
  /**
   * フォルダー比較（WinMerge のフォルダー比較ウィンドウに相当）。
   * Alt+↓/↑ で次/前の相違へ、Enter・ダブルクリックでファイル比較を開く。
   * GitLab の 2 つの版のフォルダーも同じ画面で比べる（tab.gitlab。更新日時は無く、中身は blob の ID で比べる）。
   */
  import { onMount, onDestroy, untrack } from 'svelte';
  import { api } from '../lib/api';
  import { app, type FolderTab, type MenuItem, type ViewController } from '../lib/state/app.svelte';
  import type { EntryStatus, FolderEntry } from '../lib/types';
  import { describeExtFilter, folderExtOptions, parseExts, pathMatcher, type ExtFilter, type ExtMode } from '../lib/fileFilter';
  import { gitlabJoin, rootSha } from '../lib/gitlabFolder';
  import { folderCompareCsv, folderCsvFileName, statusLabel } from '../lib/folderCsv';
  import Icon from './Icon.svelte';
  import GitLabRefPicker from './GitLabRefPicker.svelte';
  import LoadProgress from './LoadProgress.svelte';

  let { tab }: { tab: FolderTab } = $props();

  const ROW_H = 28;
  type SortKey = 'name' | 'folder' | 'status' | 'lmod' | 'rmod' | 'ext';
  let sortKey = $state<SortKey>('folder');
  let sortAsc = $state(true);
  let scrollTop = $state(0);
  let viewH = $state(500);
  let body = $state<HTMLDivElement>(null!);

  const STATUS_ORDER: Record<EntryStatus, number> = { different: 0, leftOnly: 1, rightOnly: 2, error: 3, identical: 4 };

  const visible = $derived.by(() => {
    const r = tab.result;
    if (!r) return [] as FolderEntry[];
    const f = tab.show;
    // 名前の絞り込み：ファイル名、またはフォルダーを含む相対パスに一致するもの
    const m = pathMatcher(tab.nameFilter ?? '');
    const list = r.entries.filter(
      (e) =>
        (!m || m(e.name, e.relPath)) &&
        ((e.status === 'identical' && f.identical) ||
        (e.status === 'different' && f.different) ||
        (e.status === 'leftOnly' && f.leftOnly) ||
        (e.status === 'rightOnly' && f.rightOnly) ||
        e.status === 'error'),
    );
    const dir = sortAsc ? 1 : -1;
    const key = (e: FolderEntry): string | number => {
      switch (sortKey) {
        case 'name':
          return e.name.toLowerCase();
        case 'folder':
          return (e.folder + '/' + e.name).toLowerCase();
        case 'status':
          return STATUS_ORDER[e.status];
        case 'lmod':
          return e.left?.modified ?? 0;
        case 'rmod':
          return e.right?.modified ?? 0;
        case 'ext':
          return e.ext.toLowerCase();
      }
    };
    return [...list].sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return (ka < kb ? -1 : ka > kb ? 1 : 0) * dir || a.relPath.localeCompare(b.relPath);
    });
  });

  // 拡張子の絞り込み：比較の対象そのものを変えるので、条件が変わったら比較し直す
  const ext = $derived<ExtFilter>(tab.extFilter ?? { mode: app.settings.folderMarkdownOnly ? 'md' : 'all', exts: '' });
  function setExt(f: ExtFilter) {
    const before = JSON.stringify(folderExtOptions(ext));
    tab.extFilter = f;
    if (JSON.stringify(folderExtOptions(f)) === before) return;
    tab.selected = 0;
    if (body) body.scrollTop = 0;
    app.runFolderCompare(tab.id);
  }

  // 絞り込みを変えたら、選択位置（一覧の何行目か）を先頭に戻す
  let lastFilter: string | null = null;
  $effect(() => {
    const q = tab.nameFilter ?? '';
    if (lastFilter === null || q === lastFilter) {
      lastFilter = q;
      return;
    }
    lastFilter = q;
    tab.selected = 0;
    if (body) body.scrollTop = 0;
  });

  const diffIdx = $derived(visible.map((e, i) => (e.status !== 'identical' ? i : -1)).filter((i) => i >= 0));
  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW_H) - 10));
  const end = $derived(Math.min(visible.length, Math.ceil((scrollTop + viewH) / ROW_H) + 10));

  $effect(() => {
    tab.diffCount = diffIdx.length;
    tab.diffIndex = diffIdx.indexOf(tab.selected);
  });

  const full = (root: string, rel: string) => (tab.gitlab ? gitlabJoin(root, rel) : root.replace(/[\\/]+$/, '') + '\\' + rel.replace(/\//g, '\\'));

  // ---- GitLab の版どうしの比較：フォルダーと左右の版は画面で変えて比べ直せる
  const glSha = $derived(tab.gitlab && tab.result ? { l: rootSha(tab.result.leftRoot), r: rootSha(tab.result.rightRoot) } : null);
  // 入力中の値（Enter・再比較で確定）。画面はタブごとに作り直すので、開いたときの条件から始める
  const g0 = untrack(() => tab.gitlab);
  let glPath = $state(g0?.path ?? '');
  let glLeft = $state(g0?.leftRef ?? '');
  let glRight = $state(g0?.rightRef ?? '');
  function recompare() {
    const g = tab.gitlab;
    if (g) {
      const next = { path: glPath.trim().replace(/^\/+|\/+$/g, ''), leftRef: glLeft.trim(), rightRef: glRight.trim() };
      glPath = next.path;
      if (next.path !== g.path || next.leftRef !== g.leftRef || next.rightRef !== g.rightRef) {
        Object.assign(g, next);
        tab.selected = 0;
        if (body) body.scrollTop = 0;
      }
    }
    app.runFolderCompare(tab.id);
  }
  const onGlKey = (e: KeyboardEvent) => e.key === 'Enter' && recompare();
  /** 版は一覧から選ぶだけ（手入力しない）。選んだらすぐ比べ直す */
  const glFixed = g0 ? [g0.leftRef, g0.rightRef] : [];
  const isSha = (s: string) => /^[0-9a-f]{40}$/i.test(s);
  function pickSide(side: 'l' | 'r', ref: string) {
    if (side === 'l') glLeft = ref;
    else glRight = ref;
    recompare();
  }
  /** 左右の片方にしかないフォルダー：その中を同じ版どうしで比べる（GitLab にはエクスプローラーが無いため） */
  function openGitLabFolder(e: FolderEntry) {
    const g = tab.gitlab!;
    app.openGitLabFolderCompare({ ...g, path: g.path ? `${g.path}/${e.relPath}` : e.relPath });
  }

  // ---- GitLab：左右の片方にしかないフォルダーの中身は、押したときだけ取得して一覧に足す
  const oneSidedDir = (e: FolderEntry) => !!tab.gitlab && e.isDir && (e.status === 'leftOnly' || e.status === 'rightOnly');
  const isExpanded = (e: FolderEntry) => (tab.expanded ?? []).includes(e.relPath);
  /** まだ中身を出していない片側のみのフォルダー（いちばん外側だけ。中のフォルダーは外側と一緒に出る） */
  const unexpanded = $derived.by(() => {
    void tab.version;
    const r = tab.result;
    if (!tab.gitlab || !r) return [] as string[];
    const done = tab.expanded ?? [];
    return r.entries.filter((e) => oneSidedDir(e) && !done.some((d) => e.relPath === d || e.relPath.startsWith(`${d}/`))).map((e) => e.relPath);
  });
  function expand(rels: string[]) {
    if (rels.length > 1 && !window.confirm(`左右の片方にしかないフォルダー ${rels.length} 件のファイルを、1 件ずつ順に取得します。よろしいですか？`)) return;
    app.expandGitLabFolders(tab.id, rels);
  }

  /** 表示中の行（絞り込み・並べ替えのまま）を CSV に書き出す。保存先はダイアログで選ぶ */
  async function exportCsv() {
    const rows = visible;
    if (rows.length === 0) return app.toast('書き出す項目がありません', 'info', 1500);
    const g = tab.gitlab;
    const name = folderCsvFileName(g && glSha ? { project: g.project, left: glSha.l, right: glSha.r } : null);
    try {
      const saved = await api.exportCsv(name, folderCompareCsv(rows));
      if (saved) app.toast(`書き出しました（${rows.length} 件）: ${saved}`, 'success', 5000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }

  function select(i: number) {
    if (i < 0 || i >= visible.length) return;
    tab.selected = i;
    const top = i * ROW_H;
    if (!body) return;
    if (top < body.scrollTop) body.scrollTop = top;
    else if (top + ROW_H > body.scrollTop + body.clientHeight) body.scrollTop = top + ROW_H - body.clientHeight;
  }

  function jump(dir: 1 | -1 | 'first' | 'last') {
    if (diffIdx.length === 0) return app.toast('相違はありません', 'info', 1500);
    let i: number | undefined;
    if (dir === 'first') i = diffIdx[0];
    else if (dir === 'last') i = diffIdx[diffIdx.length - 1];
    else if (dir === 1) i = diffIdx.find((x) => x > tab.selected);
    else i = [...diffIdx].reverse().find((x) => x < tab.selected);
    if (i === undefined) return app.toast(dir === 1 ? '最後の相違です' : '最初の相違です', 'info', 1200);
    select(i);
    body?.focus();
  }

  async function open(e: FolderEntry | undefined, as?: 'left' | 'right') {
    if (!e || !tab.result) return;
    if (tab.demo) return app.toast('ツアー用のサンプルです（GitLab とは通信しません）', 'info', 2500);
    const l = full(tab.result.leftRoot, e.relPath);
    const r = full(tab.result.rightRoot, e.relPath);
    if (e.isDir) {
      if (tab.gitlab) openGitLabFolder(e);
      else if (e.status === 'leftOnly' || e.status === 'rightOnly') api.revealInExplorer(e.status === 'leftOnly' ? l : r);
      else app.openFolderCompare(l, r);
      return;
    }
    if (as === 'left' || e.status === 'leftOnly') return app.openPreview(l);
    if (as === 'right' || e.status === 'rightOnly') return app.openPreview(r);
    return app.openCompare(l, r);
  }

  function menu(ev: MouseEvent, i: number) {
    ev.preventDefault();
    select(i);
    const e = visible[i];
    if (!e || !tab.result) return;
    const l = full(tab.result.leftRoot, e.relPath);
    const r = full(tab.result.rightRoot, e.relPath);
    const both = e.left && e.right;
    // GitLab の版はエクスプローラーで表示できない
    const reveal: MenuItem[] = tab.gitlab
      ? []
      : [
          { separator: true },
          { label: '左側をエクスプローラーで表示', icon: 'external', disabled: !e.left, action: () => api.revealInExplorer(l) },
          { label: '右側をエクスプローラーで表示', icon: 'external', disabled: !e.right, action: () => api.revealInExplorer(r) },
        ];
    app.openMenu(ev.clientX, ev.clientY, [
      { label: both ? '比較を開く' : '開く', icon: 'compare', shortcut: 'Enter', action: () => open(e) },
      { label: '左側をプレビュー', icon: 'book', disabled: !e.left || e.isDir, action: () => open(e, 'left') },
      { label: '右側をプレビュー', icon: 'book', disabled: !e.right || e.isDir, action: () => open(e, 'right') },
      ...reveal,
      ...(oneSidedDir(e) ? [{ label: 'フォルダー内のファイルを表示', icon: 'folder', disabled: isExpanded(e) || tab.loading, action: () => expand([e.relPath]) } as MenuItem] : []),
      { separator: true },
      { label: '相対パスをコピー', icon: 'copy', action: () => navigator.clipboard.writeText(e.relPath) },
      { label: '表示中の一覧を CSV に書き出す…', icon: 'export', action: exportCsv },
    ]);
  }

  function onKey(ev: KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey) return;
    let i = tab.selected;
    switch (ev.key) {
      case 'ArrowDown':
        i++;
        break;
      case 'ArrowUp':
        i--;
        break;
      case 'PageDown':
        i += Math.floor(body.clientHeight / ROW_H);
        break;
      case 'PageUp':
        i -= Math.floor(body.clientHeight / ROW_H);
        break;
      case 'Home':
        i = 0;
        break;
      case 'End':
        i = visible.length - 1;
        break;
      case 'Enter':
        ev.preventDefault();
        open(visible[tab.selected]);
        return;
      default:
        return;
    }
    ev.preventDefault();
    select(Math.max(0, Math.min(visible.length - 1, i)));
  }

  function sortBy(k: SortKey) {
    if (sortKey === k) sortAsc = !sortAsc;
    else {
      sortKey = k;
      sortAsc = true;
    }
  }

  const fmt = (ms?: number) => {
    if (!ms) return '';
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  let ctl: ViewController;
  onMount(() => {
    ctl = {
      next: () => jump(1),
      prev: () => jump(-1),
      first: () => jump('first'),
      last: () => jump('last'),
      current: () => open(visible[tab.selected]),
    };
    app.controllers.set(tab.id, ctl);
  });
  onDestroy(() => {
    if (app.controllers.get(tab.id) === ctl) app.controllers.delete(tab.id);
  });

  const cols: { k: SortKey; label: string }[] = [
    { k: 'name', label: '名前' },
    { k: 'folder', label: 'フォルダー' },
    { k: 'status', label: '比較結果' },
    { k: 'lmod', label: '左の更新日時' },
    { k: 'rmod', label: '右の更新日時' },
    { k: 'ext', label: '拡張子' },
  ];
  // GitLab の一覧には更新日時が無いので列を出さない
  const shownCols = $derived(tab.gitlab ? cols.filter((c) => c.k !== 'lmod' && c.k !== 'rmod') : cols);
  const filters = [
    { k: 'different', label: '相違', cls: 'different' },
    { k: 'leftOnly', label: '左のみ', cls: 'leftOnly' },
    { k: 'rightOnly', label: '右のみ', cls: 'rightOnly' },
    { k: 'identical', label: '同一', cls: 'identical' },
  ] as const;
</script>

<div class="fcv" class:gl={!!tab.gitlab} data-tour="folder-compare">
  {#if tab.gitlab}
    <div class="glbar">
      <span class="gproj" title="GitLab のプロジェクト"><Icon name="branch" size={14} />{tab.gitlab.project}</span>
      <span class="gfield">
        <label for="fc-glpath-{tab.id}">フォルダー</label>
        <input id="fc-glpath-{tab.id}" class="input gpath" spellcheck="false" placeholder="空欄ならリポジトリ全体" title="比べるフォルダー（Enter で比較し直します）" bind:value={glPath} onkeydown={onGlKey} />
      </span>
      <span class="gfield">
        <label for="fc-glleft-{tab.id}" title="左（旧）のブランチ・コミット"><span class="lr">左</span></label>
        <GitLabRefPicker id="fc-glleft-{tab.id}" project={tab.gitlab.project} value={glLeft} fixed={glFixed} demo={!!tab.demo} label="左（旧）のブランチ・コミット" onpick={(r) => pickSide('l', r)} />
        {#if glSha?.l && !isSha(glLeft)}<code class="gsha" title={glSha.l}>{glSha.l.slice(0, 8)}</code>{/if}
      </span>
      <span class="gfield">
        <label for="fc-glright-{tab.id}" title="右（新）のブランチ・コミット"><span class="lr">右</span></label>
        <GitLabRefPicker id="fc-glright-{tab.id}" project={tab.gitlab.project} value={glRight} fixed={glFixed} demo={!!tab.demo} label="右（新）のブランチ・コミット" onpick={(r) => pickSide('r', r)} />
        {#if glSha?.r && !isSha(glRight)}<code class="gsha" title={glSha.r}>{glSha.r.slice(0, 8)}</code>{/if}
      </span>
    </div>
  {/if}
  <div class="bar">
    {#if !tab.gitlab}
      <div class="roots">
        <span class="root" title={tab.left}><span class="lr">左</span>{tab.left}</span>
        <span class="root" title={tab.right}><span class="lr">右</span>{tab.right}</span>
      </div>
    {/if}
    <span class="sp"></span>
    <label class="vh" for="fc-ext-{tab.id}">拡張子</label>
    <select
      id="fc-ext-{tab.id}"
      class="input ext"
      title="比較するファイルの拡張子：{describeExtFilter(ext)}（変えると比較し直します）"
      value={ext.mode}
      onchange={(e) => setExt({ ...ext, mode: (e.currentTarget as HTMLSelectElement).value as ExtMode })}
    >
      <option value="md">Markdown のみ</option>
      <option value="all">すべてのファイル</option>
      <option value="custom">拡張子を指定…</option>
    </select>
    {#if ext.mode === 'custom'}
      <input
        class="input exts"
        class:bad={ext.exts.trim() !== '' && parseExts(ext.exts).length === 0}
        spellcheck="false"
        placeholder="例: md, txt, csv"
        title="比較する拡張子を「md, txt, csv」のように指定し、Enter で比較し直します。空欄ならすべてのファイルを比較します"
        aria-label="比較する拡張子"
        value={ext.exts}
        onchange={(e) => setExt({ ...ext, exts: (e.currentTarget as HTMLInputElement).value })}
        onkeydown={(e) => e.key === 'Enter' && setExt({ ...ext, exts: (e.currentTarget as HTMLInputElement).value })}
      />
    {/if}
    <label class="search" title="ファイル名、またはフォルダーを含む相対パスの一部で絞り込みます。大文字と小文字は区別しません。* は任意の文字列、? は任意の 1 文字です。空白で区切ると、すべてを含むものに絞ります">
      <Icon name="search" size={14} />
      <input
        class="input"
        type="search"
        spellcheck="false"
        placeholder="名前で絞り込み（* ? も可）"
        aria-label="名前で絞り込み"
        value={tab.nameFilter ?? ''}
        oninput={(e) => (tab.nameFilter = (e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape' && tab.nameFilter) {
            tab.nameFilter = '';
            e.stopPropagation();
          }
        }}
      />
    </label>
    {#each filters as f}
      <button class="btn small filt {f.cls}" class:on={tab.show[f.k]} onclick={() => (tab.show[f.k] = !tab.show[f.k])} title="{f.label}の項目を{tab.show[f.k] ? '隠す' : '表示'}">
        <span class="sw"></span>{f.label}
        <span class="n">{tab.result?.summary[f.k] ?? 0}</span>
      </button>
    {/each}
    {#if unexpanded.length > 0}
      <button class="btn small" disabled={tab.loading} title="左右の片方にしかないフォルダー内のファイルを、1 件ずつ順に取得して一覧に追加します" onclick={() => expand(unexpanded)}>
        <Icon name="folder" size={14} class="ic-folder" />すべてのファイルを表示 <span class="n">{unexpanded.length}</span>
      </button>
    {/if}
    <button class="btn small icon" disabled={!tab.result} title="表示中の一覧を CSV に書き出す" onclick={exportCsv}><Icon name="export" size={16} /></button>
    <button class="btn small icon" title="再比較 (F5)" onclick={recompare}><Icon name="refresh" size={16} /></button>
  </div>

  {#if tab.gitlab && tab.loading}
    <div class="lpwrap"><LoadProgress progress={tab.progress ?? null} label={tab.expanding ? 'フォルダー内のファイルを取得しています' : 'GitLab からフォルダーの一覧を取得しています'} oncancel={() => app.cancelFolderCompare(tab.id)} /></div>
  {/if}
  {#if tab.loading && !tab.result}
    {#if !tab.gitlab}<div class="state muted">フォルダーを比較しています…</div>{/if}
  {:else if tab.error}
    <div class="state err"><Icon name="warning" /> {tab.error}</div>
  {:else if tab.result}
    <div class="thead" role="row">
      {#each shownCols as c}
        <button class="th c-{c.k}" role="columnheader" onclick={() => sortBy(c.k)} aria-sort={sortKey === c.k ? (sortAsc ? 'ascending' : 'descending') : 'none'}>
          {c.label}{#if sortKey === c.k}<Icon name={sortAsc ? 'chevronDown' : 'up'} size={12} />{/if}
        </button>
      {/each}
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="tbody" role="grid" tabindex="0" bind:this={body} bind:clientHeight={viewH} onscroll={() => (scrollTop = body.scrollTop)} onkeydown={onKey}>
      {#if visible.length === 0}
        <div class="state muted">
          {tab.result.entries.length === 0 ? (ext.mode === 'all' ? 'ファイルがありません' : `比較対象のファイル（${describeExtFilter(ext)}）がありません`) : tab.nameFilter?.trim() ? '名前に一致する項目はありません' : '表示条件に一致する項目はありません'}
        </div>
      {/if}
      <div class="spacer" style="height:{visible.length * ROW_H}px">
        {#each visible.slice(start, end) as e, k (e.relPath)}
          {@const i = start + k}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            class="tr st-{e.status}"
            role="row"
            tabindex="-1"
            aria-selected={tab.selected === i}
            class:sel={tab.selected === i}
            style="top:{i * ROW_H}px"
            onclick={() => select(i)}
            ondblclick={() => open(e)}
            oncontextmenu={(ev) => menu(ev, i)}
          >
            <span class="td c-name" title={e.relPath}>
              <Icon name={e.isDir ? 'folder' : 'fileMd'} size={16} class={e.isDir ? 'ic-folder' : ''} />
              {e.name}
            </span>
            <span class="td c-folder" title={e.folder}>{e.folder}</span>
            <span class="td c-status" title={e.message ?? (e.isDir && e.status === 'identical' ? '左右でフォルダー内のファイルがすべて同一（ダブルクリックで中を比べる）' : '')}>
              {statusLabel(e)}
              {#if oneSidedDir(e)}
                {#if isExpanded(e)}
                  <span class="muted xs">・ファイル表示済み</span>
                {:else if !unexpanded.includes(e.relPath)}
                  <!-- 外側のフォルダーと一緒に中身が出ている -->
                {:else}
                  <button class="btn xs" disabled={tab.loading} title="このフォルダー内のファイルを一覧に追加します" onclick={(ev) => { ev.stopPropagation(); expand([e.relPath]); }} ondblclick={(ev) => ev.stopPropagation()}>ファイルを表示</button>
                {/if}
              {/if}
            </span>
            {#if !tab.gitlab}
              <span class="td c-lmod">{fmt(e.left?.modified)}</span>
              <span class="td c-rmod">{fmt(e.right?.modified)}</span>
            {/if}
            <span class="td c-ext">{e.ext}</span>
          </div>
        {/each}
      </div>
    </div>
    <div class="foot muted">
      {visible.length} 項目表示 / 全 {tab.result.entries.length} 項目・{tab.result.elapsedMs} ms
      {#if tab.gitlab}
        ・{glSha && glSha.l === glSha.r ? '左右が同じコミットです' : 'ファイルの内容が完全に一致するかで比べます（改行コード・空白の違いも相違）'}
      {/if}
      {#if tab.loading}・再比較中…{/if}
      <span class="sp"></span>
      <span><kbd>Alt</kbd>+<kbd>↓</kbd>/<kbd>↑</kbd> 次/前の相違　<kbd>Enter</kbd> 開く</span>
    </div>
  {/if}
</div>

<style>
  .ext {
    height: 26px;
    font-size: 12px;
    max-width: 140px;
  }
  .exts {
    width: 120px;
    height: 26px;
    font-size: 12px;
  }
  .bad {
    border-color: var(--danger);
  }
  .vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .search {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--fg3);
  }
  .search .input {
    width: 200px;
    height: 26px;
    font-size: 12px;
  }
  .fcv {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg1);
    --cols: minmax(180px, 2fr) minmax(120px, 2fr) minmax(130px, 1.3fr) 150px 150px 70px;
  }
  .fcv.gl {
    --cols: minmax(180px, 2fr) minmax(120px, 2fr) minmax(130px, 1.3fr) 70px;
  }
  .lpwrap {
    padding: 8px 10px 0;
  }
  .glbar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    padding: 6px 10px 0;
    background: var(--bg2);
    font-size: 12px;
    color: var(--fg2);
  }
  .glbar .input {
    height: 26px;
    font-size: 12px;
  }
  .gproj {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-right: 6px;
    font-weight: 600;
  }
  .gfield {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-right: 6px;
  }
  .gfield .lr {
    margin-right: 0;
  }
  .gpath {
    width: 220px;
  }
  .gsha {
    color: var(--fg3);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    /* 幅が狭いとき（コメント欄を開いているなど）はボタンを次の行へ */
    flex-wrap: wrap;
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
  }
  .roots {
    display: flex;
    flex-direction: column;
    min-width: 0;
    font-size: 12px;
  }
  .root {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--fg2);
  }
  .lr {
    display: inline-block;
    width: 18px;
    margin-right: 6px;
    text-align: center;
    font-weight: 700;
    border-radius: 3px;
    background: var(--bg5);
  }
  .sp {
    flex: 1;
  }
  .filt {
    gap: 6px;
    opacity: 0.55;
  }
  .filt.on {
    opacity: 1;
  }
  .sw {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    border: 1px solid var(--stroke1);
  }
  .filt.different .sw {
    background: var(--diff-line);
  }
  .filt.leftOnly .sw,
  .filt.rightOnly .sw {
    background: var(--diff-empty);
  }
  .filt.identical .sw {
    background: var(--bg1);
  }
  .n {
    font-variant-numeric: tabular-nums;
    color: var(--fg3);
  }
  .thead {
    display: grid;
    grid-template-columns: var(--cols);
    border-bottom: 1px solid var(--stroke1);
    background: var(--bg2);
  }
  .th {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-right: 1px solid var(--stroke2);
    background: transparent;
    font-weight: 600;
    font-size: 12px;
    color: var(--fg2);
    text-align: left;
  }
  .th:hover {
    background: var(--bg-hover);
  }
  .tbody {
    position: relative;
    flex: 1;
    overflow: auto;
    outline: none;
  }
  .spacer {
    position: relative;
  }
  .tr {
    position: absolute;
    left: 0;
    right: 0;
    height: 28px;
    display: grid;
    grid-template-columns: var(--cols);
    align-items: center;
    border-bottom: 1px solid var(--stroke3, transparent);
    cursor: default;
  }
  .tr:hover {
    filter: brightness(0.97);
  }
  .tr.st-different {
    background: var(--diff-line);
  }
  .tr.st-leftOnly,
  .tr.st-rightOnly {
    background: var(--diff-empty);
  }
  .tr.st-leftOnly .c-status,
  .tr.st-rightOnly .c-status {
    color: var(--fg2);
  }
  .tr.st-different .c-status {
    color: var(--chg);
    font-weight: 700;
  }
  .tr.st-error .c-status {
    color: var(--danger);
  }
  .tr.sel {
    background: var(--bg-selected);
    box-shadow: inset 3px 0 0 var(--brand);
  }
  .tbody:focus-visible .tr.sel {
    outline: 1px dotted var(--fg2);
    outline-offset: -2px;
  }
  .td {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
  }
  .c-lmod,
  .c-rmod {
    font-variant-numeric: tabular-nums;
    color: var(--fg2);
    font-size: 12px;
  }
  .btn.xs {
    height: 20px;
    padding: 0 6px;
    font-size: 11px;
    min-width: 0;
  }
  .xs {
    font-size: 11px;
  }
  .state {
    padding: 32px;
    text-align: center;
  }
  .err {
    color: var(--danger);
  }
  .foot {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    font-size: 12px;
    border-top: 1px solid var(--stroke2);
    background: var(--bg2);
  }
</style>
