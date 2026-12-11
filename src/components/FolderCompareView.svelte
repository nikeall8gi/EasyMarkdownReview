<script lang="ts">
  /**
   * フォルダ比較（WinMerge のフォルダ比較ウィンドウに相当）。
   * Alt+↓/↑ で次/前の差異へ、Enter・ダブルクリックでファイル比較を開く（フォルダは同じタブのまま中へ入る。Backspace で上へ）。
   * GitLab の 2 つの版のフォルダも同じ画面で比べる（tab.gitlab。更新日時は無く、中身は blob の ID で比べる）。
   */
  import { collator } from '../lib/bulk';
  import { onMount, onDestroy, untrack } from 'svelte';
  import { api } from '../lib/api';
  import { app, type FolderTab, type MenuItem, type ViewController } from '../lib/state/app.svelte';
  import type { EntryStatus, FolderEntry } from '../lib/types';
  import { describeExtFilter, folderExtOptions, parseExts, pathMatcher, type ExtFilter, type ExtMode } from '../lib/fileFilter';
  import { gitlabJoin, rootSha } from '../lib/gitlabFolder';
  import { folderCompareCsv, folderCsvFileName, statusLabel } from '../lib/folderCsv';
  import { ColResize } from '../lib/colResize.svelte';
  import Icon from './Icon.svelte';
  import GitLabRefPicker from './GitLabRefPicker.svelte';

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
    // 名前の絞り込み：ファイル名、またはフォルダを含む相対パスに一致するもの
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
    // フォルダ順のときは、階層に並べるところで並べ替える
    if (sortKey === 'folder') return list;
    const dir = sortAsc ? 1 : -1;
    const key = (e: FolderEntry): string | number => {
      switch (sortKey) {
        case 'name':
          return e.name.toLowerCase();
        case 'status':
          return STATUS_ORDER[e.status];
        case 'lmod':
          return e.left?.modified ?? 0;
        case 'rmod':
          return e.right?.modified ?? 0;
        case 'ext':
          return e.ext.toLowerCase();
        default:
          return '';
      }
    };
    return list
      .map((e) => ({ e, k: key(e) }))
      .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0) * dir || collator.compare(a.e.relPath, b.e.relPath))
      .map((x) => x.e);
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

  // ---- フォルダの階層（フォルダ順のとき）：フォルダの行を見出しにして、中身を字下げする。▸ で閉じられる
  interface Row {
    e: FolderEntry;
    depth: number;
    /** 一覧に行の無いフォルダ（左右の両方にあるフォルダ）を見出しとして足した行 */
    synth: boolean;
    /** 中に表示する項目がある（▸ で開閉できる） */
    kids: boolean;
  }
  let collapsed = $state<string[]>([]);
  const tree = $derived(sortKey === 'folder');
  const rows = $derived.by((): Row[] => {
    if (!tree) return visible.map((e) => ({ e, depth: 0, synth: false, kids: false }));
    interface Node {
      path: string;
      name: string;
      entry?: FolderEntry;
      dirs: Map<string, Node>;
      files: FolderEntry[];
    }
    const root: Node = { path: '', name: '', dirs: new Map(), files: [] };
    const nodeOf = (path: string): Node => {
      let n = root;
      if (!path) return n;
      for (const seg of path.split('/')) {
        let c = n.dirs.get(seg);
        if (!c) {
          c = { path: n.path ? `${n.path}/${seg}` : seg, name: seg, dirs: new Map(), files: [] };
          n.dirs.set(seg, c);
        }
        n = c;
      }
      return n;
    };
    for (const e of visible) {
      if (e.isDir) nodeOf(e.relPath).entry = e;
      else nodeOf(e.folder).files.push(e);
    }
    const dir = sortAsc ? 1 : -1;
    const sorted = <T extends { name: string }>(list: Iterable<T>): T[] =>
      Array.from(list, (x) => ({ x, k: x.name.toLowerCase() }))
        .sort((a, b) => collator.compare(a.k, b.k) * dir)
        .map((v) => v.x);
    /** 見出しの行の比較結果：中に差異・片側のみ・エラーがあれば「差異」、すべて同一なら「同一」 */
    const same = new Map<Node, boolean>();
    const isSame = (n: Node): boolean => {
      let v = same.get(n);
      if (v === undefined) {
        v = n.files.every((e) => e.status === 'identical') && (!n.entry || n.entry.status === 'identical') && [...n.dirs.values()].every(isSame);
        same.set(n, v);
      }
      return v;
    };
    const statusOf = (n: Node): EntryStatus => (isSame(n) ? 'identical' : 'different');
    const out: Row[] = [];
    const walk = (n: Node, depth: number) => {
      for (const d of sorted(n.dirs.values())) {
        const has = d.dirs.size > 0 || d.files.length > 0;
        const e: FolderEntry = d.entry ?? { relPath: d.path, name: d.name, folder: n.path, ext: '', isDir: true, status: statusOf(d), left: null, right: null, message: null };
        out.push({ e, depth, synth: !d.entry, kids: has });
        if (has && !collapsed.includes(d.path)) walk(d, depth + 1);
      }
      for (const f of sorted(n.files)) out.push({ e: f, depth, synth: false, kids: false });
    };
    walk(root, 0);
    return out;
  });
  function toggleDir(r: Row) {
    if (!r.kids) return;
    collapsed = collapsed.includes(r.e.relPath) ? collapsed.filter((p) => p !== r.e.relPath) : [...collapsed, r.e.relPath];
  }

  const diffIdx = $derived(rows.map((r, i) => (!r.synth && r.e.status !== 'identical' ? i : -1)).filter((i) => i >= 0));
  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW_H) - 10));
  const end = $derived(Math.min(rows.length, Math.ceil((scrollTop + viewH) / ROW_H) + 10));

  // ---- 親フォルダへ戻る・下のフォルダへ入る（同じタブのまま比べ直す）
  const canUp = $derived(app.folderCanGoUp(tab));
  async function move(rel: string | null) {
    const from = rel === null ? (tab.gitlab ? tab.gitlab.path : tab.left).split(/[\\/]/).pop() ?? '' : '';
    collapsed = [];
    if (body) body.scrollTop = 0;
    await app.moveFolderCompare(tab.id, rel);
    if (tab.gitlab) {
      glPath = tab.gitlab.path;
      glRightPath = tab.gitlab.rightPath ?? '';
    }
    // 上へ戻ったら、いま出てきたフォルダを選ぶ
    if (from) {
      const i = rows.findIndex((r) => r.e.isDir && r.e.relPath === from);
      if (i >= 0) select(i);
    }
  }

  $effect(() => {
    tab.diffCount = diffIdx.length;
    tab.diffIndex = diffIdx.indexOf(tab.selected);
  });

  const full = (root: string, rel: string) => (tab.gitlab ? gitlabJoin(root, rel) : root.replace(/[\\/]+$/, '') + '\\' + rel.replace(/\//g, '\\'));

  // ---- GitLab の版どうしの比較：フォルダと左右の版は画面で変えて比べ直せる
  const glSha = $derived(tab.gitlab && tab.result ? { l: rootSha(tab.result.leftRoot), r: rootSha(tab.result.rightRoot) } : null);
  // 入力中の値（Enter・再比較で確定）。画面はタブごとに作り直すので、開いたときの条件から始める
  const g0 = untrack(() => tab.gitlab);
  let glPath = $state(g0?.path ?? '');
  /** 左右個別指定で、右は別のフォルダを比べているか（左右のフォルダ欄を分ける） */
  const glSep = g0?.rightPath !== undefined;
  let glRightPath = $state(g0?.rightPath ?? '');
  let glLeft = $state(g0?.leftRef ?? '');
  let glRight = $state(g0?.rightRef ?? '');
  function recompare() {
    const g = tab.gitlab;
    if (g) {
      const trim = (p: string) => p.trim().replace(/^\/+|\/+$/g, '');
      const next = { path: trim(glPath), leftRef: glLeft.trim(), rightRef: glRight.trim(), ...(glSep ? { rightPath: trim(glRightPath) } : {}) };
      glPath = next.path;
      if (glSep) glRightPath = next.rightPath!;
      if (next.path !== g.path || next.leftRef !== g.leftRef || next.rightRef !== g.rightRef || (glSep && next.rightPath !== g.rightPath)) {
        // フォルダを入力し直したら、［親フォルダ］で戻れるのはそのフォルダまで
        if (glSep && (next.path !== g.path || next.rightPath !== g.rightPath)) g.top = { path: next.path, rightPath: next.rightPath! };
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
  // ---- GitLab：左右の片方にしかないフォルダの中身は、押したときだけ取得して一覧に足す
  const oneSidedDir = (e: FolderEntry) => !!tab.gitlab && e.isDir && (e.status === 'leftOnly' || e.status === 'rightOnly');
  const isExpanded = (e: FolderEntry) => (tab.expanded ?? []).includes(e.relPath);
  /** まだ中身を出していない片側のみのフォルダ（いちばん外側だけ。中のフォルダは外側と一緒に出る） */
  const unexpanded = $derived.by(() => {
    void tab.version;
    const r = tab.result;
    if (!tab.gitlab || !r) return [] as string[];
    const done = tab.expanded ?? [];
    return r.entries.filter((e) => oneSidedDir(e) && !done.some((d) => e.relPath === d || e.relPath.startsWith(`${d}/`))).map((e) => e.relPath);
  });
  async function expand(rels: string[]) {
    if (rels.length > 1 && !(await app.confirm(`${rels.length} フォルダのファイルを取得しますか？`, '左右の片方にしかないフォルダを、1 件ずつ順に取得します（途中で中止できます）', '取得'))) return;
    app.expandGitLabFolders(tab.id, rels);
  }

  /** 表示中の行（絞り込み・並べ替えのまま）を CSV に書き出す。保存先はダイアログで選ぶ */
  async function exportCsv() {
    // フォルダの見出しに足した行は書き出さない
    const list = rows.filter((r) => !r.synth).map((r) => r.e);
    if (list.length === 0) return app.toast('書き出す項目がありません', 'info', 1500);
    const g = tab.gitlab;
    const name = folderCsvFileName(g && glSha ? { project: g.project, left: glSha.l, right: glSha.r } : null);
    try {
      const saved = await api.exportCsv(name, folderCompareCsv(list));
      if (saved) app.toast(`書き出しました（${list.length} 件）: ${saved}`, 'success', 5000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }

  /** 表示中のファイル（絞り込み・☑ のまま）の差分を patch で書き出す。手元のフォルダだけ */
  function exportPatch() {
    app.exportFolderPatch(tab, rows.filter((r) => !r.synth).map((r) => r.e));
  }

  function select(i: number) {
    if (i < 0 || i >= rows.length) return;
    tab.selected = i;
    const top = i * ROW_H;
    if (!body) return;
    if (top < body.scrollTop) body.scrollTop = top;
    else if (top + ROW_H > body.scrollTop + body.clientHeight) body.scrollTop = top + ROW_H - body.clientHeight;
  }

  function jump(dir: 1 | -1 | 'first' | 'last') {
    if (diffIdx.length === 0) return app.toast('差異はありません', 'info', 1500);
    let i: number | undefined;
    if (dir === 'first') i = diffIdx[0];
    else if (dir === 'last') i = diffIdx[diffIdx.length - 1];
    else if (dir === 1) i = diffIdx.find((x) => x > tab.selected);
    else i = [...diffIdx].reverse().find((x) => x < tab.selected);
    if (i === undefined) return app.toast(dir === 1 ? '最後の差異です' : '最初の差異です', 'info', 1200);
    select(i);
    body?.focus();
  }

  async function open(e: FolderEntry | undefined, as?: 'left' | 'right') {
    if (!e || !tab.result) return;
    if (tab.demo) return app.toast('ツアー用のサンプルです（GitLab とは通信しません）', 'info', 2500);
    const l = full(tab.result.leftRoot, e.relPath);
    const r = full(tab.result.rightRoot, e.relPath);
    if (e.isDir) {
      // フォルダは同じタブのまま中へ入る（手元の片側のみのフォルダはエクスプローラーで表示）
      if (!tab.gitlab && (e.status === 'leftOnly' || e.status === 'rightOnly')) api.revealInExplorer(e.status === 'leftOnly' ? l : r);
      else move(e.relPath);
      return;
    }
    if (as === 'left' || e.status === 'leftOnly') return app.openPreview(l);
    if (as === 'right' || e.status === 'rightOnly') return app.openPreview(r);
    return app.openCompare(l, r);
  }

  function menu(ev: MouseEvent, i: number) {
    ev.preventDefault();
    select(i);
    const r0 = rows[i];
    const e = r0?.e;
    if (!e || !tab.result) return;
    const l = full(tab.result.leftRoot, e.relPath);
    const r = full(tab.result.rightRoot, e.relPath);
    const both = (e.left && e.right) || r0.synth;
    // GitLab の版はエクスプローラーで表示できない
    const reveal: MenuItem[] = tab.gitlab
      ? []
      : [
          { separator: true },
          { label: '左側をエクスプローラーで表示', icon: 'external', disabled: !e.left, action: () => api.revealInExplorer(l) },
          { label: '右側をエクスプローラーで表示', icon: 'external', disabled: !e.right, action: () => api.revealInExplorer(r) },
        ];
    app.openMenu(ev.clientX, ev.clientY, [
      { label: e.isDir ? 'フォルダに入る' : both ? '比較を開く' : '開く', icon: e.isDir ? 'folder' : 'compare', shortcut: 'Enter', action: () => open(e) },
      ...(canUp ? [{ label: '親フォルダへ', icon: 'up', shortcut: 'Backspace', action: () => move(null) } as MenuItem] : []),
      { label: '左側をプレビュー', icon: 'book', disabled: !e.left || e.isDir, action: () => open(e, 'left') },
      { label: '右側をプレビュー', icon: 'book', disabled: !e.right || e.isDir, action: () => open(e, 'right') },
      ...reveal,
      ...(oneSidedDir(e) ? [{ label: 'フォルダ内のファイルを表示', icon: 'folder', disabled: isExpanded(e) || tab.loading, action: () => expand([e.relPath]) } as MenuItem] : []),
      { separator: true },
      { label: '相対パスをコピー', icon: 'copy', action: () => navigator.clipboard.writeText(e.relPath) },
      { label: '表示中の一覧を CSV に書き出す…', icon: 'export', action: exportCsv },
      ...(tab.gitlab ? [] : [{ label: '表示中のファイルの差分を patch で書き出す…', icon: 'export', action: exportPatch } as MenuItem]),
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
        i = rows.length - 1;
        break;
      case 'Enter':
        ev.preventDefault();
        open(rows[tab.selected]?.e);
        return;
      case 'Backspace':
        ev.preventDefault();
        move(null);
        return;
      case 'ArrowLeft':
      case 'ArrowRight': {
        // フォルダの行：← で閉じる・→ で開く
        const r = rows[tab.selected];
        if (r?.kids && collapsed.includes(r.e.relPath) === (ev.key === 'ArrowRight')) {
          ev.preventDefault();
          toggleDir(r);
        }
        return;
      }
      default:
        return;
    }
    ev.preventDefault();
    select(Math.max(0, Math.min(rows.length - 1, i)));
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
      current: () => open(rows[tab.selected]?.e),
      exportPatch,
    };
    app.controllers.set(tab.id, ctl);
  });
  onDestroy(() => {
    if (app.controllers.get(tab.id) === ctl) app.controllers.delete(tab.id);
  });

  /** 列（def：既定の幅、min：最小の幅 px）。幅は見出しの右端のドラッグで変え、設定 colWidths に「folder.列」で保存する */
  const cols: { k: SortKey; label: string; def: string; min: number }[] = [
    { k: 'name', label: '名前', def: 'minmax(180px, 2fr)', min: 180 },
    { k: 'folder', label: 'フォルダ', def: 'minmax(120px, 2fr)', min: 120 },
    { k: 'status', label: '比較結果', def: 'minmax(130px, 1.3fr)', min: 130 },
    { k: 'lmod', label: '左の更新日時', def: '150px', min: 150 },
    { k: 'rmod', label: '右の更新日時', def: '150px', min: 150 },
    { k: 'ext', label: '拡張子', def: '70px', min: 70 },
  ];
  const cr = new ColResize(() => app.settings.colWidths, (v) => app.update('colWidths', v));
  const ckey = (k: SortKey) => `folder.${k}`;
  // GitLab の一覧には更新日時が無いので列を出さない
  const shownCols = $derived(tab.gitlab ? cols.filter((c) => c.k !== 'lmod' && c.k !== 'rmod') : cols);
  const colsTpl = $derived(shownCols.map((c) => (cr.has(ckey(c.k)) ? `${cr.w(ckey(c.k), c.min)}px` : c.def)).join(' '));
  /** 表の最小の幅（これより狭い画面では横にスクロールする） */
  const minW = $derived(shownCols.reduce((a, c) => a + (cr.has(ckey(c.k)) ? cr.w(ckey(c.k), c.min) : c.min), 0));
  let head = $state<HTMLDivElement>();
  function startCol(e: PointerEvent, k: SortKey) {
    const th = (e.currentTarget as HTMLElement).parentElement;
    if (th) cr.start(e, ckey(k), th.getBoundingClientRect().width);
  }
  const filters = [
    { k: 'different', label: '差異', cls: 'different' },
    { k: 'leftOnly', label: '左のみ', cls: 'leftOnly' },
    { k: 'rightOnly', label: '右のみ', cls: 'rightOnly' },
    { k: 'identical', label: '同一', cls: 'identical' },
  ] as const;
</script>

<div class="fcv" class:gl={!!tab.gitlab} data-tour="folder-compare" style="--cols:{colsTpl};--minw:{minW}px">
  {#if tab.gitlab}
    <div class="glbar">
      <span class="gproj" title="GitLab のプロジェクト"><Icon name="branch" size={14} />{tab.gitlab.project}</span>
      {#if !glSep}
        <span class="gfield">
          <label for="fc-glpath-{tab.id}">フォルダ</label>
          <input id="fc-glpath-{tab.id}" class="input gpath" spellcheck="false" placeholder="空欄ならリポジトリ全体" title="比べるフォルダ（Enter で比較し直します）" bind:value={glPath} onkeydown={onGlKey} />
        </span>
      {/if}
      <span class="gfield">
        <label for="fc-glleft-{tab.id}" title="左（旧）のブランチ・コミット"><span class="lr">左</span></label>
        <GitLabRefPicker id="fc-glleft-{tab.id}" project={tab.gitlab.project} value={glLeft} fixed={glFixed} demo={!!tab.demo} label="左（旧）のブランチ・コミット" onpick={(r) => pickSide('l', r)} />
        {#if glSha?.l && !isSha(glLeft)}<code class="gsha" title={glSha.l}>{glSha.l.slice(0, 8)}</code>{/if}
        {#if glSep}<input id="fc-glpath-{tab.id}" class="input gpath" spellcheck="false" placeholder="空欄ならリポジトリ全体" aria-label="左（旧）のフォルダ" title="左（旧）のフォルダ（Enter で比較し直します）" bind:value={glPath} onkeydown={onGlKey} />{/if}
      </span>
      <span class="gfield">
        <label for="fc-glright-{tab.id}" title="右（新）のブランチ・コミット"><span class="lr">右</span></label>
        <GitLabRefPicker id="fc-glright-{tab.id}" project={tab.gitlab.project} value={glRight} fixed={glFixed} demo={!!tab.demo} label="右（新）のブランチ・コミット" onpick={(r) => pickSide('r', r)} />
        {#if glSha?.r && !isSha(glRight)}<code class="gsha" title={glSha.r}>{glSha.r.slice(0, 8)}</code>{/if}
        {#if glSep}<input id="fc-glrpath-{tab.id}" class="input gpath" spellcheck="false" placeholder="空欄ならリポジトリ全体" aria-label="右（新）のフォルダ" title="右（新）のフォルダ（Enter で比較し直します）" bind:value={glRightPath} onkeydown={onGlKey} />{/if}
      </span>
    </div>
  {/if}
  <div class="bar">
    <button class="btn small" disabled={!canUp || tab.loading} title={canUp ? "親フォルダへ (Backspace)" : glSep ? "左右個別指定で選んだフォルダより上には戻れません" : "ルートフォルダのため、これより上には戻れません"} onclick={() => move(null)}><Icon name="up" size={14} />親フォルダ</button>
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
    <label class="search" title="ファイル名、またはフォルダを含む相対パスの一部で絞り込みます。大文字と小文字は区別しません。* は任意の文字列、? は任意の 1 文字です。空白で区切ると、すべてを含むものに絞ります">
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
    <span class="filts" role="group" aria-label="表示する項目">
      {#each filters as f}
        <label class="filt {f.cls}" class:on={tab.show[f.k]} title="チェックした項目だけを表示">
          <input type="checkbox" checked={tab.show[f.k]} onchange={(e) => (tab.show[f.k] = e.currentTarget.checked)} />
          <span class="sw"></span>{f.label}
          <span class="n">{tab.result?.summary[f.k] ?? 0}</span>
        </label>
      {/each}
    </span>
    {#if unexpanded.length > 0}
      <button class="btn small" disabled={tab.loading} title="左右の片方にしかないフォルダ内のファイルを、1 件ずつ順に取得して一覧に追加します" onclick={() => expand(unexpanded)}>
        <Icon name="folder" size={14} class="ic-folder" />すべてのファイルを表示 <span class="n">{unexpanded.length}</span>
      </button>
    {/if}
    <button class="btn small icon" disabled={!tab.result} title="表示中の一覧を CSV に書き出す" onclick={exportCsv}><Icon name="export" size={16} /></button>
    <button class="btn small icon" title="再比較 (F5)" onclick={recompare}><Icon name="refresh" size={16} /></button>
  </div>

  {#if tab.loading && !tab.result}
    <div class="state muted">{tab.gitlab ? 'GitLab からフォルダの一覧を取得しています…' : 'フォルダを比較しています…'}</div>
  {:else if tab.error}
    <div class="state err"><Icon name="warning" /> {tab.error}</div>
  {:else if tab.result}
    <div class="thead" role="row" bind:this={head}>
      {#each shownCols as c}
        <button class="th c-{c.k}" role="columnheader" onclick={() => sortBy(c.k)} aria-sort={sortKey === c.k ? (sortAsc ? 'ascending' : 'descending') : 'none'}>
          {c.label}{#if sortKey === c.k}<Icon name={sortAsc ? 'chevronDown' : 'up'} size={12} />{/if}
          <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
          <span class="colgrip" class:active={cr.live?.key === ckey(c.k)} title="ドラッグで列の幅を変更（ダブルクリックで元に戻す）" onpointerdown={(e) => startCol(e, c.k)} onclick={(e) => e.stopPropagation()} ondblclick={(e) => (e.stopPropagation(), cr.reset(ckey(c.k)))}></span>
        </button>
      {/each}
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="tbody" role="grid" tabindex="0" bind:this={body} bind:clientHeight={viewH} onscroll={() => ((scrollTop = body.scrollTop), head && (head.scrollLeft = body.scrollLeft))} onkeydown={onKey}>
      {#if rows.length === 0}
        <div class="state muted">
          {tab.result.entries.length === 0 ? (ext.mode === 'all' ? 'ファイルがありません' : `比較対象のファイル（${describeExtFilter(ext)}）がありません`) : tab.nameFilter?.trim() ? '名前に一致する項目はありません' : '表示条件に一致する項目はありません'}
        </div>
      {/if}
      <div class="spacer" style="height:{rows.length * ROW_H}px">
        {#each rows.slice(start, end) as row, k (row.e.relPath + (row.synth ? '/' : ''))}
          {@const i = start + k}
          {@const e = row.e}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            class="tr st-{row.synth ? 'dir' : e.status}"
            role="row"
            tabindex="-1"
            aria-selected={tab.selected === i}
            class:sel={tab.selected === i}
            style="top:{i * ROW_H}px"
            onclick={() => select(i)}
            ondblclick={() => open(e)}
            oncontextmenu={(ev) => menu(ev, i)}
          >
            <span class="td c-name" title={e.relPath} style:padding-left="{10 + row.depth * 18}px">
              {#if tree}
                {#if row.kids}
                  <button class="tw" aria-label={collapsed.includes(e.relPath) ? '開く' : '閉じる'} onclick={(ev) => { ev.stopPropagation(); toggleDir(row); }} ondblclick={(ev) => ev.stopPropagation()}><Icon name={collapsed.includes(e.relPath) ? 'chevronRight' : 'chevronDown'} size={12} /></button>
                {:else}
                  <span class="tw"></span>
                {/if}
              {/if}
              <Icon name={e.isDir ? 'folder' : 'fileMd'} size={16} class={e.isDir ? 'ic-folder' : ''} />
              {e.name}
            </span>
            <span class="td c-folder" title={e.folder}>{e.folder}</span>
            <span class="td c-status" title={row.synth ? 'ダブルクリックでフォルダに入る' : e.message ?? (e.isDir && e.status === 'identical' ? '左右でフォルダ内のファイルがすべて同一（ダブルクリックで中を比べる）' : '')}>
              {#if row.synth}<span class="muted">{e.status === 'identical' ? 'すべて同一' : '差異あり'}</span>{:else}{statusLabel(e)}{/if}
              {#if oneSidedDir(e)}
                {#if isExpanded(e)}
                  <span class="muted xs">・ファイル表示済み</span>
                {:else if !unexpanded.includes(e.relPath)}
                  <!-- 外側のフォルダと一緒に中身が出ている -->
                {:else}
                  <button class="btn xs" disabled={tab.loading} title="このフォルダ内のファイルを一覧に追加します" onclick={(ev) => { ev.stopPropagation(); expand([e.relPath]); }} ondblclick={(ev) => ev.stopPropagation()}>ファイルを表示</button>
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
        ・{glSha && glSha.l === glSha.r ? '左右が同じコミットです' : 'ファイルの内容が完全に一致するかで比べます（改行コード・空白の違いも差異）'}
      {/if}
      {#if tab.loading}・再比較中…{/if}
      <span class="sp"></span>
      <span><kbd>Alt</kbd>+<kbd>↓</kbd>/<kbd>↑</kbd> 次/前の差異　<kbd>Enter</kbd> 開く　<kbd>Backspace</kbd> 親フォルダ</span>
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
  .filts {
    display: inline-flex;
    gap: 2px;
  }
  .filt {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--stroke2);
    border-radius: 4px;
    font-size: 12px;
    color: var(--fg3);
    cursor: pointer;
    user-select: none;
  }
  .filt input {
    margin: 0;
  }
  .filt.on {
    color: var(--fg1);
    border-color: var(--stroke1);
    background: var(--bg1);
  }
  .filt:hover {
    background: var(--bg-hover);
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
    overflow: hidden;
    border-bottom: 1px solid var(--stroke1);
    background: var(--bg2);
  }
  .th {
    display: flex;
    position: relative;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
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
    min-width: var(--minw, 0);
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
  .tw {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    flex: none;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--fg3);
  }
  button.tw:hover {
    color: var(--fg1);
  }
  .tr.st-dir .c-name {
    font-weight: 600;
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
