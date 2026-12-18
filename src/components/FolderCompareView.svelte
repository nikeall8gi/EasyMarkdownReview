<script lang="ts">
  /**
   * フォルダ比較（WinMerge のフォルダ比較ウィンドウに相当）。
   * Alt+↓/↑ で次/前の差異へ、Enter・ダブルクリックでファイル比較を開く（フォルダは開閉。Backspace で上へ）。
   * GitLab の 2 つの版のフォルダも同じ画面で比べる（tab.gitlab。更新日時は無く、中身は blob の ID で比べる）。
   */
  import { collator } from '../lib/bulk';
  import { onMount, onDestroy, untrack } from 'svelte';
  import { api } from '../lib/api';
  import { app, type FolderTab, type MenuItem, type ViewController, type ViewMenuItem } from '../lib/state/app.svelte';
  import type { EntryStatus, FolderEntry } from '../lib/types';
  import { describeExtFilter, folderExtOptions, parseExts, pathMatcher, type ExtFilter, type ExtMode } from '../lib/fileFilter';
  import { gitlabJoin, rootSha } from '../lib/gitlabFolder';
  import { folderCompareCsv, folderCsvFileName, statusLabel } from '../lib/folderCsv';
  import { ColResize } from '../lib/colResize.svelte';
  import Icon from './Icon.svelte';
  import StatusMark from './StatusMark.svelte';
  import GitLabRefPicker from './GitLabRefPicker.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { tab }: { tab: FolderTab } = $props();

  const ROW_H = 28;
  type SortKey = 'no' | 'name' | 'folder' | 'status' | 'lmod' | 'rmod' | 'ext';
  let sortKey = $state<SortKey>('name');
  let sortAsc = $state(true);
  let scrollTop = $state(0);
  let viewH = $state(500);
  let body = $state<HTMLDivElement>(null!);

  const STATUS_ORDER: Record<EntryStatus, number> = { different: 0, leftOnly: 1, rightOnly: 2, error: 3, identical: 4 };

  /** ツリー表示・空フォルダの表示（設定に覚える） */
  const view = $derived(app.settings.folderView);
  const setView = (v: Partial<typeof view>) => app.update('folderView', { ...view, ...v });

  const emptyDirs = $derived(new Set((view.empty && tab.result?.empty ? tab.result.empty : []).map((e) => e.relPath)));
  const entries = $derived.by((): FolderEntry[] => {
    const r = tab.result;
    if (!r) return [];
    return view.empty && r.empty?.length ? r.entries.concat(r.empty) : r.entries;
  });
  const visible = $derived.by((): FolderEntry[] => {
    const f = tab.show;
    // 名前の絞り込み：ファイル名、またはフォルダを含む相対パスに一致するもの
    const m = pathMatcher(tab.nameFilter ?? '');
    const list = entries.filter((e) => (!m || m(e.name, e.relPath)) && (e.status === 'error' || f[e.status]));
    // ツリー表示では、階層に並べるところで並べ替える
    return view.tree ? list : sorted(list);
  });
  /** 番号：表示条件で絞り込んだ一覧（比べた結果の並び）の通し番号。並べ替えても変わらず、CSV も同じ番号 */
  const nums = $derived.by(() => {
    const f = tab.show;
    const m = pathMatcher(tab.nameFilter ?? '');
    const map = new Map<FolderEntry, number>();
    let n = 0;
    for (const e of entries) if ((!m || m(e.name, e.relPath)) && (e.status === 'error' || f[e.status])) map.set(e, ++n);
    return map;
  });
  $effect(() => {
    tab.shown = visible.length;
  });

  /** 見出しで選んだ列で並べる（同じなら名前の順） */
  function sorted(list: FolderEntry[]): FolderEntry[] {
    if (list.length < 2) return list;
    const dir = sortAsc ? 1 : -1;
    const no = nums;
    const key = (e: FolderEntry): string | number => {
      switch (sortKey) {
        case 'no':
          return no.get(e) ?? 0;
        case 'status':
          return STATUS_ORDER[e.status];
        case 'lmod':
          return e.left?.modified ?? 0;
        case 'rmod':
          return e.right?.modified ?? 0;
        case 'ext':
          return e.ext.toLowerCase();
        default:
          return 0;
      }
    };
    const byName = sortKey === 'name';
    const byFolder = sortKey === 'folder';
    return list
      .map((e) => ({ e, k: key(e), n: e.name.toLowerCase(), f: byFolder ? e.folder.toLowerCase() : '' }))
      .sort((a, b) => {
        if (byFolder) return collator.compare(a.f, b.f) * dir || collator.compare(a.n, b.n);
        if (byName) return collator.compare(a.n, b.n) * dir || collator.compare(a.e.relPath, b.e.relPath);
        return (a.k < b.k ? -1 : a.k > b.k ? 1 : 0) * dir || collator.compare(a.n, b.n) || collator.compare(a.e.relPath, b.e.relPath);
      })
      .map((x) => x.e);
  }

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
    foundClosed = [];
    tab.selected = 0;
    if (body) body.scrollTop = 0;
  });

  // ---- フォルダの階層（ツリー表示）：フォルダの行を見出しにして、中身を字下げする。▸ で閉じられる
  interface Row {
    e: FolderEntry;
    depth: number;
    /** 一覧に行の無いフォルダ（左右の両方にあるフォルダ）を見出しとして足した行 */
    synth: boolean;
    /** 中に表示する項目がある（▸ で開閉できる） */
    kids: boolean;
    /** 片側のみ・すべて同一のフォルダの中の、表示するファイルの数 */
    files?: number;
  }
  /** 閉じているフォルダ（相対パス） */
  let collapsed = $state.raw<string[]>([]);
  /** 片側のみのフォルダ（相対パス → どちら側か） */
  const sideOf = $derived(new Map((tab.result?.entries ?? []).filter((e) => e.isDir && (e.status === 'leftOnly' || e.status === 'rightOnly')).map((e) => [e.relPath, e.status])));
  // 比べ直したら、階層を全部開く。GitLab で左右の中身がすべて同じフォルダだけは、閉じて 1 行にする
  $effect.pre(() => {
    const r = tab.result;
    untrack(() => (collapsed = tab.gitlab && r ? r.entries.filter((e) => e.isDir && e.status === 'identical').map((e) => e.relPath) : []));
  });
  // 名前で絞り込んでいる間は、閉じたフォルダの中も出す（絞り込み中に閉じた分だけ閉じる）
  const finding = $derived(!!tab.nameFilter?.trim());
  let foundClosed = $state.raw<string[]>([]);
  const closed = $derived(new Set(finding ? foundClosed : collapsed));
  function setClosed(list: string[]) {
    if (finding) foundClosed = list;
    else collapsed = list;
  }
  interface Node {
    path: string;
    name: string;
    entry?: FolderEntry;
    dirs: Map<string, Node>;
    /** 並べ替えたサブフォルダ */
    list: Node[];
    files: FolderEntry[];
    /** 見出しの行の比較結果 */
    status: EntryStatus;
    /** 中のファイルの数 */
    count: number;
  }
  const newNode = (path: string, name: string): Node => ({ path, name, dirs: new Map(), list: [], files: [], status: 'identical', count: 0 });
  /** 中に差異のあるフォルダ。［表示］や名前の絞り込みで隠した項目も数える（隠しただけで「同一」に見えないように） */
  const changed = $derived.by(() => {
    const out = new Set<string>();
    for (const e of tab.result?.entries ?? []) {
      if (e.status === 'identical') continue;
      let p = e.isDir ? e.relPath : e.folder;
      while (p && !out.has(p)) {
        out.add(p);
        p = p.slice(0, Math.max(0, p.lastIndexOf('/')));
      }
    }
    return out;
  });
  /** 階層（並べ替え済み）。開閉では作り直さない */
  const root = $derived.by((): Node | null => {
    if (!view.tree) return null;
    const top = newNode('', '');
    const nodes = new Map<string, Node>([['', top]]);
    const nodeOf = (path: string): Node => {
      let n = nodes.get(path);
      if (!n) {
        const i = path.lastIndexOf('/');
        const up = nodeOf(i < 0 ? '' : path.slice(0, i));
        n = newNode(path, path.slice(i + 1));
        up.dirs.set(n.name, n);
        nodes.set(path, n);
      }
      return n;
    };
    for (const e of visible) {
      if (e.isDir) nodeOf(e.relPath).entry = e;
      else nodeOf(e.folder).files.push(e);
    }
    const dir = sortAsc ? 1 : -1;
    const finish = (n: Node, side: EntryStatus | null) => {
      // 片側のみのフォルダの中なら、その側
      const own = side ?? sideOf.get(n.path) ?? null;
      n.count = n.files.length;
      for (const d of n.dirs.values()) {
        finish(d, own);
        n.count += d.count;
      }
      n.status = own ?? (changed.has(n.path) ? 'different' : 'identical');
      n.list = [...n.dirs.values()].sort((a, b) => (sortKey === 'status' ? (STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) * dir : 0) || collator.compare(a.name.toLowerCase(), b.name.toLowerCase()) * (sortKey === 'name' || sortKey === 'folder' ? dir : 1));
      n.files = sorted(n.files);
    };
    finish(top, null);
    return top;
  });
  /** 中に何か入っているフォルダすべて */
  function eachDir(f: (n: Node) => void, n: Node | null = root) {
    for (const d of n?.list ?? []) {
      if (d.list.length || d.files.length) f(d);
      eachDir(f, d);
    }
  }
  /** サブフォルダの開閉。all＝すべて開く、none＝すべて閉じる、different・identical＝そのフォルダだけ開く */
  function fold(what: 'all' | 'none' | 'different' | 'identical') {
    const out: string[] = [];
    // 同一のフォルダを中に含むか（含むなら、そこまで開かないと見えない）
    const holds = (n: Node): boolean => n.status === 'identical' || n.list.some(holds);
    if (what !== 'all')
      eachDir((n) => {
        if (what === 'none' || (what === 'different' ? n.status === 'identical' : !holds(n))) out.push(n.path);
      });
    setClosed(out);
    tab.selected = 0;
    if (body) body.scrollTop = 0;
  }
  const rows = $derived(buildRows(closed));
  function buildRows(closed: Set<string>): Row[] {
    if (!root) return visible.map((e) => ({ e, depth: 0, synth: false, kids: false }));
    const out: Row[] = [];
    const walk = (n: Node, depth: number) => {
      for (const d of n.list) {
        const has = d.list.length > 0 || d.files.length > 0;
        const e: FolderEntry = d.entry ?? { relPath: d.path, name: d.name, folder: n.path, ext: '', isDir: true, status: d.status, left: null, right: null, message: null };
        out.push({ e, depth, synth: !d.entry, kids: has, files: d.entry ? d.count : undefined });
        if (has && !closed.has(d.path)) walk(d, depth + 1);
      }
      for (const f of n.files) out.push({ e: f, depth, synth: false, kids: false });
    };
    walk(root, 0);
    return out;
  }
  function toggleDir(r: Row) {
    if (!r.kids) return;
    const p = r.e.relPath;
    setClosed(closed.has(p) ? [...closed].filter((x) => x !== p) : [...closed, p]);
  }

  // 閉じたフォルダの中に差異があれば、そのフォルダの行を差異として数える
  const diffIdx = $derived(rows.map((r, i) => (r.e.status !== 'identical' && (!r.synth || closed.has(r.e.relPath)) ? i : -1)).filter((i) => i >= 0));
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
  // 入力中の値（Enter・F5 で確定）。画面はタブごとに作り直すので、開いたときの条件から始める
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
  /** 欄に入りきらない深いパスは、末尾（いちばん下のフォルダ）を見せる。入力中は動かさない */
  function showEnd(el: HTMLInputElement, _path: string) {
    const end = () => {
      if (document.activeElement !== el) el.scrollLeft = el.scrollWidth;
    };
    const later = () => setTimeout(end);
    const ro = new ResizeObserver(end);
    ro.observe(el);
    el.addEventListener('blur', later);
    later();
    return { update: later, destroy: () => ro.disconnect() };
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
  const oneSidedDir = (e: FolderEntry) => !!tab.gitlab && !tab.result?.complete && e.isDir && (e.status === 'leftOnly' || e.status === 'rightOnly');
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
    if (rels.length > 1 && !(await app.confirm(tl('{length} フォルダのファイルを取得しますか？', { length: rels.length }), tl('左右の片方にしかないフォルダを、1 件ずつ順に取得します（途中で中止できます）'), tl('取得')))) return;
    app.expandGitLabFolders(tab.id, rels);
  }

  /** 表示中の行（絞り込み・並べ替えのまま）を CSV に書き出す。保存先はダイアログで選ぶ */
  async function exportCsv() {
    // フォルダの見出しに足した行は書き出さない。閉じているフォルダの中は書き出す
    const list = buildRows(new Set()).filter((r) => !r.synth).map((r) => r.e);
    if (list.length === 0) return app.toast(tl('書き出す項目がありません'), 'info', 1500);
    const no = nums;
    const g = tab.gitlab;
    const name = folderCsvFileName(g && glSha ? { project: g.project, left: glSha.l, right: glSha.r } : null);
    try {
      const saved = await api.exportCsv(name, folderCompareCsv(list, (e) => no.get(e) ?? 0));
      if (saved) app.toast(tl('書き出しました（{length} 件）：{saved}', { length: list.length, saved }), 'success', 5000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }

  /** 表示中のファイル（絞り込み・☑ のまま）の差分を patch で書き出す。手元のフォルダだけ */
  function exportPatch() {
    app.exportFolderPatch(tab, buildRows(new Set()).filter((r) => !r.synth).map((r) => r.e));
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
    if (diffIdx.length === 0) return app.toast(tab.result?.entries.some((e) => e.status !== 'identical') ? tl('差異のある項目は非表示です') : tl('差異はありません'), 'info', 1500);
    let i: number | undefined;
    if (dir === 'first') i = diffIdx[0];
    else if (dir === 'last') i = diffIdx[diffIdx.length - 1];
    else if (dir === 1) i = diffIdx.find((x) => x > tab.selected);
    else i = [...diffIdx].reverse().find((x) => x < tab.selected);
    if (i === undefined) return app.toast(dir === 1 ? tl('最後の差異です') : tl('最初の差異です'), 'info', 1200);
    select(i);
    body?.focus();
  }

  async function open(e: FolderEntry | undefined, as?: 'left' | 'right') {
    if (!e || !tab.result) return;
    if (tab.demo) return app.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
    const l = full(tab.result.leftRoot, e.relPath);
    const r = full(tab.result.rightRoot, e.relPath);
    if (e.isDir) {
      // フォルダは開く・閉じる。中をまだ読んでいないフォルダは、同じタブのまま中へ入る
      const row = rows.find((r) => r.e.isDir && r.e.relPath === e.relPath);
      if (row?.kids) toggleDir(row);
      else if (tab.result.complete && e.status !== 'identical') app.toast(tl('このフォルダには、比べるファイルがありません'), 'info', 2500);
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
          { label: tl('左側をエクスプローラーで表示'), icon: 'external', disabled: !e.left, action: () => api.revealInExplorer(l) },
          { label: tl('右側をエクスプローラーで表示'), icon: 'external', disabled: !e.right, action: () => api.revealInExplorer(r) },
        ];
    app.openMenu(ev.clientX, ev.clientY, [
      e.isDir && r0.kids
        ? { label: closed.has(e.relPath) ? tl('フォルダを開く') : tl('フォルダを閉じる'), icon: 'folder', shortcut: 'Enter', action: () => toggleDir(r0) }
        : { label: e.isDir ? tl('フォルダに入る') : both ? tl('比較を開く') : tl('開く'), icon: e.isDir ? 'folder' : 'compare', shortcut: 'Enter', action: () => open(e) },
      ...(e.isDir && r0.kids && both ? [{ label: tl('このフォルダだけを比較'), icon: 'folderCompare', action: () => (tab.demo ? open(e) : move(e.relPath)) } as MenuItem] : []),
      ...(canUp ? [{ label: tl('親フォルダへ'), icon: 'up', shortcut: 'Backspace', action: () => move(null) } as MenuItem] : []),
      { label: tl('左側をプレビュー'), icon: 'book', disabled: !e.left || e.isDir, action: () => open(e, 'left') },
      { label: tl('右側をプレビュー'), icon: 'book', disabled: !e.right || e.isDir, action: () => open(e, 'right') },
      ...reveal,
      ...(oneSidedDir(e) ? [{ label: tl('フォルダ内のファイルを表示'), icon: 'folder', disabled: isExpanded(e) || tab.loading, action: () => expand([e.relPath]) } as MenuItem] : []),
      { separator: true },
      { label: tl('相対パスをコピー'), icon: 'copy', action: () => navigator.clipboard.writeText(e.relPath) },
      { label: tl('表示中の一覧を CSV に書き出す…'), icon: 'export', action: exportCsv },
      ...(tab.gitlab ? [] : [{ label: tl('表示中のファイルの差分を patch で書き出す…'), icon: 'export', action: exportPatch } as MenuItem]),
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
        if (r?.kids && closed.has(r.e.relPath) === (ev.key === 'ArrowRight')) {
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

  /** メニューバー・ツールバーの［表示］の項目 */
  function viewMenu(): ViewMenuItem[] {
    const n = tab.result?.summary;
    const show = (k: keyof FolderTab['show'], label: string): ViewMenuItem => ({ label, checked: tab.show[k], shortcut: n ? tl('{toLocaleString} 件', { toLocaleString: n[k].toLocaleString('ja-JP') }) : undefined, action: () => (tab.show[k] = !tab.show[k]) });
    return [
      { label: tl('ツリー表示'), checked: view.tree, action: () => setView({ tree: !view.tree }) },
      { separator: true },
      show('different', tl('差異がある項目')),
      show('leftOnly', tl('左のみの項目')),
      show('rightOnly', tl('右のみの項目')),
      show('identical', tl('同一の項目')),
      { label: tl('空フォルダの表示'), checked: view.empty, action: () => setView({ empty: !view.empty }) },
      { separator: true },
      {
        label: tl('サブフォルダの展開'),
        disabled: !view.tree,
        children: [
          { label: tl('すべてのサブフォルダ'), action: () => fold('all') },
          { label: tl('差異があるフォルダ'), action: () => fold('different') },
          { label: tl('同一のフォルダ'), action: () => fold('identical') },
        ],
      },
      { label: tl('すべてのサブフォルダを折りたたむ'), disabled: !view.tree, action: () => fold('none') },
    ];
  }

  let ctl: ViewController;
  onMount(() => {
    ctl = {
      next: () => jump(1),
      prev: () => jump(-1),
      first: () => jump('first'),
      last: () => jump('last'),
      current: () => open(rows[tab.selected]?.e),
      exportPatch,
      viewMenu,
      recompare,
      foldAll: (open) => fold(open ? 'all' : 'none'),
    };
    app.controllers.set(tab.id, ctl);
  });
  onDestroy(() => {
    if (app.controllers.get(tab.id) === ctl) app.controllers.delete(tab.id);
  });

  /** 列（def：既定の幅、min：最小の幅 px）。幅は見出しの右端のドラッグで変え、設定 colWidths に「folder.列」で保存する */
  const cols: { k: SortKey; label: string; def: string; min: number }[] = $derived([
    { k: 'no', label: tl('番号'), def: '64px', min: 48 },
    { k: 'name', label: tl('名前'), def: 'minmax(180px, 2fr)', min: 180 },
    { k: 'folder', label: tl('フォルダ'), def: 'minmax(120px, 2fr)', min: 120 },
    { k: 'status', label: tl('比較結果'), def: 'minmax(130px, 1.3fr)', min: 130 },
    { k: 'lmod', label: tl('左の更新日時'), def: '150px', min: 150 },
    { k: 'rmod', label: tl('右の更新日時'), def: '150px', min: 150 },
    { k: 'ext', label: tl('拡張子'), def: '70px', min: 70 },
  ]);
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
</script>

{#snippet upButton()}
  <button class="btn small" disabled={!canUp || tab.loading} title={canUp ? tl('親フォルダへ (Backspace)') : glSep ? tl('左右個別指定で選んだフォルダより上には戻れません') : tl('ルートフォルダのため、これより上には戻れません')} onclick={() => move(null)}><Icon name="up" size={14} />{tl('親フォルダ')}</button>
{/snippet}

<div class="fcv" class:gl={!!tab.gitlab} data-tour="folder-compare" style="--cols:{colsTpl};--minw:{minW}px">
  <div class="glbar">
    {#if tab.gitlab}
      <span class="gproj" title={tl('GitLab のプロジェクト')}><Icon name="branch" size={14} />{tab.gitlab.project}</span>
      <span class="gfield">
        <label for="fc-glleft-{tab.id}" title={tl('左（旧）のブランチ・コミット')}><span class="lr">{tl('左')}</span></label>
        <GitLabRefPicker id="fc-glleft-{tab.id}" project={tab.gitlab.project} value={glLeft} fixed={glFixed} demo={!!tab.demo} label={tl('左（旧）のブランチ・コミット')} onpick={(r) => pickSide('l', r)} />
        {#if glSha?.l && !isSha(glLeft)}<code class="gsha" title={glSha.l}>{glSha.l.slice(0, 8)}</code>{/if}
      </span>
      <span class="gfield">
        <label for="fc-glright-{tab.id}" title={tl('右（新）のブランチ・コミット')}><span class="lr">{tl('右')}</span></label>
        <GitLabRefPicker id="fc-glright-{tab.id}" project={tab.gitlab.project} value={glRight} fixed={glFixed} demo={!!tab.demo} label={tl('右（新）のブランチ・コミット')} onpick={(r) => pickSide('r', r)} />
        {#if glSha?.r && !isSha(glRight)}<code class="gsha" title={glSha.r}>{glSha.r.slice(0, 8)}</code>{/if}
      </span>
    {:else}
      {@render upButton()}
    {/if}
    <span class="tools">
      <label class="vh" for="fc-ext-{tab.id}">{tl('拡張子')}</label>
      <select
        id="fc-ext-{tab.id}"
        class="input ext"
        title={tl('比較するファイルの拡張子：{describeExtFilter}（変えると比較し直します）', { describeExtFilter: describeExtFilter(ext) })}
        value={ext.mode}
        onchange={(e) => setExt({ ...ext, mode: (e.currentTarget as HTMLSelectElement).value as ExtMode })}
      >
        <option value="md">{tl('Markdown のみ')}</option>
        <option value="all">{tl('すべてのファイル')}</option>
        <option value="custom">{tl('拡張子を指定…')}</option>
      </select>
      {#if ext.mode === 'custom'}
        <input
          class="input exts"
          class:bad={ext.exts.trim() !== '' && parseExts(ext.exts).length === 0}
          spellcheck="false"
          placeholder={tl('例：md, txt, csv')}
          title={tl('比較する拡張子を「md, txt, csv」のように指定し、Enter で比較し直します。空欄ならすべてのファイルを比較します')}
          aria-label={tl('比較する拡張子')}
          value={ext.exts}
          onchange={(e) => setExt({ ...ext, exts: (e.currentTarget as HTMLInputElement).value })}
          onkeydown={(e) => e.key === 'Enter' && setExt({ ...ext, exts: (e.currentTarget as HTMLInputElement).value })}
        />
      {/if}
      <label class="search" title={tl('ファイル名、またはフォルダを含む相対パスの一部で絞り込みます。大文字と小文字は区別しません。* は任意の文字列、? は任意の 1 文字です。空白で区切ると、すべてを含むものに絞ります')}>
        <Icon name="search" size={14} />
        <input
          class="input"
          type="search"
          spellcheck="false"
          placeholder={tl('名前で絞り込み（* ? も可）')}
          aria-label={tl('名前で絞り込み')}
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
      {#if unexpanded.length > 0}
        <button class="btn small" disabled={tab.loading} title={tl('左右の片方にしかないフォルダ内のファイルを、1 件ずつ順に取得して一覧に追加します')} onclick={() => expand(unexpanded)}>
          <Icon name="folder" size={14} class="ic-folder" />{tl('すべてのファイルを表示')} <span class="n">{unexpanded.length}</span>
        </button>
      {/if}
      <button class="btn small" disabled={!tab.result} title={tl('表示中の一覧を CSV に書き出す')} onclick={exportCsv}><Icon name="export" size={14} />{tl('CSV 出力…')}</button>
    </span>
  </div>
  <div class="addr">
    {#if tab.gitlab}{@render upButton()}{/if}
    <div class="roots">
      {#if !tab.gitlab}
        <span class="root" title={tab.left}><span class="lr">{tl('左')}</span><span class="rpath"><bdi dir="ltr">{tab.left}</bdi></span></span>
        <span class="root" title={tab.right}><span class="lr">{tl('右')}</span><span class="rpath"><bdi dir="ltr">{tab.right}</bdi></span></span>
      {:else}
        <label class="root">
          {#if glSep}<span class="lr">{tl('左')}</span>{:else}<Icon name="folder" size={16} class="ic-folder" />{/if}
          <input id="fc-glpath-{tab.id}" class="input gpath" spellcheck="false" placeholder={tl('空欄ならリポジトリ全体')} aria-label={glSep ? tl('左（旧）のフォルダ') : tl('比べるフォルダ')} title={glPath || tl('比べるフォルダ（Enter で比較し直します）')} bind:value={glPath} use:showEnd={glPath} onkeydown={onGlKey} />
        </label>
        {#if glSep}
          <label class="root">
            <span class="lr">{tl('右')}</span>
            <input id="fc-glrpath-{tab.id}" class="input gpath" spellcheck="false" placeholder={tl('空欄ならリポジトリ全体')} aria-label={tl('右（新）のフォルダ')} title={glRightPath || tl('比べるフォルダ（Enter で比較し直します）')} bind:value={glRightPath} use:showEnd={glRightPath} onkeydown={onGlKey} />
          </label>
        {/if}
      {/if}
    </div>
  </div>

  {#if tab.loading && !tab.result}
    <div class="state muted">{tab.gitlab ? tl('GitLab からフォルダの一覧を取得しています…') : tl('フォルダを比較しています…')}</div>
  {:else if tab.error}
    <div class="state err"><Icon name="warning" /> {tab.error}</div>
  {:else if tab.result}
    <div class="thead" role="row" bind:this={head}>
      {#each shownCols as c}
        <button class="th c-{c.k}" role="columnheader" onclick={() => sortBy(c.k)} aria-sort={sortKey === c.k ? (sortAsc ? 'ascending' : 'descending') : 'none'}>
          {c.label}{#if sortKey === c.k}<Icon name={sortAsc ? 'chevronDown' : 'up'} size={12} />{/if}
          <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
          <span class="colgrip" class:active={cr.live?.key === ckey(c.k)} title={tl('ドラッグで列の幅を変更（ダブルクリックで元に戻す）')} onpointerdown={(e) => startCol(e, c.k)} onclick={(e) => e.stopPropagation()} ondblclick={(e) => (e.stopPropagation(), cr.reset(ckey(c.k)))}></span>
        </button>
      {/each}
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="tbody" role="grid" tabindex="0" bind:this={body} bind:clientHeight={viewH} onscroll={() => ((scrollTop = body.scrollTop), head && (head.scrollLeft = body.scrollLeft))} onkeydown={onKey}>
      {#if rows.length === 0}
        <div class="state muted">
          {tab.result.entries.length === 0 ? (ext.mode === 'all' ? tl('ファイルがありません') : tl('比較対象のファイル（{describeExtFilter}）がありません', { describeExtFilter: describeExtFilter(ext) })) : tab.nameFilter?.trim() ? tl('名前に一致する項目はありません') : tl('表示条件に一致する項目はありません（ツール バーの［表示］で選べます）')}
        </div>
      {/if}
      <div class="spacer" style="height:{rows.length * ROW_H}px">
        {#each rows.slice(start, end) as row, k (row.e.relPath + (row.synth ? '/' : ''))}
          {@const i = start + k}
          {@const e = row.e}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            class="tr st-{row.synth && (e.status === 'identical' || e.status === 'different') ? 'dir' : e.status}"
            role="row"
            tabindex="-1"
            aria-selected={tab.selected === i}
            class:sel={tab.selected === i}
            style="top:{i * ROW_H}px"
            onclick={() => select(i)}
            ondblclick={() => open(e)}
            oncontextmenu={(ev) => menu(ev, i)}
          >
            <span class="td c-no">{row.synth ? '' : (nums.get(e) ?? '')}</span>
            <span class="td c-name" title={e.relPath} style:padding-left="{10 + row.depth * 18}px">
              {#if view.tree}
                {#if row.kids}
                  <button class="tw" aria-label={closed.has(e.relPath) ? tl('開く') : tl('閉じる')} onclick={(ev) => { ev.stopPropagation(); toggleDir(row); }} ondblclick={(ev) => ev.stopPropagation()}><Icon name={closed.has(e.relPath) ? 'chevronRight' : 'chevronDown'} size={12} /></button>
                {:else}
                  <span class="tw"></span>
                {/if}
              {/if}
              <StatusMark status={e.status} dir={e.isDir} />
              {e.name}
            </span>
            <span class="td c-folder" title={e.folder}>{e.folder}</span>
            <span class="td c-status" title={row.kids ? tl('ダブルクリックで開く・閉じる') : e.message ?? (e.isDir && e.status === 'identical' ? tl('左右でフォルダ内のファイルがすべて同一（ダブルクリックで中を比べる）') : '')}>
              {#if row.synth}<span class="muted">{statusLabel(e)}</span>{:else if e.status === 'identical' && emptyDirs.has(e.relPath)}<span class="muted">{tl('空フォルダ')}</span>{:else}{statusLabel(e)}{/if}
              {#if row.files}<span class="muted xs">{tl('{toLocaleString} ファイル', { toLocaleString: row.files.toLocaleString('ja-JP') })}</span>{/if}
              {#if oneSidedDir(e)}
                <!-- 中身を出したフォルダと、外側のフォルダと一緒に中身が出ているものには出さない -->
                {#if unexpanded.includes(e.relPath)}
                  <button class="btn xs" disabled={tab.loading} title={tl('このフォルダ内のファイルを一覧に追加します')} onclick={(ev) => { ev.stopPropagation(); expand([e.relPath]); }} ondblclick={(ev) => ev.stopPropagation()}>{tl('ファイルを表示')}</button>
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
    width: 190px;
    height: 26px;
    font-size: 12px;
  }
  .fcv {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg1);
  }
  /* 上の段：GitLab の左右の版と、条件の欄。幅が足りなければ次の行へ */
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
  .tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-left: auto;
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
  /* フォルダのアドレスバー：横幅いっぱいに使う */
  .addr {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
  }
  .addr .btn {
    flex: none;
  }
  .gpath {
    flex: 1;
    min-width: 0;
    height: 26px;
    font-size: 13px;
  }
  .gsha {
    color: var(--fg3);
  }
  .roots {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 4px;
    min-width: 0;
    font-size: 12px;
  }
  .root {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--fg2);
  }
  .root .lr {
    flex: none;
    margin-right: 0;
  }
  /* 入りきらないパスは先頭を省き、いちばん下のフォルダを見せる */
  .rpath {
    flex: 1;
    min-width: 0;
    direction: rtl;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lr {
    display: inline-block;
    min-width: 18px;
    padding: 0 3px;
    margin-right: 6px;
    text-align: center;
    font-weight: 700;
    border-radius: var(--radius-m);
    background: var(--bg5);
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
  /* 番号：右寄せ・数字の幅をそろえる */
  .td.c-no {
    justify-content: flex-end;
    font-variant-numeric: tabular-nums;
    color: var(--fg3);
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
