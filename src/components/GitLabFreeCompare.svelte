<script lang="ts">
  /**
   * 左右を別々に指定して比べる：「ブランチ → ファイル → そのファイルを変更したコミット（版）」を左右それぞれで選ぶ。
   * 例：release/1.0 の a1b2c3 の docs/仕様.md ⇔ feature/x の d4e5f6 の docs/新仕様.md
   * - ブランチ・ファイル・コミットはすべて一覧から選ぶ（手入力しない）
   * - ファイルはフォルダをたどって選ぶ。開いたフォルダだけ GitLab から読む（サーバーに負担をかけない）
   * - ［サブフォルダも検索］を押したときだけ、ブランチ全体のファイル一覧を取得する（進み具合を出す）
   * - 一覧のフォルダの行の［選択］か、上の［このフォルダを選択］で、ファイルの代わりにフォルダを選べる（行の［選択］は中を開かないので通信しない）。左右ともフォルダならフォルダ比較（左右で別のフォルダでもよい）
   */
  import { collator, frozen } from '../lib/bulk';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { api, gitlabDocPath } from '../lib/api';
  import { createGitLabJob } from '../lib/gitlabJob';
  import { appendNew } from '../lib/gitlabPaging';
  import { app, type GitLabFreeSide, type GitLabTab } from '../lib/state/app.svelte';
  import { extMatches, nameMatcher, isMarkdownName } from '../lib/fileFilter';
  import type { GitLabCommit, GitLabTreeItem } from '../lib/types';
  import { folderRef, parentFolder } from '../lib/gitlabFolder';
  import { baseFor, historyBase, pathMissing, recallHistory, rememberHistory, saveBase } from '../lib/gitlabHistory';
  import { SAMPLE_FILE_HISTORY } from '../lib/gitlabSample';
  import type { LoadProgress as Progress } from '../lib/progress';
  import GitLabRefPicker from './GitLabRefPicker.svelte';
  import BaseHelp from './BaseHelp.svelte';
  import { ColResize } from '../lib/colResize.svelte';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { tab }: { tab: GitLabTab } = $props();

  type Key = 'l' | 'r';
  const NAMES: Record<Key, string> = $derived({ l: tl('左（旧）'), r: tl('右（新）') });
  const blank = (): GitLabFreeSide => ({ ref: tab.ref, path: '', sha: '' });
  // 画面はタブごとに作り直すので、開いたときに一度だけ用意する
  untrack(() => {
    if (!tab.free) tab.free = { l: blank(), r: blank() };
  });
  const side = (k: Key) => tab.free![k];

  /** ブランチごとの全ファイルの一覧（［サブフォルダも検索］を押したときだけ取得）と、左右のコミットの一覧 */
  let files = $state<Record<string, string[]>>({});
  /** 開いたフォルダの中身（ブランチ・フォルダごと）。サーバーに負担をかけないよう、開いたフォルダだけ読む */
  let levels = $state<Record<string, GitLabTreeItem[]>>({});
  /** プロジェクトを開き直しても前のプロジェクトの一覧を出さないよう、プロジェクトごとに分けて覚える */
  const fkey = (ref: string) => `${tab.project}\n${ref}`;
  const lkey = (ref: string, d: string) => `${tab.project}\n${ref}\n${d}`;
  /** 一覧で今見ているフォルダ（先頭なら空） */
  let dir = $state('');
  /** ブランチ全体のファイルから探しているか */
  let deep = $state(false);
  let commits = $state<Record<Key, GitLabCommit[]>>({ l: [], r: [] });
  let more = $state<Record<Key, { page: number; has: boolean }>>({ l: { page: 1, has: false }, r: { page: 1, has: false } });
  let error = $state('');
  let busy = $state('');
  let big = $state<{ label: string; p: Progress | null } | null>(null);

  // ファイルの候補（絞り込み欄つき）
  let open = $state<Key | null>(null);
  let query = $state('');
  let focus = $state(0);
  const SHOW_MAX = 300;
  const ext = $derived(app.settings.gitlabFilter);
  type Opt = { kind: 'up' | 'dir' | 'file'; path: string; name: string };
  const options = $derived.by((): Opt[] => {
    if (!open) return [];
    const ref = side(open).ref;
    const m = nameMatcher(query);
    if (deep && files[fkey(ref)]) return files[fkey(ref)].filter((p) => extMatches(p, ext) && (!m || m(p))).map((p) => ({ kind: 'file', path: p, name: p }));
    const out: Opt[] = dir ? [{ kind: 'up', path: parentFolder(dir), name: tl('親フォルダへ') }] : [];
    for (const it of levels[lkey(ref, dir)] ?? []) {
      if (it.kind === 'tree') {
        if (!m || m(it.name)) out.push({ kind: 'dir', path: it.path, name: it.name });
      } else if (extMatches(it.path, ext) && (!m || m(it.name))) out.push({ kind: 'file', path: it.path, name: it.name });
    }
    return out;
  });
  const fileCount = $derived(options.filter((o) => o.kind === 'file').length);

  async function run<T>(label: string, f: () => Promise<T>): Promise<T | undefined> {
    // サンプル画面は GitLab と通信しない
    if (tab.demo) {
      app.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
      return undefined;
    }
    const my = epoch;
    busy = label;
    error = '';
    try {
      const r = await f();
      return my === epoch ? r : undefined;
    } catch (e) {
      if (my === epoch) error = String(e).replace(/^Error: /, '');
      return undefined;
    } finally {
      if (my === epoch) busy = '';
    }
  }
  /** ［中止］・別のプロジェクトを開くたびに増える。増えていたら、前に頼んだ取得の結果は使わない */
  let epoch = 0;

  /** フォルダの 1 階層を読む（読んだことがあれば通信しない）。読めなければ false */
  async function loadLevel(ref: string, d: string, force = false): Promise<boolean> {
    const key = lkey(ref, d);
    if (levels[key] && !force) return true;
    const r = await run(tl('フォルダを取得中'), () => api.gitlabTree(tab.project, ref, d));
    if (r) levels[key] = r;
    return !!r;
  }

  async function enterDir(d: string) {
    if (!open) return;
    dir = d;
    query = '';
    deep = false;
    focus = 0;
    await loadLevel(side(open).ref, d);
  }

  /** ［サブフォルダも検索］：ブランチ全体のファイル一覧を取得して、名前で探す（ファイルが多いと時間がかかる） */
  async function searchDeep() {
    if (!open) return;
    deep = true;
    focus = 0;
    await loadFiles(side(open).ref);
  }

  function choose(o: Opt) {
    if (o.kind === 'file') pickFile(o.path);
    else void enterDir(o.path);
  }

  /** ［更新］：GitLab から取り直す（ブランチに新しいコミットが入ったとき用） */
  export async function reload(): Promise<boolean> {
    files = {};
    levels = {};
    const my = epoch;
    await loadSides(['l', 'r']);
    return my === epoch && !error;
  }

  // 進み具合はステータスバーに出す（ここに出すと下の一覧がずれる）
  $effect(() => {
    const key = tab.id + ':free';
    app.setLoad(key, busy ? { label: big?.label ?? busy, p: big?.p ?? null, cancel: cancelLoad } : null);
    return () => app.setLoad(key, null);
  });

  /** 別のプロジェクトを開いたとき：取得をやめて、左右の選択と一覧を空にする（左右は新しいプロジェクトの既定のブランチ） */
  export function reset() {
    job.cancel();
    clearTimeout(copyTimer);
    epoch++;
    loading = { l: false, r: false };
    big = null;
    busy = '';
    error = '';
    open = null;
    dir = '';
    deep = false;
    files = {};
    levels = {};
    commits = { l: [], r: [] };
    more = { l: { page: 1, has: false }, r: { page: 1, has: false } };
    tab.free = { l: blank(), r: blank() };
  }

  /** ブランチ全体のファイル一覧の取得（中止できる）。新しく始めると前の取得は中止し、古い結果は捨てる */
  const job = createGitLabJob();
  async function loadFiles(ref: string, force = false) {
    const key = fkey(ref);
    if (files[key] && !force) return;
    if (tab.demo) {
      app.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
      return;
    }
    const op = job.start();
    const label = tl('ファイルの一覧を取得中');
    big = { label, p: null };
    busy = label;
    error = '';
    try {
      const r = await api.gitlabFiles(tab.project, ref, op, (p) => {
        if (job.isCurrent(op) && big) big.p = p;
      });
      if (job.isCurrent(op)) files[key] = frozen(r.sort(collator.compare));
    } catch (e) {
      if (job.isCurrent(op)) error = String(e).replace(/^Error: /, '');
    } finally {
      if (job.isCurrent(op)) {
        job.end(op);
        big = null;
        busy = '';
      }
    }
  }

  /** ［中止］・ブランチの切り替え・一覧を閉じたとき：取得をやめて、画面をすぐ操作できるようにする */
  function cancelFiles(notice = true) {
    if (!job.cancel()) return;
    big = null;
    busy = '';
    if (notice) app.toast(tl('取得を中止しました'), 'info', 2500);
  }
  /** ステータスバーの［中止］：今の取得をすべてやめる */
  function cancelLoad() {
    if (!job.cancel() && !busy) return;
    epoch++;
    clearTimeout(copyTimer);
    big = null;
    busy = '';
    loading = { l: false, r: false };
    app.toast(tl('取得を中止しました'), 'info', 2500);
  }
  // 画面を閉じたら、要らなくなった取得はやめる
  onDestroy(() => job.cancel());

  /** ［このブランチのみ］で取ってみて、1 件も無かった側（読み込み中・失敗と区別する） */
  let emptyOwn = $state<Record<Key, boolean>>({ l: false, r: false });
  /** 選んだファイル（フォルダ）が、その側のブランチに無い */
  let missing = $state<Record<Key, boolean>>({ l: false, r: false });
  /** コミットの一覧を取りに行っている側（順番待ちを含む） */
  let loading = $state<Record<Key, boolean>>({ l: false, r: false });

  /** その側の基準のブランチ（左右で別々に選べる。ブランチごとに覚える） */
  const baseName = (k: Key) => baseFor(app.settings.gitlabBases, tab.project, side(k).ref, tab.base);
  /** ［このブランチのみ］の絞り込み（その側が基準のブランチなら絞り込まない） */
  const baseOf = (k: Key) => historyBase(app.settings.gitlabOwnOnly, side(k).ref, baseName(k));

  /** コミットの一覧を、片側ずつ順に取る（GitLab へ同時に要求しない） */
  async function loadSides(ks: Key[], reuse = false) {
    const todo = ks.filter((k) => side(k).path);
    const my = epoch;
    for (const k of todo) loading[k] = true;
    for (const k of todo) {
      // 中止されたら、残りの側も取りに行かない
      if (my !== epoch) return;
      await loadCommits(k, 1, reuse);
      if (my === epoch) loading[k] = false;
    }
  }

  /** ［このブランチのみ］・基準を変えたら、絞り込みが変わる側だけ順に出し直す（取ったことがあれば通信しない） */
  async function changeOwn(apply: () => void) {
    const before = { l: baseOf('l'), r: baseOf('r') };
    apply();
    if (tab.demo) return;
    await loadSides((['l', 'r'] as const).filter((k) => baseOf(k) !== before[k]), true);
  }
  function setBase(k: Key, name: string) {
    void changeOwn(() => app.update('gitlabBases', saveBase(app.settings.gitlabBases, tab.project, side(k).ref, name, true)));
  }

  /** reuse：前に取った履歴があればそれを出す */
  async function loadCommits(k: Key, page = 1, reuse = false) {
    const s = side(k);
    if (!s.path) return;
    const { ref, path } = s;
    const project = tab.project;
    const base = baseOf(k);
    // 別のファイルの履歴を出したまま待たない（取得に失敗しても、前のファイルの履歴が残らない）
    if (page === 1) {
      commits[k] = [];
      more[k] = { page: 1, has: false };
      emptyOwn[k] = false;
      missing[k] = false;
    }
    const had = reuse && page === 1 ? recallHistory(project, ref, path, base) : undefined;
    if (had) {
      commits[k] = had.commits;
      more[k] = { page: had.page, has: had.more };
    } else {
      const r = await run(tl('履歴を取得中'), () => api.gitlabFileCommits(project, ref, path, page, base));
      // 待っている間にプロジェクト・ブランチ・ファイルを選び直したら、古い結果は捨てる
      if (!r || tab.project !== project || side(k).ref !== ref || side(k).path !== path || baseOf(k) !== base) return;
      // 前のページと重なったコミットは入れない。新しいコミットが 1 件も無ければ、続きは無いとみなす
      const c = page === 1 ? { list: r.commits, added: r.commits.length } : appendNew(commits[k], r.commits);
      commits[k] = c.list;
      more[k] = { page, has: r.hasMore && c.added > 0 };
      rememberHistory(project, ref, path, base, { commits: c.list, more: more[k].has, page });
    }
    if (page === 1) {
      const list = commits[k];
      if (base !== null && list.length === 0) {
        // ［このブランチのみ］で 1 件も無い：変更が無いのか、ファイル自体が無いのか（もう片方と同じパスを入れたときなど）
        const listed = files[fkey(ref)]?.includes(path) ? [path] : levels[lkey(ref, parentFolder(path))]?.map((x) => x.path);
        const gone = await pathMissing(project, ref, path, listed, async () => {
          const r = await run(tl('履歴を取得中'), () => api.gitlabFileCommits(project, ref, path, 1, null));
          return r && { commits: r.commits, more: r.hasMore, page: 1 };
        });
        if (tab.project !== project || side(k).ref !== ref || side(k).path !== path || baseOf(k) !== base) return;
        missing[k] = gone;
        emptyOwn[k] = !gone;
      }
      // 既定は最新の版。前に選んだ版が一覧にあればそのまま
      if (!list.some((c) => c.id === s.sha)) s.sha = list[0]?.id ?? '';
      // フォルダは履歴が無くてもブランチの最新と比べられる。［このブランチのみ］で 1 件も無いのは誤りではない（一覧の中で案内する）
      if (list.length === 0 && !s.dir && base === null) error = tl('{p}：選択中のファイルの履歴が、このブランチにありません', { p: NAMES[k] });
    }
  }

  /**
   * ブランチを変えたら、その側のファイル・コミットは空にして選び直してもらう（前のデータは残さない）。
   * ファイルの一覧も、次に開くときは先頭のフォルダから
   */
  function pickRef(k: Key, ref: string) {
    const s = side(k);
    if (s.ref === ref) return;
    // 一覧を開いている側なら、前のブランチの一覧の取得をやめて閉じる
    if (open === k) closeFiles();
    s.ref = ref;
    s.path = '';
    s.sha = '';
    s.dir = false;
    loading[k] = false;
    commits[k] = [];
    more[k] = { page: 1, has: false };
    error = '';
  }

  async function openFiles(k: Key) {
    if (open === k) return closeFiles();
    // 反対側の一覧を探している途中なら、その取得はやめる
    cancelFiles(false);
    query = '';
    focus = 0;
    deep = false;
    open = k;
    // 選んであるファイルのフォルダから見せる（まだ選んでいなければ先頭から）
    const ref = side(k).ref;
    dir = side(k).dir ? side(k).path : parentFolder(side(k).path);
    if (!(await loadLevel(ref, dir)) && dir) {
      // このブランチには無いフォルダ：先頭から
      error = '';
      dir = '';
      await loadLevel(ref, '');
    }
    focus = Math.max(0, options.findIndex((o) => o.path === side(k).path));
  }
  function closeFiles() {
    open = null;
    cancelFiles(false);
  }
  function pickFile(path: string) {
    const k = open;
    closeFiles();
    if (!k) return;
    setPath(k, path, false);
  }
  /** フォルダを選ぶ（左右ともフォルダならフォルダ比較。空ならリポジトリ全体） */
  function pickFolder(d: string) {
    const k = open;
    closeFiles();
    if (k) setPath(k, d, true);
  }
  function setPath(k: Key, path: string, isDir: boolean) {
    const s = side(k);
    s.path = path;
    s.dir = isDir;
    s.sha = '';
    commits[k] = [];
    const todo: Key[] = [k];
    // もう片方がまだ空なら、同じファイル・フォルダを入れておく（ブランチ違いの同じものを比べることが多いため）
    const ok: Key = k === 'l' ? 'r' : 'l';
    const o = side(ok);
    if (!o.path && !o.dir) {
      o.path = path;
      o.dir = isDir;
      o.sha = '';
      todo.push(ok);
    }
    void loadSides(todo);
    document.getElementById(`gl-free-file-${k}`)?.focus();
  }

  // ---- 左右へ写す：ブランチだけ・ファイル（フォルダ）だけ・すべて
  const other = (k: Key): Key => (k === 'l' ? 'r' : 'l');
  type What = 'ref' | 'file' | 'all';
  /** 写しても変わらない（または写すものが無い） */
  function nothing(k: Key, what: What): boolean {
    const [s, o] = [side(k), side(other(k))];
    const ref = !s.ref || s.ref === o.ref;
    const file = (!s.path && !s.dir) || (s.path === o.path && !!s.dir === !!o.dir);
    return what === 'ref' ? ref : what === 'file' ? file : ref && file && s.sha === o.sha;
  }
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  /** 側 k の指定を、反対の側へ写す。写していないもの（ブランチだけ写したときのファイルなど）はそのまま残す */
  function copyTo(k: Key, what: What) {
    if (nothing(k, what)) return;
    const ok = other(k);
    const [s, o] = [side(k), side(ok)];
    closeFiles();
    error = '';
    if (what !== 'file') o.ref = s.ref;
    if (what !== 'ref' && (s.path || s.dir)) {
      o.path = s.path;
      o.dir = s.dir;
    }
    o.sha = what === 'all' ? s.sha : '';
    commits[ok] = [];
    more[ok] = { page: 1, has: false };
    missing[ok] = false;
    emptyOwn[ok] = false;
    if (tab.demo) {
      commits[ok] = o.path ? structuredClone(SAMPLE_FILE_HISTORY) : [];
      o.sha ||= commits[ok][0]?.id ?? '';
      return;
    }
    // ブランチ → ファイルと続けて押したときに 2 回取りに行かないよう、少し待ってから取る（左右が同じなら通信しない）
    loading[ok] = !!o.path;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => void loadSides((['l', 'r'] as const).filter((x) => loading[x] || x === ok), true), 600);
  }
  onDestroy(() => clearTimeout(copyTimer));

  function onKey(e: KeyboardEvent) {
    const n = Math.min(options.length, SHOW_MAX);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) focus = e.key === 'ArrowDown' ? (focus + 1) % n : (focus - 1 + n) % n;
      document.getElementById(`gl-free-opt-${focus}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = options[Math.min(Math.max(focus, 0), n - 1)];
      if (o) choose(o);
    } else if (e.key === 'Backspace' && !query && dir && !deep) {
      e.preventDefault();
      void enterDir(parentFolder(dir));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      const k = open;
      closeFiles();
      if (k) document.getElementById(`gl-free-file-${k}`)?.focus();
    }
  }
  const focusNow = (el: HTMLInputElement) => void requestAnimationFrame(() => el.focus());

  function swap() {
    const { l, r } = tab.free!;
    tab.free = { l: r, r: l };
    commits = { l: commits.r, r: commits.l };
    more = { l: more.r, r: more.l };
    emptyOwn = { l: emptyOwn.r, r: emptyOwn.l };
    missing = { l: missing.r, r: missing.l };
  }

  // タブを切り替えて戻ったとき（画面を作り直す）は、選んであったファイルの版の一覧を取り直す
  onMount(() => {
    // ツアーのサンプルは通信せず、サンプルの履歴を出す
    if (tab.demo) {
      for (const k of ['l', 'r'] as const) if (side(k).path) commits[k] = structuredClone(SAMPLE_FILE_HISTORY);
      return;
    }
    void loadSides(['l', 'r']);
  });

  /** 左右ともフォルダを選んだ：フォルダ比較（コミットを選ばなければブランチの最新） */
  const folders = $derived(!!(tab.free?.l.dir && tab.free.r.dir));
  /** 片方がファイル、もう片方がフォルダ：比べられない */
  const mixed = $derived(!!tab.free && !!tab.free.l.dir !== !!tab.free.r.dir && (!!tab.free.l.path || !!tab.free.l.dir) && (!!tab.free.r.path || !!tab.free.r.dir));
  /** ［このブランチのみ］で、そのファイルの変更が 1 件も無い：ブランチの最新と比べる */
  const atTip = (k: Key) => !busy && !loading[k] && !side(k).sha && !!side(k).path && !side(k).dir && baseOf(k) !== null && commits[k].length === 0 && emptyOwn[k];
  const fileOk = (k: Key) => !!side(k).path && !side(k).dir && (!!side(k).sha || atTip(k));
  const ready = $derived(folders || (!!tab.free && fileOk('l') && fileOk('r')));
  async function compare() {
    if (!ready || !tab.free) return;
    const { l, r } = tab.free;
    if (folders) {
      // 最新のコミットのままならブランチ名で開く（比較の画面でどのブランチか分かるように。中身は同じ）
      const at = (k: Key) => folderRef(side(k), commits[k]);
      if (tab.demo) return app.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
      await app.openGitLabFolderCompare({ project: tab.project, leftRef: at('l'), rightRef: at('r'), path: l.path, rightPath: r.path });
      return;
    }
    // コミットを選んでいない側（［このブランチのみ］で 1 件も無い）は、ブランチの最新のコミットを調べる
    const shaOf = (s: GitLabFreeSide) => (s.sha ? Promise.resolve(s.sha) : run(tl('コミットを確認中'), async () => (await api.gitlabResolve(tab.project, s.ref)).id));
    const ls = await shaOf(l);
    const rs = ls && (await shaOf(r));
    if (!ls || !rs) return;
    const my = epoch;
    busy = tl('ファイルを取得中');
    try {
      await app.openCompare(gitlabDocPath(tab.project, ls, l.path), gitlabDocPath(tab.project, rs, r.path), undefined, () => my === epoch);
    } finally {
      if (my === epoch) busy = '';
    }
  }

  const fmtDate = (s: string) => {
    const d = new Date(s);
    const p = (n: number) => String(n).padStart(2, '0');
    return Number.isNaN(d.getTime()) ? s : `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  // ---- コミットの一覧の列の幅（見出しの右端をドラッグ。GitLab の履歴と同じ設定に「free.列」で保存）
  const cr = new ColResize(() => app.settings.gitlabColWidths, (v) => app.update('gitlabColWidths', v));
  const freeCols = $derived([cr.w('free.hash', 84), cr.w('free.date', 124), cr.w('free.author', 100), cr.w('free.text', 0)]);
  function startCol(e: PointerEvent, key: string) {
    const th = (e.currentTarget as HTMLElement).closest('th');
    if (th) cr.start(e, key, th.getBoundingClientRect().width);
  }
</script>

{#snippet grip(key: string)}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <span class="colgrip" class:active={cr.live?.key === key} title={tl('ドラッグで列の幅を変更（ダブルクリックで元に戻す）')} onpointerdown={(e) => startCol(e, key)} ondblclick={() => cr.reset(key)}></span>
{/snippet}

{#snippet copy(k: Key, what: What)}
  {@const to = k === 'l' ? tl('右') : tl('左')}
  {@const name = what === 'ref' ? tl('ブランチ') : what === 'all' ? tl('ブランチ・ファイル・コミット') : side(k).dir ? tl('フォルダ') : tl('ファイル')}
  <button class="btn small cpy" disabled={nothing(k, what)} title={tl('{name}を{to}へコピー', { name, to })} aria-label={tl('{name}を{to}へコピー', { name, to })} onclick={() => copyTo(k, what)}>
    {#if k === 'r'}<Icon name="copyLeft" size={14} />{/if}{tl('{p}{to}へ', { p: what === 'all' ? tl('すべて') : '', to })}{#if k === 'l'}<Icon name="copyRight" size={14} />{/if}
  </button>
{/snippet}

<div class="free">
  {#if error}<div class="err" role="alert"><Icon name="warning" size={16} />{error}</div>{/if}

  <div class="opts" data-tour="gitlab-free-own">
    <label class="chk small" title={tl('コミットの一覧に、基準のブランチに入っていないものだけを出します（main を取り込んでいても、main の変更は出ません）')}><input type="checkbox" checked={app.settings.gitlabOwnOnly} disabled={!!busy} onchange={(e) => { const on = e.currentTarget.checked; void changeOwn(() => app.update('gitlabOwnOnly', on)); }} />{tl('このブランチのみ')}</label>
  </div>

  <div class="sides">
    {#each ['l', 'r'] as const as k (k)}
      {@const s = side(k)}
      <section class="side card" aria-label={NAMES[k]}>
        <h3><span class="lr">{k === 'l' ? tl('左') : tl('右')}</span>{NAMES[k]}<span class="sp"></span>{@render copy(k, 'all')}</h3>
        <div class="field cp">
          <label for="gl-free-ref-{k}">{tl('ブランチ')}</label>
          <GitLabRefPicker id="gl-free-ref-{k}" project={tab.project} value={s.ref} label={tl('{p}のブランチ', { p: NAMES[k] })} wide demo={!!tab.demo} onpick={(r) => pickRef(k, r)} />
          {@render copy(k, 'ref')}
        </div>
        <div class="field cp">
          <label for="gl-free-file-{k}">{s.dir ? tl('フォルダ') : tl('ファイル')}</label>
          <div class="fpick">
            <button id="gl-free-file-{k}" class="input fbtn" title={s.dir ? s.path || tl('リポジトリ全体') : s.path || tl('ファイルまたはフォルダを選んでください')} aria-haspopup="listbox" aria-expanded={open === k} onclick={() => openFiles(k)}>
              <Icon name={s.dir ? 'folder' : isMarkdownName(s.path) ? 'fileMd' : 'file'} size={14} class={s.dir ? 'ic-folder' : ''} /><span class="fname" class:muted={!s.path && !s.dir}>{s.dir ? s.path || tl('/（リポジトリ全体）') : s.path || tl('ファイル・フォルダを選択')}</span><Icon name="chevronDown" size={14} />
            </button>
            {#if open === k}
              <div class="shade" role="presentation" onmousedown={closeFiles}></div>
              <div class="flist card">
                <input
                  class="input"
                  type="search"
                  spellcheck="false"
                  autocomplete="off"
                  placeholder={deep ? tl('ブランチ全体から名前で探す（* ? も可）') : tl('このフォルダを名前で絞り込み（* ? も可）')}
                  aria-label={tl('ファイル名で絞り込み')}
                  aria-controls="gl-free-list"
                  use:focusNow
                  bind:value={query}
                  oninput={() => {
                    focus = 0;
                    if (!query) deep = false;
                  }}
                  onkeydown={onKey}
                />
                <div class="fhead muted">
                  <span class="crumb" title={deep ? tl('ブランチ全体') : dir || tl('先頭のフォルダ')}>
                    <Icon name={deep ? 'search' : 'folder'} size={12} class={deep ? '' : 'ic-folder'} />{deep ? tl('ブランチ全体') : dir || tl('先頭')}{fileCount ? tl('・{toLocaleString} ファイル', { toLocaleString: fileCount.toLocaleString('ja-JP') }) : ''}
                  </span>
                  {#if query && !deep}
                    <button class="btn subtle small" title={tl('ブランチ全体のファイル一覧を GitLab から取得して探します。ファイルが多いと時間がかかります')} onclick={searchDeep}><Icon name="search" size={12} />{tl('サブフォルダも検索')}</button>
                  {/if}
                  <button class="btn subtle small" title={tl('GitLab から取り直す')} onclick={() => (deep ? loadFiles(s.ref, true) : loadLevel(s.ref, dir, true))}><Icon name="refresh" size={12} />{tl('更新')}</button>
                </div>
                {#if !deep}
                  <!-- 先頭（リポジトリ全体）は、大きなリポジトリで誤って選ばないよう目立たせない -->
                  <button class="btn pickdir" class:primary={!!dir} title={tl('ファイルの代わりに、今開いているフォルダを選びます。左右ともフォルダを選ぶとフォルダ比較になります')} onclick={() => pickFolder(dir)}>
                    <Icon name="folder" size={16} />{dir ? tl('このフォルダを選択') : tl('リポジトリ全体を選択')}{#if dir}<span class="pname">{dir.split('/').pop()}</span>{/if}
                  </button>
                {/if}
                <div id="gl-free-list" class="fopts" role="listbox" aria-label={tl('ファイル')}>
                  {#each options.slice(0, SHOW_MAX) as o, i (o.kind + o.path)}
                    <div class="frow" role="presentation">
                    <button id="gl-free-opt-{i}" class="fopt" class:focus={i === focus} class:cur={o.path === s.path} class:up={o.kind === 'up'} role="option" aria-selected={o.path === s.path} title={o.path || tl('先頭のフォルダ')} onclick={() => choose(o)}>
                      <Icon name={o.kind === 'up' ? 'up' : o.kind === 'dir' ? 'folder' : isMarkdownName(o.path) ? 'fileMd' : 'file'} size={14} class={o.kind === 'dir' ? 'ic-folder' : ''} /><span class="oname">{o.name}</span>
                    </button>
                    {#if o.kind === 'dir'}
                      <button class="btn small picksub" title={tl('中を開かずに、フォルダ「{path}」を選びます', { path: o.path })} aria-label={tl('フォルダ「{name}」を選択', { name: o.name })} onclick={() => pickFolder(o.path)}>{tl('選択')}</button>
                    {/if}
                    </div>
                  {:else}
                    <div class="muted fempty">{busy || big ? tl('読み込み中…') : tl('条件に合うファイルはありません。拡張子・名前の絞り込みを確認してください')}</div>
                  {/each}
                  {#if options.length > SHOW_MAX}<div class="muted fempty">{tl('ほか {toLocaleString} 件。名前を入力して絞り込んでください', { toLocaleString: (options.length - SHOW_MAX).toLocaleString('ja-JP') })}</div>{/if}
                </div>
              </div>
            {/if}
          </div>
          {@render copy(k, 'file')}
        </div>
        {#if app.settings.gitlabOwnOnly && baseName(k)}
          <div class="field">
            <label for="gl-free-base-{k}" title={tl('このブランチに入っていないコミットだけを、下に出します')}>{tl('基準')}</label>
            <div class="basefield">
            <GitLabRefPicker id="gl-free-base-{k}" project={tab.project} value={baseName(k) ?? ''} label={tl('{p}の基準のブランチ', { p: NAMES[k] })} wide demo={!!tab.demo} onpick={(r) => setBase(k, r)} />
              <BaseHelp />
            </div>
          </div>
        {/if}
        <div class="field top">
          <span class="flabel">{tl('コミット')}</span>
          <div class="hist">
            <table class="commits" style:width="max(100%, {28 + freeCols.reduce((a, w) => a + (w || 100), 0)}px)">
              <colgroup><col style:width="28px" />{#each freeCols as w}<col style:width={w ? `${w}px` : null} />{/each}</colgroup>
              <thead><tr><th></th><th>{tl('ハッシュ')}{@render grip('free.hash')}</th><th>{tl('日時')}{@render grip('free.date')}</th><th>{tl('作成者')}{@render grip('free.author')}</th><th>{tl('内容')}{@render grip('free.text')}</th></tr></thead>
              <tbody>
                {#each commits[k] as c (c.id)}
                  <tr class:sel={s.sha === c.id} onclick={() => (s.sha = c.id)}>
                    <td><input type="radio" name="gl-free-sha-{k}" aria-label={tl('このコミットにする')} checked={s.sha === c.id} onchange={() => (s.sha = c.id)} /></td>
                    <td class="cut"><code>{c.shortId || c.id.slice(0, 8)}</code></td>
                    <td class="nowrap cut">{fmtDate(c.committedDate)}</td>
                    <td class="nowrap cut" title={c.authorName}>{c.authorName}</td>
                    <td class="title" title={c.title}>{c.title}</td>
                  </tr>
                {:else}
                  <tr><td colspan="5" class="muted pad">{s.dir && !s.path ? tl('リポジトリ全体は、ブランチの最新と比べます') : s.path ? (busy || loading[k] ? tl('読み込み中…') : missing[k] ? (s.dir ? tl('このブランチにこのフォルダはありません。もう片方にだけあるものとして比べます') : tl('このブランチにこのファイルはありません。上の［ファイル］で選び直してください')) : emptyOwn[k] && baseOf(k) ? tl('{baseOf} に入っていない変更が無いため、ブランチの最新と比べます', { baseOf: baseOf(k) }) : s.dir ? tl('このフォルダの履歴が無いため、ブランチの最新と比べます') : tl('選択中のファイルの履歴が、このブランチにありません')) : tl('ファイルを選ぶと、そのファイルを変更したコミットが新しい順に並びます')}</td></tr>
                {/each}
              </tbody>
            </table>
            {#if more[k].has}<button class="btn subtle small" onclick={() => loadCommits(k, more[k].page + 1)}>{tl('さらに読み込む')}</button>{/if}
          </div>
        </div>
      </section>
    {/each}
  </div>

  <div class="acts">
    <button class="btn primary" disabled={!ready || !!busy} onclick={compare}><Icon name={folders ? 'folderCompare' : 'compare'} size={16} />{folders ? tl('フォルダ比較') : tl('比較')}</button>
    <button class="btn" disabled={!!busy || loading.l || loading.r} onclick={swap} title={tl('左右の指定を入れ替えます')}><Icon name="swap" size={16} />{tl('左右入れ替え')}</button>
    <span class="muted small">
      {#if mixed}{tl('片方がファイル、もう片方がフォルダです。左右ともファイル、または左右ともフォルダを選んでください')}
      {:else if folders && tab.free}
        <code>{tab.free.l.ref}</code>{#if tab.free.l.sha}@<code>{tab.free.l.sha.slice(0, 8)}</code>{/if}:{tab.free.l.path || '/'} ⇔ <code>{tab.free.r.ref}</code>{#if tab.free.r.sha}@<code>{tab.free.r.sha.slice(0, 8)}</code>{/if}:{tab.free.r.path || '/'}
      {:else if ready && tab.free}
        <code>{tab.free.l.ref}</code>{#if tab.free.l.sha}@<code>{tab.free.l.sha.slice(0, 8)}</code>{/if}:{tab.free.l.path} ⇔ <code>{tab.free.r.ref}</code>{#if tab.free.r.sha}@<code>{tab.free.r.sha.slice(0, 8)}</code>{/if}:{tab.free.r.path}
      {:else}{tl('左右それぞれ、ブランチ → ファイル（またはフォルダ）→ コミットの順に選んでください')}{/if}
    </span>
  </div>
</div>

<style>
  /* スクロールは外側（GitLab の画面全体）と、コミットの一覧の中だけ */
  .free {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .sides {
    /* 高さが足りなければ全体をスクロールさせ、欄どうしを重ねない。コミットが多くても伸ばさない（min-height） */
    flex: 1 0 340px;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: 10px;
  }
  /* 狭いときは上下に並べる */
  @container (max-width: 690px) {
    .sides {
      flex-basis: 690px;
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    min-width: 0;
    min-height: 0;
  }
  h3 {
    margin: 0;
    font-size: 14px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .lr {
    display: inline-block;
    padding: 0 6px;
    border-radius: 4px;
    background: var(--brand-bg2);
    color: var(--brand-fg);
    font-size: 12px;
  }
  .field {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }
  /* 右端に［右へ］［左へ］を置く欄 */
  .field.cp {
    grid-template-columns: 64px minmax(0, 1fr) auto;
  }
  .cpy {
    flex: none;
    gap: 4px;
    font-weight: 400;
  }
  .sp {
    flex: 1;
  }
  .field.top {
    flex: 1;
    min-height: 0;
    grid-template-rows: minmax(0, 1fr);
    align-items: start;
  }
  /* ［基準］の欄の右に「？」を置く */
  .basefield {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .basefield > :global(:first-child) {
    flex: 1;
    min-width: 0;
  }
  .field label,
  .flabel {
    font-size: 12px;
    color: var(--fg2);
  }
  .fpick {
    position: relative;
    display: flex;
    min-width: 0;
  }
  .fbtn {
    flex: 1;
    min-width: 0;
    height: 32px;
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
    cursor: pointer;
  }
  .fname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .shade {
    position: fixed;
    inset: 0;
    z-index: 49;
  }
  .flist {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    right: 0;
    min-width: 320px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px;
    box-shadow: var(--shadow16);
  }
  .fhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px;
    font-size: 12px;
  }
  .fopts {
    max-height: 320px;
    overflow: auto;
  }
  .crumb {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* フォルダを選ぶボタン：一覧の上に幅いっぱいで出す（見落とさないように） */
  .pickdir {
    width: 100%;
    min-width: 0;
    flex: none;
  }
  .pname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 400;
  }
  .frow {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-right: 2px;
  }
  .picksub {
    flex: none;
    color: var(--brand-fg);
    border-color: var(--brand-stroke);
  }
  .oname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fopt {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    text-align: left;
    border: 0;
    background: transparent;
    color: var(--fg1);
    padding: 4px 8px;
    border-radius: var(--radius-m);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 12px;
  }
  .fopt:hover,
  .fopt.focus {
    background: var(--bg-hover);
  }
  .fopt.cur {
    font-weight: 600;
  }
  .fempty {
    padding: 6px 8px;
    font-size: 12px;
  }
  .hist {
    height: 100%;
    overflow: auto;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-m);
  }
  .commits {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
    table-layout: fixed;
  }
  .commits td.cut {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .commits th {
    white-space: nowrap;
    position: sticky;
    top: 0;
    background: var(--bg2);
    text-align: left;
    font-weight: 600;
    padding: 4px 6px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .commits td {
    padding: 3px 6px;
    border-top: 1px solid var(--stroke3);
  }
  .commits tr {
    cursor: pointer;
  }
  .commits tr.sel td {
    background: var(--brand-bg2);
  }
  .commits .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .nowrap {
    white-space: nowrap;
  }
  .pad {
    padding: 10px 6px;
  }
  /* 比較ボタンは、スクロールしても常に下に出す（外側の余白 12px のぶんも背景で隠す） */
  .acts {
    position: sticky;
    bottom: -12px;
    z-index: 20;
    margin: 0 0 -12px;
    padding: 8px 0 12px;
    background: var(--bg3);
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .small {
    font-size: 12px;
  }
  .opts {
    align-self: flex-start;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 26px;
  }
  .chk {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .err {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--danger, #c50f1f);
    font-size: 13px;
  }
</style>
