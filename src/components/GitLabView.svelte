<script lang="ts">
  /**
   * GitLab 画面：リポジトリ上のファイルの版どうし、またはマージリクエストの変更前後を比較する。
   * - 接続先は設定の GitLab の URL だけ。初回の通信の前に Rust 側の承認ダイアログが出る
   * - フォルダツリーは開いたフォルダの 1 階層ずつ取得する（clone しない・全体を読まない）
   * - フォルダ比較は、比べるフォルダ以下の一覧だけを取得する（ファイルの中身は取得しない）
   * - 取得した内容はタブに保持し、タブを切り替えても再取得しない
   */
  import { collator, frozen } from '../lib/bulk';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { api, gitlabDocPath, NULL_SHA } from '../lib/api';
  import { createGitLabJob } from '../lib/gitlabJob';
  import { appendNew } from '../lib/gitlabPaging';
  import { app, type GitLabTab, type ViewController } from '../lib/state/app.svelte';
  import type { GitLabMergeRequest, GitLabMrChange, GitLabMrThread, GitLabStatus, GitLabTreeItem } from '../lib/types';
  import { extMatches, filterTree, isMarkdownName, nameMatcher, type ExtFilter } from '../lib/fileFilter';
  import FileFilterBar from './FileFilterBar.svelte';
  import GraphCell from './GraphCell.svelte';
  import { branchCommits, dateOrder, graphColor, labelColor, layoutGraph, simplifyGraph } from '../lib/gitGraph';
  import { emptyCommitFilter, fmtCommitDate, isFiltering, matchCommit, type CommitFilter } from '../lib/commitFilter';
  import { dragColumn } from '../lib/colWidths';
  import { changeKind, changeKindLabel, changeLabel, mrChangesCsv, mrCsvFileName } from '../lib/gitlabCsv';
  import { mrCompareFolder, parentFolder } from '../lib/gitlabFolder';
  import { baseFor, defaultSides, forgetHistory, historyBase, noOwnCommits, pathMissing, pruneBases, recallHistory, rememberHistory, saveBase } from '../lib/gitlabHistory';
  import { GITLAB_SPLIT_DEFAULT } from '../lib/settings';
  import { dragSplitX } from '../lib/splitDrag';
  import Icon from './Icon.svelte';
  import ComboInput from './ComboInput.svelte';
  import GitLabProjectPicker from './GitLabProjectPicker.svelte';
  import GitLabFreeCompare from './GitLabFreeCompare.svelte';
  import GitLabRefPicker, { forgetBranches, rememberBranches } from './GitLabRefPicker.svelte';
  import BaseHelp from './BaseHelp.svelte';
  import type { LoadProgress as Progress } from '../lib/progress';
  import { countByFile, generalThreads, mrThreadRows, type MrThreadRow } from '../lib/mrComments';
  import MrCommentList from './MrCommentList.svelte';
  import PreviewPane, { type DocInput } from './PreviewPane.svelte';
  import CodeDiffView from './CodeDiffView.svelte';
  import { i18n, tl } from '../lib/i18n.svelte';
  import { gitLensItems, loadSideNotes, noteText, noteTitle, notesOn, oldDepth, rangeNotes, rememberRange, type RangeNotes, type SideNotes } from '../lib/commitNotes';
  import { sampleMrBlame, sampleMrBlameOld, sampleMrNotes } from '../lib/gitlabSample';

  let { tab }: { tab: GitLabTab } = $props();

  // MR プレビューの差分の移動（Alt+↓ / Alt+↑ / Alt+Home / Alt+End）。出ているプレビュー（見た目・コード）へ渡す
  // 見た目とコードを切り替えると、部品の作成と破棄の順が前後するので、別々に覚えて今の表示のほうを使う
  let pvCtl: ViewController | null = null;
  let codeCtl: ViewController | null = null;
  const setPvCtl = (c: ViewController | null) => (pvCtl = c);
  const setCodeCtl = (c: ViewController | null) => (codeCtl = c);
  const prevCtlOf = () => (prevAsCode ? codeCtl : pvCtl);
  const mrCtl: ViewController = {
    next: () => stepDiff(1),
    prev: () => stepDiff(-1),
    first: () => prevCtlOf()?.first(),
    last: () => prevCtlOf()?.last(),
    current: () => prevCtlOf()?.current(),
  };
  /**
   * Alt+↓ / Alt+↑：次・前の差分へ。端の差分（差分が無い・開けないファイルも）からは、設定に合わせて
   * 次のファイルの最初の差分・前のファイルの最後の差分へ進む（既定）か、同じファイルの反対の端へ戻る
   */
  function stepDiff(dir: 1 | -1) {
    const c = prevCtlOf();
    const shown = !!prevChange;
    const edge = dir > 0 ? c?.atEnd?.() : c?.atStart?.();
    if (c && !(shown && (edge ?? false))) return dir > 0 ? c.next() : c.prev();
    if (!shown) return;
    if (app.settings.gitlabMrDiffEnd === 'top') return dir > 0 ? c?.first() : c?.last();
    if (dir > 0 && selectedChange >= changes.length - 1) return app.toast(tl('最後のファイルです'), 'info', 1500);
    if (dir < 0 && selectedChange <= 0) return app.toast(tl('最初のファイルです'), 'info', 1500);
    openAt = dir > 0 ? 'first' : 'last';
    selectRow(selectedChange + dir);
  }
  /** 次・前のファイルへ進んだので、開いたら最初（前へ戻ったときは最後）の差分を出す */
  let openAt: 'first' | 'last' | null = null;
  function openedEdge() {
    const at = openAt;
    if (!at) return;
    openAt = null;
    queueMicrotask(() => (at === 'first' ? prevCtlOf()?.first() : prevCtlOf()?.last()));
  }
  onMount(() => app.controllers.set(tab.id, mrCtl));
  onDestroy(() => {
    if (app.controllers.get(tab.id) === mrCtl) app.controllers.delete(tab.id);
  });

  /** 履歴の［左］［右］の列の幅（英語などは文字が長い） */
  const lrWidth = $derived(i18n.lang === 'ja' ? '32px' : '56px');
  let status = $state<GitLabStatus | null>(null);
  let showConn = $state(false);
  let authMode = $state<'token' | 'password'>('token');
  let token = $state('');
  let username = $state('');
  let password = $state('');
  let clientSecret = $state('');
  let checkMsg = $state('');
  let busy = $state('');
  /** 大量に取得しているときの進み具合（プログレスバーと［中止］を出す） */
  let big = $state<{ label: string; p: Progress | null } | null>(null);
  let error = $state('');
  let branches = $state<string[]>([]);
  /** ブランチの候補一覧（入力欄の下に出す） */
  let refOpen = $state(false);
  let refQuery = $state('');
  let refFocus = $state(-1);
  /** 一覧の取得上限に達したときだけ、入力した名前で GitLab に問い合わせた結果 */
  let refSearch = $state<string[] | null>(null);
  let refTimer: ReturnType<typeof setTimeout> | undefined;
  /** GitLab から一度に取る件数の上限（Rust 側 MAX_PAGES × 100） */
  const BRANCH_LIMIT = 5000;
  let selectedChange = $state(-1);
  /** MR の右の欄：変更ファイルか、取得したコメントか（タブに覚える） */
  const mrView = $derived(tab.mrView ?? 'files');
  /** 拡張子の絞り込み（設定に保存）と名前の絞り込み（ツリー・変更ファイル一覧で別々） */
  const ext = $derived(app.settings.gitlabFilter);
  const setExt = (f: ExtFilter) => app.update('gitlabFilter', f);
  let treeName = $state('');
  let mrName = $state('');
  let urlInput = $state(app.settings.gitlabUrl);

  // ステータスバーの「外部通信」表示に、GitLab への通信を承認済みかを伝える
  $effect(() => {
    if (status) app.gitlabApproved = status.approved;
  });

  /** ツアー・使い方用のサンプル画面（通信しない） */
  const demo = $derived(!!tab.demo);
  const authed = $derived(!!status && (status.tokenSaved || status.loggedIn));
  const ready = $derived(demo || (!!status?.configured && authed));
  const isMd = (p: string) => isMarkdownName(p);
  /** 中身を読んでも文字として見られないファイル。MR のプレビューでは取りに行かない（通信を減らす） */
  const BINARY_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'ico', 'webp', 'tif', 'tiff', 'psd', 'ai', 'pdf', 'zip', '7z', 'gz', 'tgz', 'tar', 'rar', 'jar', 'war', 'class', 'exe', 'dll', 'so', 'dylib', 'lib', 'obj', 'o', 'a', 'pdb', 'bin', 'dat', 'iso', 'msi', 'xls', 'xlsx', 'xlsm', 'doc', 'docx', 'ppt', 'pptx', 'vsdx', 'mp3', 'mp4', 'wav', 'avi', 'mov', 'ttf', 'otf', 'woff', 'woff2', 'eot', 'db', 'sqlite', 'mdb', 'accdb']);
  const isBinaryPath = (p: string) => BINARY_EXTS.has(p.slice(p.lastIndexOf('.') + 1).toLowerCase());

  onMount(async () => {
    if (tab.demo) return;
    await refreshStatus();
    if (!ready) showConn = true;
    // タブを切り替えて戻ってきたとき：選んであった MR の先読み済みの印を出し直す（手元にある分は受け取らない。残りは続きから）
    else if (tab.mr) void startPrefetch();
  });

  async function refreshStatus() {
    try {
      status = await api.gitlabStatus();
    } catch (e) {
      error = String(e);
    }
  }

  /** 通信する処理の共通部分（実行中表示とエラー表示） */
  async function run<T>(label: string, f: () => Promise<T>): Promise<T | undefined> {
    if (demoOnly()) return undefined;
    const my = epoch;
    const n = ++runSeq;
    busy = label;
    error = '';
    try {
      const r = await f();
      return my === epoch ? r : undefined;
    } catch (e) {
      if (my === epoch) error = String(e).replace(/^Error: /, '');
      return undefined;
    } finally {
      // 取得が重なったときは、後から頼んだほうが終わるまで［中止］を出しておく（GitLab へは頼んだ順に 1 つずつ送る）
      if (my === epoch && n === runSeq) busy = '';
      refreshStatus();
    }
  }
  /** ［中止］を押すたびに増える。増えていたら、前に頼んだ取得の結果は使わない */
  let epoch = 0;
  /** 取得を頼んだ回数 */
  let runSeq = 0;

  /** 件数の多い取得（中止できる）。新しく始めると前の取得は中止し、中止・置き換えられた取得の結果は捨てる */
  const job = createGitLabJob();
  async function runBig<T>(label: string, f: (op: number, on: (p: Progress) => void) => Promise<T>): Promise<T | undefined> {
    if (demoOnly()) return undefined;
    const op = job.start();
    big = { label, p: null };
    busy = label;
    error = '';
    try {
      const r = await f(op, (p) => {
        if (job.isCurrent(op) && big) big.p = p;
      });
      return job.isCurrent(op) ? r : undefined;
    } catch (e) {
      if (job.isCurrent(op)) error = String(e).replace(/^Error: /, '');
      return undefined;
    } finally {
      if (job.isCurrent(op)) {
        job.end(op);
        big = null;
        busy = '';
        refreshStatus();
      }
    }
  }

  // 進み具合はステータスバーに出す（ここに出すと下の一覧がずれる）
  $effect(() => {
    app.setLoad(tab.id, busy ? { label: big?.label ?? busy, p: big?.p ?? null, cancel: cancelLoad } : null);
    return () => app.setLoad(tab.id, null);
  });

  /** ［中止］：画面はすぐ操作できるようにする（通信中の 1 回分は裏で終わり、その結果は捨てる） */
  function cancelLoad() {
    if (!job.cancel() && !busy) return;
    epoch++;
    // MR の読み込みを止めたら、前に選んでいた MR の表示に戻す
    mrLoading = null;
    big = null;
    busy = '';
    app.toast(tl('取得を中止しました'), 'info', 2500);
  }

  /** サンプル画面では通信する操作をしない */
  function demoOnly(): boolean {
    if (!tab.demo) return false;
    app.toast(tl('ツアー用のサンプルです（GitLab とは通信しません）'), 'info', 2500);
    return true;
  }

  // ------------------------------------------------------------------ 接続設定
  async function saveUrl() {
    const v = urlInput.trim().replace(/\/+$/, '');
    if (v === app.settings.gitlabUrl) return;
    app.settings.gitlabUrl = v;
    // Rust 側が URL を読むので、すぐに保存する
    await app.saveSettingsNow();
    urlInput = v;
    checkMsg = '';
    await refreshStatus();
  }

  async function saveToken() {
    await saveUrl();
    const r = await run(tl('保存中'), () => api.gitlabSaveToken(token));
    token = '';
    if (r) {
      status = r;
      app.toast(tl('アクセストークンを Windows の資格情報マネージャーに保存しました'), 'success');
    }
  }

  async function deleteToken() {
    if (!(await app.confirm(tl('アクセストークンを削除しますか？'), tl('Windows の資格情報マネージャーから削除します'), tl('削除')))) return;
    // 失敗したときは、画面の上にエラーを出す
    const r = await run(tl('削除中'), () => api.gitlabDeleteToken());
    if (r) status = r;
  }

  async function login() {
    await saveUrl();
    if (app.settings.gitlabClientId !== app.settings.gitlabClientId.trim()) app.update('gitlabClientId', app.settings.gitlabClientId.trim());
    const r = await run(tl('ログイン中'), () => api.gitlabLogin(username, password, app.settings.gitlabClientId, clientSecret));
    password = '';
    clientSecret = '';
    if (r) {
      status = r;
      app.toast(tl('{loginUser} としてログインしました（アプリを閉じるまで有効）', { loginUser: r.loginUser }), 'success');
    }
  }

  async function logout() {
    const r = await run(tl('ログアウト中'), () => api.gitlabLogout());
    if (r) status = r;
  }

  async function check() {
    await saveUrl();
    const r = await run(tl('接続を確認中'), () => api.gitlabCheck());
    checkMsg = r ? tl('接続できました：GitLab {p}／ユーザー {p2}（{username}）', { p: r.version || tl('（バージョン不明）'), p2: r.name || r.username, username: r.username }) : '';
  }

  // ------------------------------------------------------------------ プロジェクト
  async function openProject() {
    const p = tab.project.trim().replace(/^\/+|\/+$/g, '');
    if (!p) return (error = tl('プロジェクトを入力してください（例：group/subgroup/repo）'));
    const info = await run(tl('プロジェクトを確認中'), () => api.gitlabProject(p));
    if (!info) return;
    tab.project = info.pathWithNamespace || p;
    tab.ref = info.defaultBranch ?? 'main';
    tab.base = tab.ref;
    tab.tree = {};
    tab.expanded = [];
    tab.commits = [];
    tab.commitsBase = undefined;
    forgetHistory();
    // 前のプロジェクトのコミットは選べないので外す
    tab.leftRef = '';
    tab.rightRef = '';
    tab.mrs = null;
    tab.mr = null;
    tab.graph = undefined;
    tab.heads = {};
    // 左右を個別に指定：前のプロジェクトのブランチ・ファイル・コミットは使えないので、新しいプロジェクトの既定のブランチから選び直す
    tab.free = { l: { ref: tab.ref, path: '', sha: '' }, r: { ref: tab.ref, path: '', sha: '' } };
    freeView?.reset();
    app.update('gitlabProjects', [tab.project, ...app.settings.gitlabProjects.filter((x) => x !== tab.project)].slice(0, 10));
    showConn = false;
    // 使い始められるものから順に取る（ブランチは多いと何回にも分かれるので後。途中で中止されたら続きは取らない）。
    // 左右を個別に指定の画面では MR の一覧は使わない（マージリクエストの画面を開いたときに取る）
    const my = epoch;
    if (tab.mode === 'file') await loadTree('');
    else if (tab.mode === 'mr') await loadMrs();
    if (my !== epoch) return;
    await loadBranches();
    if (my === epoch && tab.mode === 'file' && tab.histView === 'graph') await loadGraph();
  }

  /** 左右を個別に指定の画面（［更新］で取り直してもらう） */
  let freeView = $state<{ reload: () => void; reset: () => void } | undefined>();

  /**
   * ［更新］：今の画面に出ているものを GitLab から取り直す（ブランチに新しいコミットが入ったとき用）。
   * 自動では取り直さない。読み直すのは画面に出ているものだけ（サーバーに負担をかけない）
   */
  async function reloadAll() {
    if (demoOnly() || !ready || !tab.project.trim() || !!busy) return;
    forgetBranches();
    forgetHistory();
    const my = epoch;
    await loadBranches();
    if (my !== epoch) return;
    if (tab.mode === 'file') {
      // 開いているフォルダだけ読み直す（無くなったフォルダは閉じる）
      const opened = ['', ...tab.expanded.filter((p) => tab.tree[p])];
      tab.tree = {};
      busy = tl('フォルダを取得中');
      try {
        for (const p of opened) {
          try {
            const r = await api.gitlabTree(tab.project, tab.ref, p);
            if (my !== epoch) return;
            tab.tree[p] = r;
          } catch {
            if (my !== epoch) return;
            tab.expanded = tab.expanded.filter((x) => x !== p);
          }
        }
      } finally {
        if (my === epoch) busy = '';
      }
      if (tab.filePath.trim()) {
        const keep = [tab.leftRef, tab.rightRef];
        await loadHistory();
        if (tab.commits.some((c) => c.id === keep[0])) tab.leftRef = keep[0];
        if (tab.commits.some((c) => c.id === keep[1])) tab.rightRef = keep[1];
      }
      if (tab.histView === 'graph' && tab.graph) await loadGraph();
    } else if (tab.mode === 'free') {
      if (!(await freeView?.reload())) return;
    } else {
      await loadMrs();
      if (tab.mr) await openMr(tab.mr.mr.iid);
    }
    if (!error && my === epoch) app.toast(tl('GitLab から取り直しました'), 'success', 2000);
  }
  // F5・ツール バーの［再読み込み］も、この画面の［更新］と同じ
  let seenVersion = untrack(() => tab.version);
  $effect(() => {
    if (tab.version === seenVersion) return;
    seenVersion = tab.version;
    untrack(() => void reloadAll());
  });

  async function loadBranches() {
    const r = await run(tl('ブランチを取得中'), () => api.gitlabBranches(tab.project, ''));
    if (!r) return;
    branches = r.map((b) => b.name);
    rememberBranches(tab.project, branches);
    if (r.length < BRANCH_LIMIT) {
      if (!branches.includes(tab.base ?? '')) tab.base = r.find((b) => b.default)?.name;
      // 覚えていた基準のブランチが消されていたら、既定のブランチに戻す
      const kept = pruneBases(app.settings.gitlabBases, tab.project, branches);
      if (kept !== app.settings.gitlabBases) app.update('gitlabBases', kept);
    }
    refSearch = null;
    const heads: Record<string, string[]> = {};
    for (const b of r) if (b.commit?.id) (heads[b.commit.id] ??= []).push(b.name);
    tab.heads = heads;
  }

  // ------------------------------------------------------------------ ブランチの流れ（すべてのブランチのコミット）
  async function loadGraph(more = false) {
    const page = more ? (tab.graphPage ?? 1) + 1 : 1;
    const r = await run(tl('ブランチの流れを取得中'), () => api.gitlabAllCommits(tab.project, page));
    if (!r) return;
    // 前のページと重なったコミットは入れない。新しいコミットが 1 件も無ければ、続きは無いとみなす
    const g = more ? appendNew(tab.graph ?? [], r.commits) : { list: r.commits, added: r.commits.length };
    // GitLab は日時の順に返さないことがあるので、新しい順（子は親より上）にそろえる
    tab.graph = dateOrder(g.list);
    tab.graphMore = r.hasMore && g.added > 0;
    tab.graphPage = page;
  }

  function setHistView(v: 'file' | 'graph') {
    tab.histView = v;
    if (v === 'graph' && !tab.graph && tab.project && tab.ref) loadGraph();
  }

  // ------------------------------------------------------------------ 絞り込み（読み込んだ分の中で。通信しない）
  const NO_FILTER = emptyCommitFilter();
  const filter = $derived(tab.histFilter ?? NO_FILTER);
  const filtering = $derived(isFiltering(tab.histFilter));
  function setFilter(k: keyof CommitFilter, v: string) {
    tab.histFilter = { ...filter, [k]: v };
  }
  const histRows = $derived(filtering ? tab.commits.filter((c) => matchCommit(c, filter)) : tab.commits);

  /** 選択中のファイルを変更したコミット（今のブランチの履歴。● で示す） */
  const fileCommitIds = $derived(new Set(tab.commits.map((c) => c.id)));

  /** ブランチの流れ：出すコミット（絞り込み）と図の配置。隠したコミットを飛ばして線をつなぎ直す */
  const graphView = $derived.by(() => {
    const all = tab.graph ?? [];
    const heads = tab.heads ?? {};
    // 選択中のブランチのみ：そのブランチに含まれるコミット（先頭から親をすべてたどったもの。git log ブランチ名 と同じ）
    const only = app.settings.gitlabGraphOnly && tab.ref ? branchCommits(all, heads, tab.ref) : null;
    const shown = only ? all.filter((c) => only.has(c.id)) : all;
    const keep = filtering || only ? new Set(shown.filter((c) => !filtering || matchCommit(c, filter, heads[c.id])).map((c) => c.id)) : null;
    const s = keep ? simplifyGraph(all, keep, heads) : { commits: all, heads };
    return { commits: s.commits, layout: layoutGraph(s.commits, s.heads, app.settings.gitlabGraphPin ? tab.ref : '') };
  });

  // ------------------------------------------------------------------ 列の幅（見出しの右端をドラッグ）
  /** ドラッグ中の幅（離すまで設定には書かない） */
  let liveCol = $state<{ key: string; w: number } | null>(null);
  /** ドラッグを始めたときの各列の幅（ドラッグ中は「残りの幅いっぱい」の列を動かさない） */
  let frozenCols: Record<string, number> | null = null;
  /** 列の幅（px）。0 は「残りの幅いっぱい」 */
  const colW = (key: string, def: number) => (liveCol?.key === key ? liveCol.w : (app.settings.gitlabColWidths[key] ?? def));
  /** 幅いっぱいの列の最小の幅 */
  const FILL_MIN = 220;
  /**
   * 列の幅をすべて px で決める。幅いっぱいの列（0）は、表の外枠の幅 avail から、ほかの列と extra（左右の列など）を引いた残り。
   * どの列も px にしておき、余りは最後の空の列が受けるので、ドラッグした境目がマウスに付いてくる
   * （幅の決まっていない列が無いと、表が余りを全部の列に割り振り、境目がずれる）
   */
  function fitCols(cols: [string, number][], avail: number, extra = 0): number[] {
    const ws = cols.map(([k, d]) => colW(k, d));
    const rest = Math.max(FILL_MIN, Math.floor(avail - extra - ws.reduce((a, w) => a + w, 0)));
    return ws.map((w, i) => w || (liveCol ? (frozenCols?.[cols[i][0]] ?? rest) : rest));
  }
  /** 図の列の既定の幅：図がちょうど入る幅 */
  const flowW = $derived(Math.min(400, Math.max(112, 32 + (graphView.layout.maxWidth - 1) * 14)));
  function startCol(e: PointerEvent, key: string) {
    const th = (e.currentTarget as HTMLElement).closest('th');
    if (!th) return;
    frozenCols = {};
    for (const g of th.parentElement?.querySelectorAll<HTMLElement>('.colgrip[data-col]') ?? []) frozenCols[g.dataset.col!] = Math.round(g.closest('th')!.getBoundingClientRect().width);
    dragColumn(
      e,
      th.getBoundingClientRect().width,
      (w) => (liveCol = { key, w }),
      (w) => {
        app.update('gitlabColWidths', { ...app.settings.gitlabColWidths, [key]: w });
        liveCol = null;
        frozenCols = null;
      },
    );
  }
  function resetCol(key: string) {
    const rest = { ...app.settings.gitlabColWidths };
    delete rest[key];
    app.update('gitlabColWidths', rest);
  }
  /** 表の幅：列の幅の合計。画面より狭ければ画面の幅（余りは最後の空の列） */
  const tableW = (ws: number[], extra = 0) => `max(100%, ${ws.reduce((a, w) => a + w, extra)}px)`;
  /** 左右の選択の列の幅（px） */
  const lrPx = $derived(i18n.lang === 'ja' ? 32 : 56);
  /** 表の外枠の幅（幅いっぱいの列を求める） */
  let histWrapW = $state(800);
  let mrWrapW = $state(800);
  const histCols = $derived(fitCols([['hist.hash', 96], ['hist.date', 150], ['hist.author', 120], ['hist.text', 0]], histWrapW, lrPx * 2));
  const graphCols = $derived(fitCols([['graph.flow', flowW], ['graph.text', 0], ['graph.date', 150], ['graph.author', 120]], histWrapW, lrPx * 2));


  // ------------------------------------------------------------------ フォルダツリー
  async function loadTree(path: string) {
    const { project, ref } = tab;
    const r = await run(tl('フォルダを取得中'), () => api.gitlabTree(project, ref, path));
    // 待っている間にプロジェクト・ブランチを選び直したら、古い結果は捨てる
    if (r && tab.project === project && tab.ref === ref) tab.tree[path] = r;
  }

  // ------------------------------------------------------------------ ブランチの候補
  const refList = $derived.by(() => {
    const q = refQuery.trim().toLowerCase();
    const src = refSearch && q ? refSearch : branches;
    return q ? src.filter((b) => b.toLowerCase().includes(q)) : src;
  });

  /** 一覧を開いたら絞り込み欄にすぐ入力できるようにする */
  const focusNow = (el: HTMLInputElement) => void requestAnimationFrame(() => el.focus());

  /** ブランチは一覧から選ぶだけ（手入力しない）。一覧の中の欄で絞り込む */
  async function openRefList() {
    refQuery = '';
    refSearch = null;
    refFocus = Math.max(0, branches.indexOf(tab.ref));
    refOpen = true;
    // サンプル画面は通信せず、サンプルのブランチを並べる
    if (!branches.length && tab.demo) branches = [...new Set([tab.ref, ...Object.values(tab.heads ?? {}).flat()])];
    else if (!branches.length) await loadBranches();
  }

  function closeRefList() {
    refOpen = false;
    clearTimeout(refTimer);
  }

  function onRefInput() {
    refFocus = 0;
    // 全件を取り切れていない大きなリポジトリだけ、入力した名前で GitLab に問い合わせる
    clearTimeout(refTimer);
    if (branches.length < BRANCH_LIMIT || !refQuery.trim()) return (refSearch = null);
    const q = refQuery.trim();
    refTimer = setTimeout(async () => {
      const r = await run(tl('ブランチを検索中'), () => api.gitlabBranches(tab.project, q));
      if (r && refQuery.trim() === q) refSearch = r.map((b) => b.name);
    }, 400);
  }

  function pickRef(name: string) {
    closeRefList();
    if (name === tab.ref) return;
    tab.ref = name;
    changeRef();
  }

  function onRefKey(e: KeyboardEvent) {
    const n = Math.min(refList.length, 300);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) refFocus = e.key === 'ArrowDown' ? (refFocus + 1) % n : (refFocus - 1 + n) % n;
      document.getElementById(`gl-ropt-${refFocus}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const b = refList[Math.min(Math.max(refFocus, 0), n - 1)];
      if (b) pickRef(b);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeRefList();
      document.getElementById('gl-ref')?.focus();
    }
  }

  /** ブランチを変えたら、ツリーと履歴をそのブランチのものに取り直す */
  async function changeRef() {
    tab.tree = {};
    tab.expanded = [];
    clearHistory();
    if (!tab.project) return;
    await loadTree('');
    if (tab.filePath.trim()) await loadHistory();
  }

  /** 履歴と、そこで選んだ左右の版を空にする */
  function clearHistory() {
    tab.commits = [];
    tab.commitsMore = false;
    tab.commitsPage = 1;
    tab.commitsBase = undefined;
    missing = false;
    tab.leftRef = '';
    tab.rightRef = '';
  }

  async function toggle(item: GitLabTreeItem) {
    // フォルダには履歴が無いので、前に選んだファイルの履歴は消す
    if (tab.filePath) {
      tab.filePath = '';
      clearHistory();
    }
    const i = tab.expanded.indexOf(item.path);
    if (i >= 0) tab.expanded.splice(i, 1);
    else {
      tab.expanded.push(item.path);
      if (!tab.tree[item.path]) await loadTree(item.path);
    }
  }

  /** 表示する行（開いているフォルダの中身を並べる） */
  const rows = $derived(
    filterTree(
      '',
      (k) => tab.tree[k],
      (it: GitLabTreeItem) => ({ key: it.path, name: it.name, isDir: it.kind === 'tree' }),
      (k) => tab.expanded.includes(k),
      ext,
      treeName,
    ),
  );

  async function pickFile(path: string) {
    tab.filePath = path;
    await loadHistory();
  }

  function treeMenu(e: MouseEvent, it: GitLabTreeItem) {
    if (it.kind === 'tree') {
      e.preventDefault();
      app.openMenu(e.clientX, e.clientY, [{ label: tl('フォルダ比較（左右のコミット）'), icon: 'folderCompare', action: () => compareFolderAt(it.path) }]);
      return;
    }
    if (it.kind !== 'blob') return;
    e.preventDefault();
    app.openMenu(e.clientX, e.clientY, [
      { label: tl('履歴表示'), icon: 'compare', action: () => pickFile(it.path) },
      { label: tl('プレビュー（{ref}）', { ref: tab.ref }), icon: 'book', action: () => previewAt(tab.ref, it.path) },
    ]);
  }

  // ------------------------------------------------------------------ 履歴と比較
  /** ［このブランチのみ］の基準（絞り込まないなら null） */
  const baseName = $derived(baseFor(app.settings.gitlabBases, tab.project, tab.ref, tab.base));
  const histBase = $derived(historyBase(app.settings.gitlabOwnOnly, tab.ref, baseName));
  /** 選択中のファイルが、このブランチに無い */
  let missing = $state(false);

  function setBase(name: string) {
    app.update('gitlabBases', saveBase(app.settings.gitlabBases, tab.project, tab.ref, name, false));
    void syncHistory();
  }

  /** ［このブランチのみ］・基準を変えたら、出している履歴を出し直す（取ったことがあれば通信しない） */
  async function syncHistory() {
    if (tab.demo || busy || tab.commitsBase === undefined || tab.commitsBase === histBase || !tab.filePath.trim()) return;
    await loadHistory(false, true);
  }

  /** reuse：前に取った履歴があればそれを出す */
  async function loadHistory(more = false, reuse = false) {
    const path = tab.filePath.trim();
    if (!path) return (error = tl('ファイルのパスを指定してください'));
    const { project, ref } = tab;
    const base = histBase;
    const page = more ? tab.commitsPage + 1 : 1;
    // 別のファイルの履歴を出したまま待たない（取得に失敗しても、前のファイルの履歴が残らない）
    if (!more) clearHistory();
    const had = reuse && !more ? recallHistory(project, ref, path, base) : undefined;
    if (had) {
      error = '';
      tab.commits = had.commits;
      tab.commitsMore = had.more;
      tab.commitsPage = had.page;
    } else {
      const r = await run(tl('履歴を取得中'), () => api.gitlabFileCommits(project, ref, path, page, base));
      // 待っている間にプロジェクト・ブランチ・ファイルを選び直したら、古い結果は捨てる
      if (!r || tab.project !== project || tab.ref !== ref || tab.filePath.trim() !== path || histBase !== base) return;
      const c = more ? appendNew(tab.commits, r.commits) : { list: r.commits, added: r.commits.length };
      tab.commits = dateOrder(c.list);
      tab.commitsMore = r.hasMore && c.added > 0;
      tab.commitsPage = page;
      rememberHistory(project, ref, path, base, { commits: tab.commits, more: tab.commitsMore, page });
    }
    tab.commitsBase = base;
    if (!more) {
      // 既定：1 つ前の版 ⇔ 最新の版
      const none = tab.commits.length === 0;
      if (none && base !== null) {
        // ［このブランチのみ］で 1 件も無い：変更が無いのか、ファイル自体が無いのか
        const gone = await pathMissing(project, ref, path, tab.tree[parentFolder(path)]?.map((x) => x.path), async () => {
          const r = await run(tl('履歴を取得中'), () => api.gitlabFileCommits(project, ref, path, 1, null));
          return r && { commits: dateOrder(r.commits), more: r.hasMore, page: 1 };
        });
        if (tab.project !== project || tab.ref !== ref || tab.filePath.trim() !== path || histBase !== base) return;
        missing = gone;
      }
      const d = missing ? { left: '', right: '' } : defaultSides(tab.commits, base, ref);
      tab.rightRef = d.right;
      tab.leftRef = d.left;
      if (none && (base === null || missing)) error = tl('選択中のファイルの履歴が、このブランチにありません（パスを確認してください）');
    }
  }

  /** ブランチ名・タグ・短いハッシュを完全なハッシュにする */
  async function resolveSha(ref: string): Promise<string> {
    const r = ref.trim();
    if (/^[0-9a-f]{40}$|^[0-9a-f]{64}$/i.test(r)) return r.toLowerCase();
    const c = await api.gitlabResolve(tab.project, r);
    return c.id;
  }

  async function compareVersions() {
    if (demoOnly()) return;
    const path = tab.filePath.trim();
    if (!path || !tab.leftRef.trim() || !tab.rightRef.trim()) return (error = tl('ファイルと、左右のコミットを指定してください'));
    // 左右の確認は同時に送る（GitLab へは 3 本まで同時に送れる。上限はアプリ側で守る）
    const shas = await run(tl('コミットを確認中'), () => Promise.all([resolveSha(tab.leftRef), resolveSha(tab.rightRef)]));
    if (!shas) return;
    const my = epoch;
    busy = tl('ファイルを取得中');
    try {
      await app.openCompare(gitlabDocPath(tab.project, shas[0], path), gitlabDocPath(tab.project, shas[1], path), undefined, () => my === epoch);
    } finally {
      if (my === epoch) busy = '';
    }
  }

  async function compareWithLocal() {
    if (demoOnly()) return;
    const path = tab.filePath.trim();
    if (!path || !tab.rightRef.trim()) return (error = tl('ファイルと、右（新）のコミットを指定してください'));
    const local = await api.pickPaths(false, false, tl('GitLab のファイルと比較する手元のファイルを選択'));
    if (!local[0]) return;
    const sha = await run(tl('コミットを確認中'), () => resolveSha(tab.rightRef));
    if (!sha) return;
    await app.openCompare(local[0], gitlabDocPath(tab.project, sha, path));
  }

  async function previewAt(ref: string, path: string) {
    if (demoOnly()) return;
    const sha = await run(tl('コミットを確認中'), () => resolveSha(ref));
    if (sha) await app.openPreview(gitlabDocPath(tab.project, sha, path));
  }

  /** 左右の版で、フォルダの中身（サブフォルダも）を比べる。消えたフォルダ・増えたフォルダも 1 行で分かる */
  async function compareFolderAt(path: string) {
    if (demoOnly()) return;
    const [l, r] = [tab.leftRef.trim(), tab.rightRef.trim()];
    if (!l || !r) return (error = tl('左右のブランチ・タグ・コミットを指定してください'));
    await app.openGitLabFolderCompare({ project: tab.project, leftRef: l, rightRef: r, path });
  }

  // ------------------------------------------------------------------ マージリクエスト
  async function loadMrs() {
    const r = await run(tl('マージリクエストを取得中'), () => api.gitlabMergeRequests(tab.project, tab.mrState, tab.mrSearch));
    if (r) tab.mrs = r;
  }

  /** 読み込み中の MR（押したらすぐ選んだことにして、右に「読み込み中」を出す。前の MR を出したままにしない） */
  let mrLoading = $state<GitLabMergeRequest | null>(null);
  async function openMr(iid: number) {
    // 読み込み中の MR をもう一度押しても、読み込み直さない
    if (mrLoading?.iid === iid || demoOnly()) return;
    mrLoading = tab.mrs?.find((m) => m.iid === iid) ?? null;
    const r = await runBig(tl('変更されたファイルを取得中'), (op, on) => api.gitlabMergeRequest(tab.project, iid, op, on));
    // 別の MR を押した・中止した：この結果は使わない
    if (mrLoading?.iid !== iid) return;
    mrLoading = null;
    // 失敗したときも前の MR には戻さない（エラーを上に表示）
    tab.mr = r ? { ...r, changes: frozen(r.changes) } : null;
    tab.mrThreads = null;
    selectedChange = -1;
    tab.mrView = 'files';
    startPrefetch();
  }

  // ------------------------------------------------------------------ 変更ファイルの先読み
  /** 変更ファイルの、受け取る中身（[コミット, パス]。バイナリ・追加や削除の反対側は除く） */
  function pairItems(list: GitLabMrChange[], mr: NonNullable<GitLabTab['mr']>) {
    const items: [string, string][] = [];
    for (const c of list) {
      if (isBinaryPath(c.newPath) || isBinaryPath(c.oldPath)) continue;
      if (!c.newFile) items.push([mr.baseSha, c.oldPath]);
      if (!c.deletedFile) items.push([mr.headSha, c.newPath]);
    }
    return items;
  }
  /** 先読みの進み具合（done：手元にある数・total：全体。終わったら state が done・stopped・failed） */
  type Prefetch = { iid: number; done: number; total: number | null; state: 'run' | 'done' | 'stopped' | 'failed'; note: string };
  let prefetch = $state<Prefetch | null>(null);
  const prefetchJob = createGitLabJob();
  /** コミットメッセージの先読み（中身の先読みと同時に進める。Git どうしは同時に送ってよい） */
  const notesJob = createGitLabJob();
  const stopMsg = (m: string) => m === tl('取得を中止しました') || m === '取得を中止しました';
  /** MR を選んだら、変更ファイルの中身とコミットメッセージに要るものを、一覧（いまの絞り込み）の順に、裏で同時に受け取っておく。Git で受け取れるときだけ */
  async function startPrefetch() {
    prefetchJob.cancel();
    notesJob.cancel();
    prefetch = null;
    const mr = tab.mr;
    prefetchFor = 0;
    if (!mr || !app.settings.gitlabPrefetch || !app.settings.gitCompare) return;
    // ツアー用のサンプル：通信せず、先読みが済んだ見本を出す
    if (tab.demo) {
      markReady(pairItems(changes, mr));
      markNotesReady(changes.filter((c) => !isBinaryPath(c.newPath) && !isBinaryPath(c.oldPath)), mr);
      return void (prefetch = { iid: mr.mr.iid, done: changes.length, total: changes.length, state: 'done', note: '' });
    }
    const items = pairItems(changes, mr);
    prefetchSig = sigOf(items);
    prefetchFor = mr.mr.iid;
    if (items.length === 0) return;
    const op = prefetchJob.start();
    const iid = mr.mr.iid;
    prefetch = { iid, done: 0, total: null, state: 'run', note: '' };
    // コミットメッセージの先読みも、すぐ始める（中身の先読みが終わるのを待たない）
    const nop = notesJob.start();
    const notes = prefetchNotes(mr, nop)
      .catch((e) => ({ error: String(e).replace(/^Error: /, '') }))
      .finally(() => notesJob.end(nop));
    try {
      const r = await api.gitlabPrefetchFiles(tab.project, items, op, (p) => {
        if (p.items?.length) markReady(p.items.map((i) => items[i]).filter(Boolean));
        if (prefetchJob.isCurrent(op) && prefetch) prefetch = { ...prefetch, done: p.done, total: p.total };
      });
      if (!prefetchJob.isCurrent(op)) return;
      // Git を使えないときは、選んだファイルをその都度取る（今までどおり）。表示も出さない
      if (r.unused) {
        notesJob.cancel();
        prefetch = null;
        prefetchFor = 0;
        return;
      }
      if (r.error) return void (prefetch = { iid, done: r.had + r.fetched, total: r.total, state: 'failed', note: r.error });
      prefetch = { iid, done: r.had + r.fetched, total: r.total, state: 'run', note: '' };
      // コミットメッセージの先読みが終わるまでは「先読み中」のまま
      const nr = await notes;
      if (!prefetchJob.isCurrent(op)) return;
      const ne = nr?.error ?? '';
      prefetch = { iid, done: r.had + r.fetched, total: r.total, state: !ne ? 'done' : stopMsg(ne) ? 'stopped' : 'failed', note: ne };
    } catch (e) {
      if (!prefetchJob.isCurrent(op)) return;
      const m = String(e).replace(/^Error: /, '');
      if (stopMsg(m)) notesJob.cancel();
      prefetch = prefetch && { ...prefetch, state: stopMsg(m) ? 'stopped' : 'failed', note: m };
    } finally {
      prefetchJob.end(op);
    }
  }
  /** コミットメッセージの先読み：変更ファイル（バイナリを除く）の左右の行ごとのコミットに要る中身を、一覧の順に受け取る */
  async function prefetchNotes(mr: NonNullable<GitLabTab['mr']>, op: number) {
    if (!notesOn()) return null;
    const list = changes.filter((c) => !isBinaryPath(c.newPath) && !isBinaryPath(c.oldPath));
    if (!list.length) return null;
    const files = list.map((c): [string | null, string | null] => [c.deletedFile ? null : c.newPath, c.newFile ? null : c.oldPath]);
    return api.gitlabPrefetchNotes(tab.project, mr.baseSha, mr.headSha, files, oldDepth(), op, (p) => {
      if (p.items?.length) markNotesReady(p.items.map((i) => list[i]).filter(Boolean), mr);
    });
  }
  /** 先読みしている並び（絞り込みが変わったかを見分ける）と、その MR（先読みしないときは 0） */
  let prefetchSig = '';
  let prefetchFor = 0;
  const sigOf = (items: [string, string][]) => items.map((i) => i[0] + ':' + i[1]).join('\n');
  let refilterTimer: ReturnType<typeof setTimeout> | undefined;
  // 絞り込み（拡張子・名前）を変えたら、新しい一覧の順に先読みし直す（手元にある分は受け取り直さない）。
  // 入力の途中で何度もやり直さないよう、止まってから始める。［中止］で止めたときはやり直さない
  $effect(() => {
    const list = changes;
    const mr = tab.mr;
    untrack(() => {
      clearTimeout(refilterTimer);
      if (!mr || tab.demo || prefetchFor !== mr.mr.iid || prefetch?.state === 'stopped') return;
      refilterTimer = setTimeout(() => {
        if (tab.mr === mr && changes === list && sigOf(pairItems(list, mr)) !== prefetchSig) void startPrefetch();
      }, 600);
    });
  });
  // コミットメッセージの設定（左をさかのぼる数など）を変えたら、先読みし直す（手元にある分は受け取り直さない）
  $effect(() => {
    void app.settings.commitNotes;
    void app.settings.gitOldDepth;
    void app.settings.gitCodeLens;
    untrack(() => {
      const mr = tab.mr;
      if (mr && !tab.demo && prefetchFor === mr.mr.iid && prefetch?.state !== 'stopped' && prefetch?.state !== 'run') void startPrefetch();
    });
  });
  // ツアー用のサンプルは MR を選ばずに出るので、ここで見本を出す
  $effect(() => {
    const mr = tab.mr;
    if (tab.demo && mr && untrack(() => prefetch?.iid) !== mr.mr.iid) untrack(() => startPrefetch());
  });
  function stopPrefetch() {
    const a = prefetchJob.cancel();
    const b = notesJob.cancel();
    if ((a || b) && prefetch) prefetch = { ...prefetch, state: 'stopped' };
  }
  onDestroy(() => {
    prefetchJob.cancel();
    notesJob.cancel();
    clearTimeout(refilterTimer);
    // タブを切り替えたら、読み込み中の取得（MR など）も止める。
    // 残すと、後から届いた結果が、切り替えた先で開いた別の MR の表示を上書きする
    job.cancel();
    epoch++;
    mrLoading = null;
  });
  /** 先読みの状態（件数は出さない。どのファイルが済んだかは一覧の丸い印で分かる） */
  const prefetchText = $derived.by(() => {
    const p = prefetch;
    if (!p || p.iid !== tab.mr?.mr.iid) return '';
    if (p.state === 'run') return tl('先読み中');
    if (p.state === 'stopped') return tl('先読みを中止しました');
    if (p.state === 'failed') return tl('先読みを中断しました');
    return '';
  });

  // ------------------------------------------------------------------ 先読み済みの印
  /** 手元に中身がそろったファイル（「コミット:パス」）。一覧の丸い印に使う */
  const readySet = new Set<string>();
  let readyVer = $state(0);
  function markReady(items: [string, string][]) {
    for (const [sha, path] of items) readySet.add(sha + ':' + path);
    readyVer++;
  }
  /** 変更ファイルの左右がそろっているか（バイナリなど、先読みしないものは null） */
  function isReady(c: GitLabMrChange): boolean | null {
    void readyVer;
    const mr = tab.mr;
    if (!mr || isBinaryPath(c.newPath) || isBinaryPath(c.oldPath)) return null;
    return pairItems([c], mr).every(([sha, path]) => readySet.has(sha + ':' + path));
  }
  /** 印を出すか（先読みが使えるときだけ） */
  const showReady = $derived(app.settings.gitlabPrefetch && app.settings.gitCompare);

  // ------------------------------------------------------------------ コミットメッセージの先読み済みの印
  /** 開くとすぐ左右のコミットメッセージが出るファイル（MR の範囲・左をさかのぼる数・パスごと） */
  const notesReadySet = new Set<string>();
  let notesReadyVer = $state(0);
  const notesKey = (c: GitLabMrChange, mr: NonNullable<GitLabTab['mr']>) => [tab.project, mr.baseSha, mr.headSha, oldDepth(), c.oldPath, c.newPath].join('|');
  function markNotesReady(list: GitLabMrChange[], mr: NonNullable<GitLabTab['mr']>) {
    for (const c of list) notesReadySet.add(notesKey(c, mr));
    notesReadyVer++;
  }
  /** 変更ファイルのコミットメッセージを先読み済みか（バイナリなど、出さないものは null） */
  function isNotesReady(c: GitLabMrChange): boolean | null {
    void notesReadyVer;
    const mr = tab.mr;
    if (!mr || isBinaryPath(c.newPath) || isBinaryPath(c.oldPath)) return null;
    return notesReadySet.has(notesKey(c, mr));
  }


  // ------------------------------------------------------------------ MR のコメント（読み取りだけ）
  /** ［コメント取得］：押したときだけ、選択中の MR のコメントを取る（1 ページ 100 件ずつ順に） */
  async function loadMrComments() {
    const mr = tab.mr;
    if (!mr || demoOnly()) return;
    const r = await run(tl('コメントを取得中'), () => api.gitlabMrDiscussions(tab.project, mr.mr.iid));
    if (!r || tab.mr !== mr) return;
    tab.mrThreads = r;
    // 取得したら、並べて読めるよう［コメント］に切り替える
    tab.mrView = 'comments';
    const res = applyMrComments(r);
    const onLine = r.length - generalThreads(r).length;
    const parts = [tl('ファイルの行 {onLine} 件', { onLine }), tl('MR 全体 {p} 件', { p: r.length - onLine })];
    const where = res.tabs ? tl('開いている比較 {tabs} 件に反映（追加 {added} 件・更新 {updated} 件）', { tabs: res.tabs, added: res.added, updated: res.updated }) : onLine ? tl('ファイルを比較で開くと、行にコメントが付きます') : '';
    app.toast(tl('コメントを取得しました：{join}{p}', { join: parts.join(tl('・')), p: where ? '。' + where : '' }), 'success', 6000);
  }

  function applyMrComments(threads: GitLabMrThread[]) {
    const mr = tab.mr!;
    return app.applyMrComments(threads, { project: tab.project, iid: mr.mr.iid, baseSha: mr.baseSha, headSha: mr.headSha });
  }

  /** ファイルを最後に変えたコミット（下の「コミットメッセージ」で求める） */
  let mrNotes = $state<RangeNotes | null>(null);
  /** 一覧に「コミットメッセージ」の列を出すか（受け取り中も出す。Git が使えないと分かったら消す） */
  let mrNotesCol = $state(false);
  /** 行に付いたコメントの数（ファイルごと） */
  const noteCount = $derived(tab.mrThreads ? countByFile(tab.mrThreads) : null);
  /** MR の変更ファイル：番号・状態・ファイル・コメント（コメントの列は取得したときだけ） */
  /** 一覧の列の数（空の行・すき間の行の colspan） */
  const mrColN = $derived(3 + (showReady ? 1 : 0) + (mrNotesCol ? 1 : 0) + (noteCount ? 1 : 0));
  /**
   * ファイルの列の既定の幅：コミットメッセージを出すときは、名前のすぐ横に出るよう表の幅の 45%（180〜420px）。
   * 残りをコミットメッセージにする。ドラッグ中は動かさない
   */
  const mrFileDef = $derived.by(() => {
    if (!mrNotesCol) return 0;
    if (liveCol && frozenCols?.['mr.file']) return frozenCols['mr.file'];
    const fixed = colW('mr.no', 64) + colW('mr.kind', 90) + (showReady ? 24 : 0) + (noteCount ? colW('mr.notes', 88) : 0);
    return Math.round(Math.min(420, Math.max(180, (mrWrapW - fixed) * 0.45)));
  });
  const mrCols = $derived(
    fitCols(
      [['mr.no', 64], ['mr.kind', 90], ...(showReady ? [['mr.ready', 24] as [string, number]] : []), ['mr.file', mrFileDef], ...(mrNotesCol ? [['mr.commit', 0] as [string, number]] : []), ...(noteCount ? [['mr.notes', 88] as [string, number]] : [])],
      mrWrapW,
    ),
  );
  const countOf = (c: GitLabMrChange) => (noteCount?.get(c.newPath) ?? 0) + (c.oldPath !== c.newPath ? (noteCount?.get(c.oldPath) ?? 0) : 0);
  /** コメントを並べて読む一覧の行 */
  const mrRows = $derived(tab.mrThreads && tab.mr ? mrThreadRows(tab.mrThreads, tab.mr.headSha) : []);
  /** コメントの付いたファイルの、変更ファイルの一覧での行（変更前・変更後のパスで探す） */
  const changeOf = (r: MrThreadRow) => (r.path ? tab.mr?.changes.find((c) => (r.side === 'left' ? c.oldPath : c.newPath) === r.path) : undefined);

  /** コメントの行の比較を開き、そのコメントを選ぶ（コメントは取得済みのものを付ける。GitLab へ取りに行かない） */
  async function openThread(r: MrThreadRow) {
    const c = changeOf(r);
    const mr = tab.mr;
    if (!c || !mr) return;
    await openChange(c);
    const t = app.active;
    if (t?.kind !== 'compare') return;
    const id = `gitlab:${tab.project}!${mr.mr.iid}:${r.id}`;
    const cm = t.comments.find((x) => x.id === id || x.sourceId === id);
    if (!cm) return;
    app.setPane('right', true);
    app.selectedCommentId = cm.id;
    await new Promise((res) => setTimeout(res, 120));
    app.controller()?.revealComment?.(cm);
  }

  /** 絞り込んだ一覧（GitLab の並び）。番号はこの並びの通し番号 */
  const mrFiltered = $derived.by(() => {
    const m = nameMatcher(mrName);
    return (tab.mr?.changes ?? []).filter(
      (c) => (extMatches(c.newPath, ext) || extMatches(c.oldPath, ext)) && (!m || m(c.newPath) || m(c.oldPath)),
    );
  });
  /** 番号（並べ替えても変わらない。CSV も同じ番号） */
  const mrNo = $derived(new Map(mrFiltered.map((c, i) => [c, i + 1])));
  // ------------------------------------------------------------------ 見出しのクリックで並べ替え（同じ列をもう一度で昇順・降順を切り替え）
  type MrSortKey = 'no' | 'kind' | 'file' | 'commit' | 'notes';
  let mrSort = $state<{ k: MrSortKey; asc: boolean }>({ k: 'no', asc: true });
  const KIND_ORDER: Record<string, number> = { 追加: 0, 変更: 1, 名前変更: 2, 削除: 3 };
  const changes = $derived.by(() => {
    const list = mrFiltered;
    const { k, asc } = mrSort;
    if (k === 'no' && asc) return list;
    const no = mrNo;
    const dir = asc ? 1 : -1;
    const key = (c: GitLabMrChange): string | number => {
      if (k === 'kind') return KIND_ORDER[changeKind(c)] ?? 9;
      if (k === 'file') return changeLabel(c).toLowerCase();
      if (k === 'commit') return noteOf(c)?.committedDate ?? '';
      if (k === 'notes') return countOf(c);
      return no.get(c) ?? 0;
    };
    const cmp = (a: string | number, b: string | number) => (typeof a === 'string' && typeof b === 'string' ? collator.compare(a, b) : a < b ? -1 : a > b ? 1 : 0);
    return list
      .map((c) => ({ c, v: key(c) }))
      .sort((a, b) => cmp(a.v, b.v) * dir || (no.get(a.c) ?? 0) - (no.get(b.c) ?? 0))
      .map((x) => x.c);
  });
  /** 見出しを押した：同じ列なら昇順・降順を切り替え、別の列なら昇順から。選んでいたファイルは選んだまま */
  function sortMr(k: MrSortKey) {
    const cur = changes[selectedChange];
    mrSort = mrSort.k === k ? { k, asc: !mrSort.asc } : { k, asc: true };
    selectedChange = cur ? changes.indexOf(cur) : -1;
    if (selectedChange >= 0) selectRow(selectedChange);
  }
  const sortAria = (k: MrSortKey) => (mrSort.k === k ? (mrSort.asc ? 'ascending' : 'descending') : 'none');
  // 絞り込みを変えたら、選択していた行（一覧の位置）は別のファイルを指すので解除する
  $effect(() => {
    void mrName;
    void ext;
    selectedChange = -1;
  });
  const mrTotal = $derived(tab.mr?.changes.length ?? 0);

  // ------------------------------------------------------------------ コミットメッセージ（ファイルを最後に変えたコミット）
  $effect(() => {
    const mr = tab.mr;
    void app.settings.commitNotes;
    void app.settings.gitCompare;
    untrack(() => loadMrNotes(mr));
  });
  async function loadMrNotes(mr: GitLabTab['mr']) {
    mrNotes = null;
    mrNotesCol = !!mr && notesOn();
    if (!mr || !mrNotesCol) return;
    rememberRange(tab.project, mr.baseSha, mr.headSha);
    // ツアー用のサンプル：通信せず、見本のコミットを出す
    if (tab.demo) return void (mrNotes = { files: sampleMrNotes() });
    const n = await rangeNotes({ project: tab.project, from: mr.baseSha, to: mr.headSha });
    if (tab.mr !== mr) return;
    mrNotes = n;
    mrNotesCol = !!n;
  }
  const noteOf = (c: GitLabMrChange) => mrNotes?.files.get(c.deletedFile ? c.oldPath : c.newPath) ?? mrNotes?.files.get(c.oldPath) ?? null;

  /** 変更ファイルの一覧は、見えている行だけを描く（10 万件でも固まらない） */
  let mrWrap = $state<HTMLDivElement | null>(null);
  let mrTop = $state(0);
  let mrViewH = $state(600);
  let mrRowH = $state(29);
  const mrFrom = $derived(Math.max(0, Math.min(changes.length, Math.floor(mrTop / mrRowH)) - 20));
  const mrTo = $derived(Math.min(changes.length, Math.ceil((mrTop + mrViewH) / mrRowH) + 20));
  const onMrScroll = () => {
    if (!mrWrap) return;
    mrTop = mrWrap.scrollTop;
    const h = mrWrap.querySelector('tr.file')?.getBoundingClientRect().height;
    if (h) mrRowH = h;
  };
  // 一覧を開き直した・行が変わったとき、今の位置と行の高さを読み直す
  $effect(() => {
    void changes;
    if (mrWrap) untrack(onMrScroll);
  });
  /** 件数の表示（絞り込んでいるときは「表示中 / 全体」。件数の上限なし） */
  const mrCount = $derived(tl('{p}全 {toLocaleString} 件', { p: changes.length === mrTotal ? '' : tl('{toLocaleString} 件 / ', { toLocaleString: changes.length.toLocaleString('ja-JP') }), toLocaleString: mrTotal.toLocaleString('ja-JP') }));
  /** ↑↓ で選ぶ行を動かす（下のプレビューも追従）、Enter で比較を開く */
  function mrKey(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter') {
      const c = changes[selectedChange];
      if (c) {
        e.preventDefault();
        void openChange(c);
      }
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (changes.length === 0) return;
    selectRow(selectedChange + (e.key === 'ArrowDown' ? 1 : -1));
  }
  /** 一覧の n 行目を選び、見えるところまでスクロールする */
  function selectRow(i: number) {
    const n = Math.max(0, Math.min(changes.length - 1, i));
    selectedChange = n;
    if (!mrWrap) return;
    const head = mrWrap.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    const top = n * mrRowH;
    if (top < mrWrap.scrollTop) mrWrap.scrollTop = top;
    else if (top + mrRowH > mrWrap.scrollTop + mrWrap.clientHeight - head) mrWrap.scrollTop = top + mrRowH - mrWrap.clientHeight + head;
  }

  // ------------------------------------------------------------------ 変更ファイルのプレビュー
  /** 選んだ変更ファイルのプレビュー差分（Markdown だけ）。一度受け取った中身は覚えておき、選び直しても取りに行かない */
  type MrPrev = { key: string; left?: DocInput; right?: DocInput; error?: string };
  let mrPrev = $state<MrPrev | null>(null);
  const prevCache = new Map<string, { left: DocInput; right: DocInput }>();
  let prevTimer: ReturnType<typeof setTimeout> | undefined;
  // ツアー用のサンプルでは、最初のファイルを選んでおき、プレビューの見本を見せる
  $effect(() => {
    if (tab.demo && selectedChange < 0 && changes.length) untrack(() => (selectedChange = 0));
  });
  const prevChange = $derived(app.settings.gitlabMrPreview && mrView === 'files' && selectedChange >= 0 ? (changes[selectedChange] ?? null) : null);
  $effect(() => {
    const c = prevChange;
    const mr = tab.mr;
    untrack(() => loadPrev(c, mr));
  });
  function loadPrev(c: GitLabMrChange | null, mr: GitLabTab['mr']) {
    clearTimeout(prevTimer);
    if (!c || !mr) return (mrPrev = null);
    const lSha = c.newFile ? NULL_SHA : mr.baseSha;
    const rSha = c.deletedFile ? NULL_SHA : mr.headSha;
    const key = `${tab.project}|${lSha}|${c.oldPath}|${rSha}|${c.newPath}`;
    loadPrevNotes(c, mr, key);
    if (isBinaryPath(c.newPath) || isBinaryPath(c.oldPath)) return (mrPrev = { key, error: tl('画像などのバイナリはプレビューしません（ダブルクリックで比較）') });
    // ツアー用のサンプル：GitLab とは通信せず、見本の文で見せる
    if (tab.demo) {
      const md = isMd(c.newPath);
      const before = md ? '# 経費精算\n\n承認は 3 営業日以内\n' : 'def total(rows):\n    return sum(rows)\n';
      const after = md ? '# 経費精算\n\n承認は 2 営業日以内\n' : 'def total(rows, by="dept"):\n    # 部門ごと\n    return sum(rows)\n';
      return (mrPrev = { key, left: { text: c.newFile ? '' : before, path: c.oldPath }, right: { text: c.deletedFile ? '' : after, path: c.newPath } });
    }
    const hit = prevCache.get(key);
    mrPrev = { key };
    if (hit) return afterNotes(key, () => mrPrev?.key === key && !mrPrev.left && (mrPrev = { key, ...hit }));
    // 先読み済み（手元にある）ならすぐ読む。無ければ、↑↓ で次々に選んだときに止まった行だけを取りに行く
    readPair(c, mr, true).then(
      (v) => {
        if (mrPrev?.key === key && !mrPrev.left) {
          clearTimeout(prevTimer);
          afterNotes(key, () => mrPrev?.key === key && !mrPrev.left && (mrPrev = { key, ...v }));
        }
      },
      () => {},
    );
    prevTimer = setTimeout(async () => {
      if (mrPrev?.key !== key || mrPrev.left) return;
      try {
        const v = await readPair(c, mr);
        if (mrPrev?.key === key) afterNotes(key, () => mrPrev?.key === key && !mrPrev.left && (mrPrev = { key, ...v }));
      } catch (e) {
        if (mrPrev?.key === key) mrPrev = { key, error: String(e).replace(/^Error: /, '') };
      }
    }, 350);
  }

  /** プレビューの、左右の行ごとのコミット（↑↓ で次々に選んだときは、止まった行だけ求める） */
  let prevNotes = $state<{ key: string; notes: SideNotes } | null>(null);
  let notesTimer: ReturnType<typeof setTimeout> | undefined;
  /** 求めた左右の件名（選び直したとき、中身と同時に出す）。キーは prevKey と、左をさかのぼる数 */
  const sideCache = new Map<string, SideNotes>();
  const sideKey = (key: string) => `${key}|${oldDepth()}`;
  /** 件名を求めている間の待ち（届くか、あきらめると終わる）と、それを今すぐ終わらせる関数 */
  let notesWait: { key: string; done: Promise<void>; end: () => void } | null = null;
  /** 件名を待つ長さの上限（ms）。手元から求めるので普段はずっと短い */
  const NOTES_WAIT = 1500;
  /**
   * 件名が届いてから（または上限まで待ってから）中身を出す。
   * 中身を先に出すと、あとから件名の行が差し込まれ、下の行が押し下がって見える
   */
  function afterNotes(key: string, show: () => unknown) {
    const w = notesWait;
    if (!w || w.key !== key) return void show();
    void Promise.race([w.done, new Promise((r) => setTimeout(r, NOTES_WAIT))]).then(show);
  }
  function loadPrevNotes(c: GitLabMrChange, mr: NonNullable<GitLabTab['mr']>, key: string) {
    clearTimeout(notesTimer);
    notesWait?.end();
    notesWait = null;
    // 先読み済みなら通信しないので待たずに求める。まだなら ↑↓ で止まった行だけを、先読みより先に受け取る
    if (prevNotes?.key !== key) prevNotes = null;
    if (c.deletedFile || !notesOn() || isBinaryPath(c.newPath)) return;
    if (tab.demo) return void (prevNotes = { key, notes: { b: sampleMrBlame(isMd(c.newPath), c.newFile), a: c.newFile ? null : sampleMrBlameOld() } });
    const sk = sideKey(key);
    const kept = sideCache.get(sk);
    if (kept) return void (prevNotes = { key, notes: kept });
    // 手元にそろっているファイルだけ、件名を待ってから中身を出す（まだなら、中身を先に出す。受け取りに時間がかかるため）
    const ready = !!isNotesReady(c);
    let end = () => {};
    const done = new Promise<void>((r) => (end = r));
    if (ready) notesWait = { key, done, end };
    notesTimer = setTimeout(() => {
      void loadSideNotes({ project: tab.project, from: mr.baseSha, to: mr.headSha }, c.newPath, c.oldPath, c.newFile, (n) => {
        keep(sideCache, sk, n);
        if (mrPrev?.key === key) prevNotes = { key, notes: n };
      })
        .then((ok) => {
          // 一度求めたファイルは、手元にそろっている（次はすぐ出る）
          if (ok && tab.mr === mr) markNotesReady([c], mr);
        })
        .finally(end);
    }, ready ? 0 : 400);
  }
  /** プレビューの［GitLens］：件名の出し方を、設定画面を開かずに切り替える */
  function gitLensMenu(e: MouseEvent) {
    const b = e.currentTarget as HTMLElement;
    const r = b.getBoundingClientRect();
    app.openMenu(r.left, r.bottom + 4, () => gitLensItems(), b);
  }
  /** 覚えるのは最近の 200 ファイルまで（行の数だけの配列を持つので、増え続けないように） */
  function keep(map: Map<string, SideNotes>, k: string, v: SideNotes) {
    map.delete(k);
    map.set(k, v);
    if (map.size > 200) map.delete(map.keys().next().value!);
  }
  // 設定［GitLens］（件名を出すか・さかのぼる数）を変えたら、表示中のファイルの左右を求め直す
  $effect(() => {
    void app.settings.commitNotes;
    void app.settings.gitOldDepth;
    void app.settings.gitCodeLens;
    untrack(() => {
      const c = prevChange;
      if (c && tab.mr && mrPrev) loadPrevNotes(c, tab.mr, mrPrev.key);
    });
  });
  const prevNoteList = $derived(prevNotes && prevNotes.key === mrPrev?.key ? prevNotes.notes : null);

  const prevKey = (c: GitLabMrChange, mr: NonNullable<GitLabTab['mr']>) => `${tab.project}|${c.newFile ? NULL_SHA : mr.baseSha}|${c.oldPath}|${c.deletedFile ? NULL_SHA : mr.headSha}|${c.newPath}`;
  /** 受け取り中の組（同じ組を二重に取りに行かない） */
  const reading = new Map<string, Promise<{ left: DocInput; right: DocInput }>>();
  /**
   * 変更ファイルの左右の中身を受け取り、覚えておく。
   * 画面で選んだファイル（localOnly でない）は最優先：受け取る間、先読みは次を受け取らずに待ち、終わると続ける。
   * localOnly：手元にある中身だけを読む（無ければ取りに行かずに失敗する）
   */
  function readPair(c: GitLabMrChange, mr: NonNullable<GitLabTab['mr']>, localOnly = false) {
    const key = prevKey(c, mr);
    const hit = prevCache.get(key);
    if (hit) return Promise.resolve(hit);
    // 手元だけを読む処理が動いていても、画面で選んだときは別に受け取る（手元に無ければ失敗するため）
    const rk = localOnly ? key : key + '|fetch';
    let p = reading.get(rk);
    if (!p) {
      p = (async () => {
        const [l, r] = await api.gitlabReadFiles(
          tab.project,
          [
            [c.newFile ? NULL_SHA : mr.baseSha, c.oldPath],
            [c.deletedFile ? NULL_SHA : mr.headSha, c.newPath],
          ],
          localOnly,
        );
        if (l.binary || r.binary) throw new Error(tl('バイナリファイルは開けません：{name}', { name: r.name }));
        const v = { left: { text: l.text, path: l.path }, right: { text: r.text, path: r.path } };
        prevCache.set(key, v);
        markReady(pairItems([c], mr));
        // 覚えておくのは最近の 50 ファイルまで（メモリを使いすぎない）
        if (prevCache.size > 50) prevCache.delete(prevCache.keys().next().value!);
        return v;
      })().finally(() => reading.delete(rk));
      reading.set(rk, p);
    }
    return p;
  }
  /** プレビューをコードで出すか（Markdown 以外はいつもコード） */
  const prevIsMd = $derived(!!prevChange && (isMd(prevChange.newPath) || isMd(prevChange.oldPath)));
  const prevAsCode = $derived(!prevIsMd || app.settings.gitlabMrPreviewView === 'code');

  /** 一覧とプレビューの境目をドラッグして、プレビューの高さを変える（ダブルクリックで戻す） */
  let mrSplitEl = $state<HTMLDivElement | null>(null);
  let livePrevRatio = $state<number | null>(null);
  const prevRatio = $derived(livePrevRatio ?? app.settings.gitlabMrPreviewRatio);
  function startPrevResize(e: PointerEvent) {
    if (e.button !== 0 || !mrSplitEl) return;
    e.preventDefault();
    const r = mrSplitEl.getBoundingClientRect();
    const move = (ev: PointerEvent) => (livePrevRatio = Math.min(0.85, Math.max(0.15, (r.bottom - ev.clientY) / r.height)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('emr-row-resizing');
      if (livePrevRatio !== null) app.update('gitlabMrPreviewRatio', Math.round(livePrevRatio * 100) / 100);
      livePrevRatio = null;
    };
    document.body.classList.add('emr-row-resizing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** GitLab の差分の上限（1000+ など）を超えた MR：ファイル一覧の突き合わせで全件を求めている */
  const mrOverLimit = $derived(!!tab.mr?.mr.changesCount?.trim().endsWith('+'));

  /** 表示中の変更ファイルを、画面と同じ番号で CSV に書き出す（保存先はダイアログで選ぶ） */
  async function exportChangesCsv() {
    if (demoOnly()) return;
    const mr = tab.mr;
    if (!mr || changes.length === 0) return;
    try {
      const saved = await api.exportCsv(mrCsvFileName(tab.project, mr.mr.iid), mrChangesCsv(changes, (c) => mrNo.get(c) ?? 0));
      if (saved) app.toast(tl('書き出しました（{length} 件）：{saved}', { length: changes.length, saved }), 'success', 5000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }

  /** マージリクエストの GitLab の画面を既定のブラウザーで開く */
  async function openMrPage(iid: number) {
    if (demoOnly()) return;
    try {
      await api.gitlabOpenMr(tab.project, iid);
    } catch (e) {
      app.toast(String(e).replace(/^Error: /, ''), 'error');
    }
  }

  async function openChange(c: GitLabMrChange) {
    if (demoOnly()) return;
    const mr = tab.mr;
    if (!mr) return;
    const left = gitlabDocPath(tab.project, c.newFile ? NULL_SHA : mr.baseSha, c.oldPath);
    const right = gitlabDocPath(tab.project, c.deletedFile ? NULL_SHA : mr.headSha, c.newPath);
    const my = epoch;
    busy = tl('ファイルを取得中');
    try {
      await app.openCompare(left, right, undefined, () => my === epoch);
      // 取得済みのコメントを、開いた比較の行に付ける（GitLab へ取りに行かない）
      if (my === epoch && tab.mrThreads && tab.mr === mr) applyMrComments(tab.mrThreads);
    } finally {
      if (my === epoch) busy = '';
    }
  }

  async function openAllChanges() {
    if (demoOnly()) return;
    const list = changes.filter((c) => isMd(c.newPath) || isMd(c.oldPath));
    if (list.length === 0) return;
    if (list.length > 10 && !(await app.confirm(tl('{length} 個のファイルを開きますか？', { length: list.length }), tl('1 つずつ順に取得して、タブで開きます（途中で中止できます）'), tl('開く')))) return;
    const my = epoch;
    for (const c of list) {
      await openChange(c);
      if (my !== epoch) return;
    }
    app.toast(tl('{length} 個のファイルの比較を開きました', { length: list.length }), 'success');
  }

  /** マージ先と変更後の版で、変更のあったフォルダを比べる（消えたフォルダ・増えたフォルダも 1 行で分かる） */
  async function compareMrFolders() {
    if (demoOnly()) return;
    const mr = tab.mr;
    if (!mr) return;
    const path = mrCompareFolder(changes.length ? changes : mr.changes);
    await app.openGitLabFolderCompare({ project: tab.project, leftRef: mr.baseSha, rightRef: mr.headSha, path });
  }

  // ------------------------------------------------------------------ 左右の幅（境目をドラッグで変更）
  /** ドラッグ中の割合（離すまで設定には書かない） */
  let liveSplit = $state<number | null>(null);
  const split = $derived(liveSplit ?? app.settings.gitlabSplitRatio);
  /** 左右の欄のあいだの隙間（px）。.cols の gap と同じ */
  const GAP = 10;

  function startSplit(e: PointerEvent) {
    const cols = (e.currentTarget as HTMLElement).parentElement;
    if (!cols) return;
    dragSplitX(
      e,
      () => {
        // 境目（隙間の中央）がポインターの位置に来るよう、隙間を除いた幅で割合を出す
        const r = cols.getBoundingClientRect();
        return { left: r.left + GAP / 2, width: r.width - GAP };
      },
      (r) => (liveSplit = r),
      (r) => {
        app.update('gitlabSplitRatio', r);
        liveSplit = null;
      },
    );
  }

  const fmtDate = fmtCommitDate;
</script>

{#snippet mrMeta(m: GitLabMergeRequest)}
  <span class="mrmeta small">
    <span class="who" title={tl('作成者')}><Icon name="user" size={14} /><b>{m.author.name || m.author.username}</b>{#if m.author.username}<span class="muted">@{m.author.username}</span>{/if}</span>
    {#if m.createdAt}<span class="when" title={tl('作成日時')}><span class="lbl">{tl('作成')}</span>{fmtDate(m.createdAt)}</span>{/if}
    {#if m.mergedAt}<span class="when" title={tl('マージした日時')}><span class="lbl merged">{tl('マージ')}</span>{fmtDate(m.mergedAt)}</span>
    {:else if m.updatedAt}<span class="when" title={tl('最後に更新された日時')}><span class="lbl">{tl('更新')}</span>{fmtDate(m.updatedAt)}</span>{/if}
  </span>
{/snippet}

{#snippet grip(key: string)}
  <!-- 押しても見出しの並べ替えにしない -->
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <span class="colgrip" data-col={key} class:active={liveCol?.key === key} title={tl('ドラッグで列の幅を変更（ダブルクリックで元に戻す）')} onpointerdown={(e) => startCol(e, key)} onclick={(e) => e.stopPropagation()} ondblclick={(e) => (e.stopPropagation(), resetCol(key))}></span>
{/snippet}

{#snippet sortMark(k: string)}
  {#if mrSort.k === k}<span class="sortmark"><Icon name={mrSort.asc ? 'chevronDown' : 'up'} size={12} /></span>{/if}
{/snippet}

{#snippet filterRow(graph: boolean)}
  <tr class="filt">
    <th></th><th></th><th></th>
    {#if graph}{@render finput('text', tl('内容'))}{/if}
    {@render finput('date', tl('日時'))}
    {@render finput('author', tl('作成者'))}
    {#if !graph}{@render finput('text', tl('内容'))}{/if}
  </tr>
{/snippet}

{#snippet finput(k: keyof CommitFilter, label: string)}
  <th><input class="finput" type="search" spellcheck="false" placeholder={tl('絞り込み')} aria-label={tl('{label}で絞り込み', { label })} title={tl('{label}で絞り込み（読み込んだ分から・空白で区切ると両方を含むもの）', { label })} value={filter[k]} oninput={(e) => setFilter(k, e.currentTarget.value)} /></th>
{/snippet}

{#snippet splitHandle()}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="emr-vsplit gsplit"
    class:active={liveSplit !== null}
    title={tl('ドラッグで左右の幅を変更（ダブルクリックで元に戻す）')}
    onpointerdown={startSplit}
    ondblclick={() => app.update('gitlabSplitRatio', GITLAB_SPLIT_DEFAULT)}
  ></div>
{/snippet}

<div class="gl">
  <header class="bar">
    <Icon name="branch" size={20} />
    <strong>GitLab</strong>
    <span class="chip" class:ok={ready} class:ng={!ready} title={status?.url}>
      {#if demo}{tl('サンプル（ツアー用・通信しません）')}
      {:else if !status?.configured}{tl('URL 未設定')}
      {:else if status.loggedIn}{tl('{url}（{loginUser} でログイン中）', { url: status.url, loginUser: status.loginUser })}
      {:else if status.tokenSaved}{tl('{url}（アクセストークン保存済み）', { url: status.url })}
      {:else}{tl('{url}（未ログイン）', { url: status.url })}{/if}
      {#if status?.approved}<span class="ap" title={tl('このアプリを閉じるまで、この接続先への通信を許可しています')}>{tl('・接続許可中')}</span>{/if}
    </span>
    <span class="sp"></span>
    <button class="btn small" class:on={showConn} onclick={() => (showConn = !showConn)} data-tour="gitlab-conn"><Icon name="settings" size={16} />{tl('接続設定')}</button>
  </header>

  {#if showConn}
    <section class="conn card">
      <div class="row">
        <label for="gl-url">{tl('GitLab の URL')}</label>
        <input id="gl-url" class="input grow" spellcheck="false" placeholder={tl('社内の GitLab のアドレス（ブラウザーで開くときの URL）')} bind:value={urlInput} onchange={saveUrl} />
      </div>
      <div class="seg" role="tablist">
        <button class="btn small" class:on={authMode === 'token'} role="tab" aria-selected={authMode === 'token'} onclick={() => (authMode = 'token')}>{tl('アクセストークン')}</button>
        <button class="btn small" class:on={authMode === 'password'} role="tab" aria-selected={authMode === 'password'} onclick={() => (authMode = 'password')}>{tl('ID とパスワード')}</button>
      </div>
      {#if authMode === 'token'}
        <div class="row">
          <label for="gl-token">{tl('アクセストークン')}</label>
          <input id="gl-token" class="input grow" type="password" autocomplete="off" placeholder={status?.tokenSaved ? tl('保存済み：変更する場合だけ入力') : 'glpat-…'} bind:value={token} />
          <button class="btn primary small" disabled={!token.trim() || !urlInput.trim()} onclick={saveToken}>{tl('保存')}</button>
          {#if status?.tokenSaved}<button class="btn small" onclick={deleteToken}>{tl('削除')}</button>{/if}
        </div>
        <p class="note muted">{tl('［ユーザー設定］→［アクセストークン］で、スコープ')} <code>read_api</code> {tl('と')} <code>read_repository</code> {tl('を付けて作ります。トークンは Windows の資格情報マネージャーに保存します。')}</p>
      {:else}
        <div class="row">
          <label for="gl-user">ID</label>
          <input id="gl-user" class="input" autocomplete="username" bind:value={username} />
          <label for="gl-pass">{tl('パスワード')}</label>
          <input id="gl-pass" class="input" type="password" autocomplete="current-password" bind:value={password} onkeydown={(e) => e.key === 'Enter' && login()} />
          {#if status?.loggedIn}
            <button class="btn small" onclick={logout}>{tl('ログアウト')}</button>
          {:else}
            <button class="btn primary small" disabled={!username.trim() || !password || !urlInput.trim()} onclick={login}>{tl('ログイン')}</button>
          {/if}
        </div>
        <details class="adv">
          <summary class="muted">{tl('管理者から OAuth アプリケーション ID を指定された場合')}</summary>
          <div class="row">
            <label for="gl-cid">{tl('アプリケーション ID')}</label>
            <input id="gl-cid" class="input grow" spellcheck="false" bind:value={app.settings.gitlabClientId} onchange={() => app.saveSettingsSoon()} />
            <label for="gl-csec">{tl('シークレット')}</label>
            <input id="gl-csec" class="input" type="password" autocomplete="off" bind:value={clientSecret} />
          </div>
        </details>
        <p class="note muted">{tl('ID・パスワードは保存しません。ログインはアプリを閉じるまで有効です。2 要素認証を使っている場合などは、アクセストークンを使ってください。')}</p>
      {/if}
      <div class="row">
        <button class="btn small" disabled={!urlInput.trim()} onclick={check}><Icon name="refresh" size={16} />{tl('接続確認')}</button>
        {#if checkMsg}<span class="okmsg"><Icon name="check" size={16} />{checkMsg}</span>{/if}
        <span class="sp"></span>
        <button class="btn subtle small" title={tl('Git で受け取る・同時に送る要求・先読み・キャッシュ')} onclick={() => app.openSettings('server')}><Icon name="database" size={16} />{tl('受け取り方の設定…')}</button>
      </div>
      <p class="note muted sec"><Icon name="shield" size={16} /><span>{tl('最初の通信の前に承認を求め、承認はアプリを閉じるまで有効です。文書の内容やコメントは送りません。')}</span></p>
    </section>
  {/if}

  <section class="proj">
    <label for="gl-proj">{tl('プロジェクト')}</label>
    <ComboInput
      id="gl-proj"
      class="grow"
      items={app.settings.gitlabProjects}
      placeholder="group/subgroup/repo"
      bind:value={tab.project}
      onkeydown={(e) => e.key === 'Enter' && openProject()}
      data-tour="gitlab-project"
    />
    <GitLabProjectPicker
      owner="{status?.url ?? ''}|{status?.loginUser ?? ''}"
      disabled={!ready || !!busy}
      busy={!!busy}
      fetchList={(q) => run(tl('プロジェクトの一覧を取得中'), () => api.gitlabProjects(q))}
      onpick={(p) => {
        tab.project = p;
        void openProject();
      }}
    />
    <button class="btn primary small" disabled={!ready || !tab.project.trim() || !!busy} onclick={openProject}>{tl('開く')}</button>
    <button class="btn small" disabled={!ready || !tab.project.trim() || !!busy} title={tl('画面に出ているブランチ・フォルダ・履歴・マージリクエストを GitLab から取り直します')} data-tour="gitlab-reload" onclick={reloadAll}><Icon name="refresh" size={16} />{tl('更新')}</button>
    <span class="sp"></span>
    <div class="seg" role="tablist" data-tour="gitlab-mode">
      <button class="btn small" class:on={tab.mode === 'file'} role="tab" aria-selected={tab.mode === 'file'} onclick={() => ((tab.mode = 'file'), tab.project && tab.ref && !tab.tree[''] ? loadTree('') : syncHistory())}><Icon name="compare" size={16} />{tl('ファイル比較')}</button>
      <button class="btn small" class:on={tab.mode === 'free'} role="tab" aria-selected={tab.mode === 'free'} title={tl('左右で別々のブランチ・ファイル・コミットを選んで比べます')} onclick={() => (tab.mode = 'free')}><Icon name="swap" size={16} />{tl('左右個別指定')}</button>
      <button class="btn small" class:on={tab.mode === 'mr'} role="tab" aria-selected={tab.mode === 'mr'} onclick={() => ((tab.mode = 'mr'), tab.project && tab.ref && !tab.mrs && loadMrs())}><Icon name="merge" size={16} />{tl('マージリクエスト')}</button>
    </div>
  </section>

  {#if error}<div class="err" role="alert"><Icon name="warning" size={16} />{error}</div>{/if}

  {#if !ready}
    <div class="empty muted">{tl('「接続設定」で GitLab の URL と認証（アクセストークン、または ID とパスワード）を設定してください。')}</div>
  {:else if !tab.ref}
    <div class="empty muted">{tl('プロジェクトを［一覧］から選ぶか、')}<code>group/subgroup/repo</code> {tl('の形で入力して［開く］を押してください。')}</div>
  {:else if tab.mode === 'file'}
    <div class="cols" data-tour="gitlab-file-area" style="--gs:{split}">
      <div class="tree card" data-tour="gitlab-tree">
        <div class="thead">
          <label for="gl-ref">{tl('ブランチ')}</label>
          <div class="refpick">
            <button
              id="gl-ref"
              class="input refbtn"
              title={tab.ref}
              aria-haspopup="listbox"
              aria-expanded={refOpen}
              onclick={() => (refOpen ? closeRefList() : openRefList())}
            >
              <Icon name="branch" size={14} /><span class="rname">{tab.ref}</span><Icon name="chevronDown" size={14} />
            </button>
            {#if refOpen}
              <!-- 一覧の外を押したら閉じる -->
              <div class="rshade" role="presentation" onmousedown={closeRefList}></div>
              <div class="reflist card">
                <input
                  class="input rfind"
                  type="search"
                  spellcheck="false"
                  autocomplete="off"
                  placeholder={tl('ブランチ名で絞り込み')}
                  aria-label={tl('ブランチ名で絞り込み')}
                  aria-controls="gl-reflist"
                  use:focusNow
                  bind:value={refQuery}
                  oninput={onRefInput}
                  onkeydown={onRefKey}
                />
                <div class="rhead muted">
                  <span>{tl('{length} 件{p}', { length: refList.length, p: branches.length ? tl(' / 全 {length}{p} 件', { length: branches.length, p: branches.length >= BRANCH_LIMIT ? '+' : '' }) : '' })}</span>
                  <button class="btn subtle small" title={tl('GitLab から一覧を取り直す')} onclick={() => loadBranches()}><Icon name="refresh" size={12} />{tl('更新')}</button>
                </div>
                <div id="gl-reflist" class="ropts" role="listbox" aria-label={tl('ブランチ')}>
                  {#each refList.slice(0, 300) as b, i (b)}
                    <button id="gl-ropt-{i}" class="ropt" class:focus={i === refFocus} class:cur={b === tab.ref} role="option" aria-selected={b === tab.ref} title={b} onclick={() => pickRef(b)}>{b}</button>
                  {:else}
                    <div class="muted rempty">{branches.length ? tl('一致するブランチはありません') : busy ? tl('読み込み中…') : tl('ブランチを読み込めていません（更新を押してください）')}</div>
                  {/each}
                  {#if refList.length > 300}<div class="muted rempty">{tl('ほか {p} 件。名前を入力して絞り込んでください', { p: refList.length - 300 })}</div>{/if}
                </div>
              </div>
            {/if}
          </div>
        </div>
        <FileFilterBar idPrefix="gl-tree" {ext} bind:name={treeName} onExt={setExt} />
        <div class="tlist" role="tree">
          {#each rows as r (r.item.path)}
            <button
              class="trow"
              class:sel={r.item.path === tab.filePath}
              style="padding-left:{8 + r.depth * 16}px"
              role="treeitem"
              aria-selected={r.item.path === tab.filePath}
              aria-expanded={r.item.kind === 'tree' ? tab.expanded.includes(r.item.path) : undefined}
              title={r.item.path}
              onclick={() => (r.item.kind === 'tree' ? toggle(r.item) : pickFile(r.item.path))}
              oncontextmenu={(e) => treeMenu(e, r.item)}
            >
              {#if r.item.kind === 'tree'}
                <Icon name={tab.expanded.includes(r.item.path) ? 'chevronDown' : 'chevronRight'} size={14} />
                <Icon name="folder" size={16} class="ic-folder" />
              {:else}
                <span class="tw"></span>
                <Icon name={isMd(r.item.name) ? 'fileMd' : 'file'} size={16} />
              {/if}
              <span class="tn">{r.item.name}</span>
            </button>
          {:else}
            <div class="muted pad">{!tab.tree[''] ? tl('読み込み中…') : treeName.trim() ? tl('名前に一致するファイルがありません') : tl('条件に合うファイルがありません')}</div>
          {/each}
        </div>
      </div>

      {@render splitHandle()}
      <div class="hist card" data-tour="gitlab-history">
        <div class="row">
          <label for="gl-path">{tl('ファイル')}</label>
          <input id="gl-path" class="input grow" spellcheck="false" placeholder={tl('docs/仕様書.md（ツリーから選べます）')} bind:value={tab.filePath} onkeydown={(e) => e.key === 'Enter' && loadHistory()} />
          <button class="btn small" disabled={!tab.filePath.trim() || !!busy} onclick={() => loadHistory()}>{tl('履歴表示')}</button>
        </div>
        <div class="row">
          <div class="seg" role="tablist" aria-label={tl('一覧の表示')}>
            <button class="btn small" class:on={(tab.histView ?? 'file') === 'file'} role="tab" aria-selected={(tab.histView ?? 'file') === 'file'} onclick={() => setHistView('file')}>{tl('選択中のファイルの履歴')}</button>
            <button class="btn small" class:on={tab.histView === 'graph'} role="tab" aria-selected={tab.histView === 'graph'} onclick={() => setHistView('graph')} data-tour="gitlab-graph"><Icon name="branch" size={16} />{tl('ブランチの流れ')}</button>
          </div>
          {#if tab.histView === 'graph'}
            <label class="chk small" title={tl('今のブランチの流れを一番左の 1 本にします')}><input type="checkbox" checked={app.settings.gitlabGraphPin} onchange={(e) => app.update('gitlabGraphPin', e.currentTarget.checked)} />{tl('{p} を左端に固定', { p: tab.ref || tl('今のブランチ') })}</label>
            <label class="chk small" title={tl('{p} に含まれるコミットだけを出します（マージで入ったコミットも含みます）', { p: tab.ref || tl('今のブランチ') })}><input type="checkbox" checked={app.settings.gitlabGraphOnly} onchange={(e) => app.update('gitlabGraphOnly', e.currentTarget.checked)} />{tl('選択中のブランチのみ')}</label>
            <span class="muted small">{tl('● 選択中のファイルを変更したコミット{p}', { p: tab.commitsBase ? tl('（このブランチのみ）') : '' })}</span>
          {:else}
            <label class="chk small" title={tl('基準のブランチに入っていないコミットだけを出します（main を取り込んでいても、main の変更は出ません）')}><input type="checkbox" checked={app.settings.gitlabOwnOnly} disabled={!!busy} onchange={(e) => (app.update('gitlabOwnOnly', e.currentTarget.checked), syncHistory())} />{tl('このブランチのみ')}</label>
            {#if app.settings.gitlabOwnOnly && baseName}
              <span class="basepick">
                <label class="muted small" for="gl-hist-base">{tl('基準')}</label>
                <GitLabRefPicker id="gl-hist-base" project={tab.project} value={baseName} label={tl('基準のブランチ')} demo={!!tab.demo} onpick={setBase} />
                <BaseHelp />
              </span>
              {#if tab.ref === baseName}<span class="muted small">{tl('基準と同じブランチのため、すべて表示')}</span>{/if}
            {/if}
          {/if}
          {#if filtering}
            <span class="sp"></span>
            <span class="muted small">{tl('絞り込み中 {p} 件', { p: tab.histView === 'graph' ? graphView.commits.length : histRows.length })}</span>
            <button class="btn subtle small" onclick={() => (tab.histFilter = emptyCommitFilter())}>{tl('解除')}</button>
          {/if}
        </div>
        {#if tab.histView === 'graph'}
          <div class="tablewrap" bind:clientWidth={histWrapW}>
            <table class="commits graphtbl fixed" style:width={tableW(graphCols, lrPx * 2)}>
              <colgroup>
                <col style:width={lrWidth} /><col style:width={lrWidth} />
                {#each graphCols as w}<col style:width="{w}px" />{/each}
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th title={tl('左（旧）にするコミット')}>{tl('左')}</th><th title={tl('右（新）にするコミット')}>{tl('右')}</th>
                  <th>{tl('ブランチの流れ')}{@render grip('graph.flow')}</th>
                  <th>{tl('内容')}{@render grip('graph.text')}</th>
                  <th>{tl('日時')}{@render grip('graph.date')}</th>
                  <th>{tl('作成者')}{@render grip('graph.author')}</th>
                </tr>
                {@render filterRow(true)}
              </thead>
              <tbody>
                {#each graphView.commits as c, i (c.id)}
                  <tr class:l={tab.leftRef === c.id} class:r={tab.rightRef === c.id} class:touch={fileCommitIds.has(c.id)}>
                    <td><input type="radio" name="gl-left-g" aria-label={tl('左にする')} checked={tab.leftRef === c.id} onchange={() => (tab.leftRef = c.id)} /></td>
                    <td><input type="radio" name="gl-right-g" aria-label={tl('右にする')} checked={tab.rightRef === c.id} onchange={() => (tab.rightRef = c.id)} /></td>
                    <td class="gcell" title={graphView.layout.rows[i].branch || undefined}><GraphCell row={graphView.layout.rows[i]} width={graphView.layout.maxWidth} mark={fileCommitIds.has(c.id)} /></td>
                    <td class="title" title={c.title}>
                      {#each tab.heads?.[c.id] ?? [] as b}<span class="brl" class:cur={b === tab.ref} style="--c:{graphColor(labelColor(graphView.layout, i, b))}">{b}</span>{/each}
                      <code>{c.shortId || c.id.slice(0, 8)}</code>
                      {c.title}
                    </td>
                    <td class="cut">{fmtDate(c.committedDate)}</td>
                    <td class="cut" title={c.authorName}>{c.authorName}</td>
                  </tr>
                {:else}
                  <tr><td colspan="6" class="muted pad">{!tab.graph ? tl('読み込み中…') : filtering ? tl('条件に合うコミットがありません（読み込んだ分の中）') : app.settings.gitlabGraphOnly ? tl('読み込んだ分に {ref} の先頭のコミットがありません。［さらに読み込む］で続きを出すか、「選択中のブランチのみ」を外してください', { ref: tab.ref }) : tl('コミットがありません')}</td></tr>
                {/each}
              </tbody>
            </table>
            {#if tab.graphMore}<button class="btn subtle small more" onclick={() => loadGraph(true)}>{tl('さらに読み込む')}</button>{/if}
          </div>
        {:else}
        <div class="tablewrap" bind:clientWidth={histWrapW}>
          <table class="commits fixed" style:width={tableW(histCols, lrPx * 2)}>
            <colgroup>
              <col style:width={lrWidth} /><col style:width={lrWidth} />
              {#each histCols as w}<col style:width="{w}px" />{/each}
              <col />
            </colgroup>
            <thead>
              <tr>
                <th title={tl('左（旧）にするコミット')}>{tl('左')}</th><th title={tl('右（新）にするコミット')}>{tl('右')}</th>
                <th>{tl('ハッシュ')}{@render grip('hist.hash')}</th>
                <th>{tl('日時')}{@render grip('hist.date')}</th>
                <th>{tl('作成者')}{@render grip('hist.author')}</th>
                <th>{tl('内容')}{@render grip('hist.text')}</th>
              </tr>
              {@render filterRow(false)}
            </thead>
            <tbody>
              {#each histRows as c (c.id)}
                <tr class:l={tab.leftRef === c.id} class:r={tab.rightRef === c.id}>
                  <td><input type="radio" name="gl-left" aria-label={tl('左にする')} checked={tab.leftRef === c.id} onchange={() => (tab.leftRef = c.id)} /></td>
                  <td><input type="radio" name="gl-right" aria-label={tl('右にする')} checked={tab.rightRef === c.id} onchange={() => (tab.rightRef = c.id)} /></td>
                  <td class="cut"><code>{c.shortId || c.id.slice(0, 8)}</code></td>
                  <td class="cut">{fmtDate(c.committedDate)}</td>
                  <td class="cut" title={c.authorName}>{c.authorName}</td>
                  <td class="title" title={c.title}>{c.title}</td>
                </tr>
              {:else}
                <tr><td colspan="6" class="muted pad">{filtering && tab.commits.length ? tl('条件に合うコミットがありません（読み込んだ分の中）') : busy === tl('履歴を取得中') ? tl('読み込み中…') : missing ? tl('このブランチに、選択中のファイルはありません') : tab.commitsBase ? noOwnCommits(tab.commitsBase) : tl('ファイルを選ぶと、そのファイルを変更したコミットが新しい順に表示されます。')}</td></tr>
              {/each}
            </tbody>
          </table>
          {#if tab.commitsMore}<button class="btn subtle small more" onclick={() => loadHistory(true)}>{tl('さらに読み込む')}</button>{/if}
        </div>
        {/if}
        <div class="row refs">
          <label for="gl-left">{tl('左（旧）')}</label>
          <input id="gl-left" class="input" spellcheck="false" placeholder={tl('ハッシュ・ブランチ・タグ')} bind:value={tab.leftRef} />
          <button class="btn subtle small icon" title={tl('左右を入れ替え')} aria-label={tl('左右を入れ替え')} onclick={() => ([tab.leftRef, tab.rightRef] = [tab.rightRef, tab.leftRef])}><Icon name="swap" size={16} /></button>
          <label for="gl-right">{tl('右（新）')}</label>
          <input id="gl-right" class="input" spellcheck="false" placeholder={tl('ハッシュ・ブランチ・タグ')} bind:value={tab.rightRef} />
        </div>
        <div class="row acts">
          <button class="btn primary" disabled={!tab.filePath.trim() || !tab.leftRef.trim() || !tab.rightRef.trim() || !!busy} onclick={compareVersions}><Icon name="compare" size={16} />{tl('比較')}</button>
          <button class="btn" disabled={!tab.filePath.trim() || !tab.rightRef.trim() || !!busy} onclick={compareWithLocal}>{tl('手元のファイルと比較…')}</button>
          <button class="btn subtle" disabled={!tab.filePath.trim() || !tab.rightRef.trim() || !!busy} onclick={() => previewAt(tab.rightRef, tab.filePath.trim())}><Icon name="book" size={16} />{tl('右のプレビュー')}</button>
          <button class="btn" disabled={!tab.leftRef.trim() || !tab.rightRef.trim() || !!busy} title={tl('左右のコミットで、選んだファイルのフォルダ（未選択ならリポジトリ全体）を比べます。消えたフォルダも分かります')} onclick={() => compareFolderAt(parentFolder(tab.filePath.trim()))}><Icon name="folderCompare" size={16} />{tl('フォルダ比較')}</button>
        </div>
      </div>
    </div>
  {:else if tab.mode === 'free'}
    <div class="freewrap" data-tour="gitlab-free-area"><GitLabFreeCompare {tab} bind:this={freeView} /></div>
  {:else}
    <div class="cols" data-tour="gitlab-mr-area" style="--gs:{split}">
      <div class="mrs card" data-tour="gitlab-mrs">
        <div class="thead">
          <select class="select" bind:value={tab.mrState} onchange={loadMrs} aria-label={tl('状態')}>
            <option value="opened">{tl('オープン')}</option>
            <option value="merged">{tl('マージ済み')}</option>
            <option value="all">{tl('すべて')}</option>
          </select>
          <input class="input grow" placeholder={tl('タイトルで検索')} bind:value={tab.mrSearch} onkeydown={(e) => e.key === 'Enter' && loadMrs()} />
          <button class="btn small icon" title={tl('更新')} aria-label={tl('更新')} onclick={loadMrs}><Icon name="refresh" size={16} /></button>
        </div>
        <div class="tlist">
          {#each tab.mrs ?? [] as m (m.iid)}
            <button class="mrrow" class:sel={(mrLoading ? mrLoading.iid : tab.mr?.mr.iid) === m.iid} aria-busy={mrLoading?.iid === m.iid} onclick={() => openMr(m.iid)}>
              <span class="mrtop">
                <span class="iid">!{m.iid}</span>
                {#if mrLoading?.iid === m.iid}<span class="spin" title={tl('読み込み中')}></span>{/if}
                {#if m.userNotesCount}<span class="notes" title={tl('コメントの数（中身は MR を開いて［コメント取得］で読み込みます）')}><Icon name="comment" size={14} />{m.userNotesCount}</span>{/if}
              </span>
              <span class="mt">{m.title}</span>
              <span class="muted small br">{m.sourceBranch} → {m.targetBranch}</span>
              {@render mrMeta(m)}
            </button>
          {:else}
            <div class="muted pad">{tab.mrs ? tl('マージリクエストがありません') : tl('読み込み中…')}</div>
          {/each}
        </div>
      </div>
      {@render splitHandle()}
      <div class="hist card">
        {#if mrLoading}
          <div class="mrhead">
            <strong>!{mrLoading.iid} {mrLoading.title}</strong>
            {@render mrMeta(mrLoading)}
            <span class="muted small">{mrLoading.sourceBranch} → {mrLoading.targetBranch}</span>
          </div>
          <div class="empty muted mrwait" role="status"><span class="spin"></span>{tl('変更されたファイルを読み込んでいます')}</div>
        {:else if tab.mr}
          <div class="mrhead">
            <button class="mrlink" title={tl('GitLab のマージリクエストの画面を、既定のブラウザーで開きます')} onclick={() => openMrPage(tab.mr!.mr.iid)}><strong>!{tab.mr.mr.iid} {tab.mr.mr.title}</strong><Icon name="external" size={12} /></button>
            {@render mrMeta(tab.mr.mr)}
            <span class="muted small">{tl('{sourceBranch} → {targetBranch} 比較：', { sourceBranch: tab.mr.mr.sourceBranch, targetBranch: tab.mr.mr.targetBranch })}<code>{tab.mr.baseSha.slice(0, 8)}</code>{tl('（マージ先）⇔')} <code>{tab.mr.headSha.slice(0, 8)}</code>{tl('（変更後）')}</span>
            {#if mrOverLimit}<span class="muted small" title={tl('GitLab は、ファイル数（既定 1,000）・変更行の合計（既定 5 万行）・差分の大きさのどれかが上限を超えると、差分を途中（{changesCount}）で打ち切ります。中身が同じまま移動したファイルは名前変更として表示します', { changesCount: tab.mr.mr.changesCount })}>{tl('GitLab が差分を途中までしか返さなかったため（ファイル数・行数・大きさの上限）、ファイルの一覧を突き合わせて全件を求めました')}</span>{/if}
          </div>
          {#if tab.mrThreads}
            <div class="seg mrview" role="tablist" aria-label={tl('表示する一覧')}>
              <button class="btn small" class:on={mrView === 'files'} role="tab" aria-selected={mrView === 'files'} onclick={() => (tab.mrView = 'files')}><Icon name="file" size={14} />{tl('変更ファイル')}<span class="cnt">{mrTotal.toLocaleString('ja-JP')}</span></button>
              <button class="btn small" class:on={mrView === 'comments'} role="tab" aria-selected={mrView === 'comments'} onclick={() => (tab.mrView = 'comments')}><Icon name="comment" size={14} />{tl('コメント')}<span class="cnt">{mrRows.length}</span></button>
            </div>
          {/if}
          {#if mrView === 'comments' && tab.mrThreads}
            <MrCommentList rows={mrRows} project={tab.project} iid={tab.mr.mr.iid} fmt={fmtDate} canOpen={(r) => !!changeOf(r)} onOpen={openThread} />
          {:else}
          <FileFilterBar idPrefix="gl-mr" {ext} bind:name={mrName} onExt={setExt} />
          <div class="mrsplit" bind:this={mrSplitEl} style:--mp={prevRatio}>
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
          <div class="tablewrap" class:withprev={app.settings.gitlabMrPreview} bind:this={mrWrap} bind:clientHeight={mrViewH} bind:clientWidth={mrWrapW} onscroll={onMrScroll} tabindex="0" onkeydown={mrKey}>
            <table class="commits fixed mrtbl" style:width={tableW(mrCols)}>
              <colgroup>
                {#each mrCols as w}<col style:width="{w}px" />{/each}
                <col />
              </colgroup>
              <thead><tr><th class="num sortable" data-tour="gitlab-mr-sort" title={tl('一覧の通し番号（CSV と同じ番号）・クリックで並べ替え')} aria-sort={sortAria('no')} onclick={() => sortMr('no')}>{tl('番号')}{@render sortMark('no')}{@render grip('mr.no')}</th><th class="sortable" title={tl('クリックで並べ替え')} aria-sort={sortAria('kind')} onclick={() => sortMr('kind')}>{tl('状態')}{@render sortMark('kind')}{@render grip('mr.kind')}</th>{#if showReady}<th class="pfcol" data-tour="gitlab-mr-prefetch" title={tl('先読み（緑：済み、灰色：まだ）')} aria-label={tl('先読み')}></th>{/if}<th class="sortable" title={tl('クリックで並べ替え')} aria-sort={sortAria('file')} onclick={() => sortMr('file')}>{tl('ファイル')} <span class="cnt">{mrCount}</span>{@render sortMark('file')}{@render grip('mr.file')}</th>{#if mrNotesCol}<th class="sortable" data-tour="gitlab-mr-notes-ready" title={(showReady ? tl('ファイルを最後に変えたコミット（分岐点から後）・緑の丸：左右の件名を先読み済み') : tl('ファイルを最後に変えたコミット（分岐点から後）')) + '\n' + tl('クリックでコミットの日時の順に並べ替え')} aria-sort={sortAria('commit')} onclick={() => sortMr('commit')}>{tl('コミットメッセージ')}{@render sortMark('commit')}{@render grip('mr.commit')}</th>{/if}{#if noteCount}<th class="num sortable" title={tl('ファイルの行に付いたコメントの数・クリックで並べ替え')} aria-sort={sortAria('notes')} onclick={() => sortMr('notes')}>{tl('コメント')}{@render sortMark('notes')}{@render grip('mr.notes')}</th>{/if}</tr></thead>
              <tbody>
                {#if mrFrom > 0}<tr class="gap" style:height="{mrFrom * mrRowH}px"><td colspan={mrColN}></td></tr>{/if}
                {#each changes.slice(mrFrom, mrTo) as c, k (c.oldPath + '>' + c.newPath)}
                  {@const i = mrFrom + k}
                  <tr class="file" class:sel={selectedChange === i} onclick={() => (selectedChange = i)} ondblclick={() => openChange(c)}>
                    <td class="num">{mrNo.get(c)}</td>
                    <td class="cut"><span class="kind k-{changeKind(c)}">{changeKindLabel(changeKind(c))}</span></td>
                    {#if showReady}
                      {@const r = isReady(c)}
                      <td class="pfcol">{#if r !== null}<span class="pf" class:on={r} title={r ? tl('先読み済み（すぐ開けます）') : tl('まだ読み込んでいません')}></span>{/if}</td>
                    {/if}
                    <td class="title" title={changeLabel(c)}>
                      <span class="fname">
                        <Icon name={isMd(c.newPath) || isMd(c.oldPath) ? 'fileMd' : 'file'} size={16} />
                        <span class="fpath">{changeLabel(c)}</span>
                      </span>
                    </td>
                    {#if mrNotesCol}
                      {@const n = noteOf(c)}
                      {@const nr = showReady ? isNotesReady(c) : null}
                      <td class="cnote" data-tour="gitlab-mr-commit" title={n ? noteTitle(n) : null}>{#if nr !== null}<span class="pf nr" class:on={nr} title={nr ? tl('左右の件名を先読み済み（すぐ出ます）') : tl('左右の件名はまだ読み込んでいません')}></span>{/if}{n ? noteText(n) : ''}</td>
                    {/if}
                    {#if noteCount}<td class="num">{countOf(c) || ''}</td>{/if}
                  </tr>
                {:else}
                  <tr><td colspan={mrColN} class="muted pad">{mrTotal === 0 ? tl('変更されたファイルはありません') : tl('条件に合う変更ファイルはありません。絞り込みを解除すると全 {mrTotal} 件を表示します', { mrTotal })}</td></tr>
                {/each}
                {#if mrTo < changes.length}<tr class="gap" style:height="{(changes.length - mrTo) * mrRowH}px"><td colspan={mrColN}></td></tr>{/if}
              </tbody>
            </table>
          </div>
          {#if app.settings.gitlabMrPreview}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="vsplit" title={tl('ドラッグで高さを変更（ダブルクリックで元に戻す）')} onpointerdown={startPrevResize} ondblclick={() => app.update('gitlabMrPreviewRatio', 0.6)}></div>
            <section class="mrprev" aria-label={tl('プレビュー差分')} data-tour="gitlab-mr-preview">
              <div class="mrprev-head">
                <Icon name="book" size={14} />
                <span class="fpath" title={prevChange ? changeLabel(prevChange) : ''}>{prevChange ? changeLabel(prevChange) : tl('ファイルを選ぶと差分を表示（↑↓で移動）')}</span>
                <span class="grow"></span>
                <div class="seg" role="radiogroup" aria-label={tl('Markdown の表示')}>
                  <button class="btn small" class:on={!prevAsCode} role="radio" aria-checked={!prevAsCode} disabled={!prevIsMd} title={tl('Markdown を見た目（プレビュー）で比べます')} onclick={() => app.update('gitlabMrPreviewView', 'preview')}><Icon name="book" size={14} />{tl('プレビュー')}</button>
                  <button class="btn small" class:on={prevAsCode} role="radio" aria-checked={prevAsCode} disabled={!prevIsMd} title={tl('元のコード（テキスト）で比べます')} onclick={() => app.update('gitlabMrPreviewView', 'code')}><Icon name="code" size={14} />{tl('コード')}</button>
                </div>
                <label class="switch small" title={tl('オンで変わった所だけ、オフでファイル全体を表示')}>
                  <input type="checkbox" checked={!app.settings.gitlabMrPreviewWhole} onchange={(e) => app.update('gitlabMrPreviewWhole', !e.currentTarget.checked)} /><span>{tl('差分のみ')}</span>
                </label>
                <button class="btn small" class:on={app.settings.commitNotes} aria-haspopup="menu" title={tl('コミットの件名の出し方（設定［GitLens］）')} onclick={gitLensMenu}><Icon name="branch" size={14} />GitLens<Icon name="chevronDown" size={12} /></button>
                {#if !prevAsCode}
                <div class="seg" role="radiogroup" aria-label={tl('プレビュー差分の表示')}>
                  <button class="btn small" class:on={app.settings.gitlabMrPreviewMode === 'side'} role="radio" aria-checked={app.settings.gitlabMrPreviewMode === 'side'} onclick={() => app.update('gitlabMrPreviewMode', 'side')}><Icon name="columns" size={14} />{tl('並列')}</button>
                  <button class="btn small" class:on={app.settings.gitlabMrPreviewMode === 'inline'} role="radio" aria-checked={app.settings.gitlabMrPreviewMode === 'inline'} onclick={() => app.update('gitlabMrPreviewMode', 'inline')}><Icon name="strike" size={14} />{tl('見え消し')}</button>
                  <button class="btn small" class:on={app.settings.gitlabMrPreviewMode === 'new'} role="radio" aria-checked={app.settings.gitlabMrPreviewMode === 'new'} onclick={() => app.update('gitlabMrPreviewMode', 'new')}><Icon name="fileMd" size={14} />{tl('新のみ')}</button>
                </div>
                {/if}
              </div>
              <div class="mrprev-body">
                {#if mrPrev?.left && mrPrev.right && prevAsCode}
                  <CodeDiffView left={mrPrev.left} right={mrPrev.right} whole={app.settings.gitlabMrPreviewWhole} register={setCodeCtl} notes={prevNoteList} onBuilt={openedEdge} />
                {:else if mrPrev?.left && mrPrev.right}
                  <PreviewPane mode={app.settings.gitlabMrPreviewMode} left={mrPrev.left} right={mrPrev.right} opts={app.previewOpts} diffOnly={!app.settings.gitlabMrPreviewWhole} split={app.settings.previewSplitRatio} onWide={(w) => app.update('previewWide', w)} register={setPvCtl} notes={app.settings.gitCodeLens ? prevNoteList : null} onCounts={(_, i) => i < 0 && openedEdge()} />
                {:else if mrPrev?.error}
                  <div class="empty muted">{mrPrev.error}</div>
                {:else if mrPrev}
                  <div class="empty muted" role="status"><span class="spin"></span>{tl('ファイルを取得中')}</div>
                {/if}
              </div>
            </section>
          {/if}
          </div>
          {/if}
          <div class="row acts">
            <button class="btn primary" disabled={selectedChange < 0 || !!busy} onclick={() => changes[selectedChange] && openChange(changes[selectedChange])}><Icon name="compare" size={16} />{tl('選択中のファイルを比較')}</button>
            <button class="btn" disabled={!changes.some((c) => isMd(c.newPath) || isMd(c.oldPath)) || !!busy} onclick={openAllChanges}>{tl('Markdown を一括で開く')}</button>
            <button class="btn" disabled={changes.length === 0 || !!busy} title={tl('表示中の一覧（番号・変更ファイル・状態）を保存します')} onclick={exportChangesCsv}><Icon name="export" size={16} />{tl('CSV 出力…')}</button>
            <button class="btn" disabled={!!busy} title={tl('マージ先と変更後で、変更のあったフォルダを比べます。消えたフォルダ・増えたフォルダも分かります')} onclick={compareMrFolders}><Icon name="folderCompare" size={16} />{tl('フォルダ比較')}</button>
            <button class="btn" disabled={!!busy} title={tl('MR のコメントを読み取り、比較の行に付けます。GitLab へは何も送りません')} data-tour="gitlab-mr-comments" onclick={loadMrComments}><Icon name="comment" size={16} />{tl('コメント取得')}</button>
            <label class="chk" title={tl('選んだファイルの差分を、一覧の下にプレビューで表示します')}><input type="checkbox" checked={app.settings.gitlabMrPreview} onchange={(e) => app.update('gitlabMrPreview', e.currentTarget.checked)} />{tl('プレビュー')}</label>
            <span class="muted small">{tl('ダブルクリック・Enter で比較を開きます')}</span>
            {#if prefetchText}
              <span class="prefetch small" class:bad={prefetch?.state === 'failed'} role="status" title={prefetch?.note || tl('MR を選ぶと、変更ファイルの中身とコミットを一覧の順に裏で受け取ります（設定で切り替え）')}>
                {#if prefetch?.state === 'run'}<span class="spin"></span>{:else}<Icon name="info" size={14} />{/if}
                {prefetchText}
                {#if prefetch?.state === 'run'}<button class="btn subtle small" onclick={stopPrefetch}>{tl('中止')}</button>{/if}
              </span>
            {/if}
          </div>
        {:else}
          <div class="empty muted">{tl('一覧からマージリクエストを選ぶと、変更されたファイルが表示されます')}</div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .gl {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 16px;
    overflow: auto;
    background: var(--bg3);
    container-type: inline-size;
  }
  .bar,
  .proj,
  .row,
  .thead {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  /* プロジェクト名が読める幅を残す（足りなければ右の切り替えを下の段へ） */
  .proj :global(.cb) {
    min-width: 240px;
  }
  .thead {
    flex-wrap: nowrap;
  }
  .thead .grow {
    min-width: 60px;
  }
  .refpick {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 60px;
  }
  .refbtn {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
    cursor: pointer;
  }
  .rname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rshade {
    position: fixed;
    inset: 0;
    z-index: 49;
  }
  .reflist {
    position: absolute;
    top: calc(100% + 2px);
    left: 0;
    right: 0;
    min-width: 220px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    padding: 4px;
    box-shadow: var(--shadow16);
  }
  .rfind {
    margin: 2px 2px 4px;
  }
  .ropts {
    max-height: 300px;
    overflow: auto;
  }
  .rhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px 4px;
    font-size: 12px;
  }
  .ropt {
    display: block;
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    color: var(--fg1);
    padding: 4px 8px;
    border-radius: var(--radius-m);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ropt:hover,
  .ropt.focus {
    background: var(--bg-hover);
  }
  .ropt.cur {
    font-weight: 600;
  }
  .rempty {
    padding: 6px 8px;
    font-size: 12px;
  }
  .bar strong {
    font-size: 16px;
  }
  .chip {
    font-size: 12px;
    padding: 2px 10px;
    border-radius: 999px;
    border: 1px solid var(--stroke2);
    background: var(--bg1);
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chip.ok {
    border-color: var(--brand-stroke);
  }
  .chip.ng {
    color: var(--fg2);
  }
  .ap {
    color: var(--brand-fg);
  }
  .sp {
    flex: 1;
  }
  .mrwait {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .spin {
    width: 12px;
    height: 12px;
    border: 2px solid var(--stroke1);
    border-top-color: var(--brand-fg);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .conn {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
  }
  .grow {
    flex: 1;
    min-width: 160px;
  }
  .seg {
    display: inline-flex;
    gap: 2px;
  }
  .seg .btn.on,
  .btn.on {
    background: var(--brand-bg-subtle, var(--bg-selected));
    border-color: var(--brand-stroke);
    color: var(--brand-fg);
  }
  .note.sec {
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .note {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
  }
  .adv summary {
    cursor: pointer;
    font-size: 12.5px;
  }
  .adv .row {
    margin-top: 6px;
  }
  .okmsg {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--success-fg, #107c10);
    font-size: 13px;
  }
  .err {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-radius: var(--radius-m);
    background: var(--danger-bg, #fde7e9);
    color: var(--danger-fg, #a4262c);
    font-size: 13px;
  }
  .empty {
    padding: 32px;
    text-align: center;
  }
  .freewrap {
    flex: 1 0 auto;
    display: flex;
  }
  .cols {
    position: relative;
    flex: 1;
    min-height: 320px;
    display: grid;
    /* 左の欄の幅は境目のドラッグで変える（--gs は割合。設定 gitlabSplitRatio）。狭くしすぎてもブランチを選べる幅は残す */
    grid-template-columns: max(180px, calc((100% - 10px) * var(--gs, 0.32))) minmax(0, 1fr);
    gap: 10px;
  }
  /* 境目のつまみは隙間の中央に置く（列の幅と同じ式） */
  .gsplit {
    left: calc(max(180px, calc((100% - 10px) * var(--gs, 0.32))) + 5px);
  }
  .tree,
  .mrs,
  .hist {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 8px;
    gap: 8px;
  }
  /* 比較ボタンは、ウィンドウが小さくて画面をスクロールするときも下に出し続ける */
  .hist > .acts {
    position: sticky;
    bottom: -12px;
    z-index: 5;
    flex: none;
    margin: -8px -8px -8px;
    padding: 8px;
    border-radius: 0 0 var(--radius-l) var(--radius-l);
    background: var(--bg1);
  }
  /* 先読みの進み具合（右端に寄せる） */
  /* 先読みの列：済み＝緑の●、まだ＝灰色の● */
  .mrtbl .pfcol {
    padding-left: 0;
    padding-right: 0;
    text-align: center;
  }
  .pf {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    vertical-align: middle;
    background: var(--stroke2);
  }
  .pf.on {
    background: var(--success);
  }
  /* コミットメッセージの先読み：件名の左に同じ丸 */
  .pf.nr {
    margin-right: 6px;
    vertical-align: 1px;
  }
  .prefetch {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
    color: var(--fg2);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .prefetch.bad {
    color: var(--danger);
  }
  .tlist {
    flex: 1;
    overflow: auto;
    min-height: 0;
  }
  .trow,
  .mrrow {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    border: 0;
    background: transparent;
    color: var(--fg1);
    text-align: left;
    padding: 3px 8px;
    border-radius: var(--radius-s, 4px);
    cursor: pointer;
  }
  .mrrow {
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 6px 8px;
  }
  .trow:hover,
  .mrrow:hover {
    background: var(--bg-hover);
  }
  .trow.sel,
  .mrrow.sel {
    background: var(--bg-selected);
  }
  .tw {
    width: 14px;
  }
  .tn,
  .mt {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }
  .iid {
    font-size: 12px;
    color: var(--fg2);
  }
  .mrtop {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .notes {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 12px;
    color: var(--fg2);
    font-variant-numeric: tabular-nums;
  }
  .pad {
    padding: 10px;
  }
  .small {
    font-size: 12px;
  }
  .tablewrap {
    flex: 1;
    overflow: auto;
    min-height: 120px;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-m);
    background: var(--bg1);
  }
  .graphtbl td {
    height: 28px;
    padding-top: 0;
    padding-bottom: 0;
  }
  .graphtbl td.gcell {
    padding: 0 4px;
    /* 列を狭めたら図の右側を隠す（上下は行の境目で線がつながるようはみ出させる） */
    overflow-x: clip;
    overflow-y: visible;
  }
  .graphtbl tr.touch .title {
    font-weight: 600;
  }
  .brl {
    display: inline-block;
    margin-right: 4px;
    padding: 0 6px;
    border-radius: 9px;
    font-size: 11px;
    line-height: 18px;
    font-weight: 600;
    color: var(--fg1);
    background: color-mix(in srgb, var(--c) 28%, var(--bg1));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 70%, transparent);
  }
  table.commits {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  /* 列の幅を見出しで決める（ドラッグで変えられる） */
  table.commits.fixed {
    table-layout: fixed;
  }
  .commits thead {
    position: sticky;
    top: 0;
    z-index: 2;
  }
  .commits th {
    white-space: nowrap;
    position: relative;
    background: var(--bg2);
    text-align: left;
    font-weight: 600;
    padding: 5px 8px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* 見出しのクリックで並べ替え */
  .commits th.sortable {
    cursor: pointer;
    user-select: none;
  }
  .commits th.sortable:hover {
    background: var(--bg-hover);
  }
  .sortmark {
    display: inline-flex;
    margin-left: 4px;
    vertical-align: -2px;
    color: var(--fg2);
  }
  .commits thead tr:last-child th {
    border-bottom: 1px solid var(--stroke2);
  }
  .commits tr.filt th {
    padding: 0 4px 4px;
  }
  .finput {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    height: 24px;
    padding: 0 6px;
    font: inherit;
    font-weight: normal;
    font-size: 12px;
    color: var(--fg1);
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-s, 4px);
  }
  .finput:focus {
    outline: 2px solid var(--brand-stroke);
    outline-offset: -1px;
  }
  .commits td.cut {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chk {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .brl.cur {
    outline: 2px solid var(--fg1);
    outline-offset: 0;
  }
  .commits td {
    padding: 4px 8px;
    border-bottom: 1px solid var(--stroke3);
  }
  /* 変更ファイルの一覧：行の高さをそろえる（見えている行だけを描くため） */
  .mrtbl tr.file td {
    height: 28px;
    padding-top: 0;
    padding-bottom: 0;
    white-space: nowrap;
  }
  .commits.mrtbl tr.gap td,
  .commits.mrtbl tr.gap:hover td {
    padding: 0;
    border: 0;
    background: none;
  }
  /* 左・右に選んだ行（どちらかは先頭の ○ で分かる） */
  .commits tr.l td,
  .commits tr.r td {
    background: var(--bg-selected);
  }
  /* 見出しの「基準」とブランチの欄を離さない */
  .basepick {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .commits tr.sel td {
    background: var(--bg-selected);
  }
  .commits tbody tr:hover td {
    background: var(--bg-hover);
  }
  .title {
    max-width: 0;
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .more {
    margin: 6px;
  }
  .refs .input {
    flex: 1;
    min-width: 140px;
    font-family: var(--code-font, monospace);
  }
  .mrmeta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 12px;
    color: var(--fg2);
  }
  .mrmeta .who {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--fg1);
  }
  .mrmeta .when {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .mrmeta .lbl {
    font-size: 11px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--bg2);
    color: var(--fg2);
  }
  .mrmeta .lbl.merged {
    background: var(--brand-bg2);
    color: var(--brand-fg);
  }
  .mrhead {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  /* MR のタイトル：押すと GitLab の画面をブラウザーで開く */
  .mrlink {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--brand-fg, var(--accent));
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .mrlink:hover strong {
    text-decoration: underline;
  }
  .mrview {
    align-self: flex-start;
  }
  /* 変更ファイルのプレビュー：一覧の下に、一覧より広めに取る */
  .mrsplit {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .tablewrap.withprev {
    flex: 1 1 0;
    min-height: 60px;
  }
  .vsplit {
    flex: none;
    height: 8px;
    cursor: row-resize;
    position: relative;
  }
  .vsplit::after {
    content: '';
    position: absolute;
    left: 45%;
    right: 45%;
    top: 3px;
    height: 2px;
    border-radius: 1px;
    background: var(--stroke1);
  }
  .vsplit:hover::after {
    background: var(--brand-fg);
  }
  .mrprev {
    flex: 0 0 calc(var(--mp, 0.6) * 100%);
    min-height: 120px;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-m);
    overflow: hidden;
    background: var(--bg1);
  }
  .mrprev-head {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--stroke2);
    background: var(--bg2);
    min-width: 0;
  }
  .mrprev-head .fpath {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mrprev-head .grow {
    flex: 1;
  }
  .mrprev-head .switch {
    gap: 6px;
    margin: 0 4px;
    white-space: nowrap;
    font-size: var(--fs-caption, 12px);
  }
  .mrprev-body {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .mrprev-body .empty {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .mrview .cnt {
    margin-left: 4px;
    color: var(--fg3);
    font-variant-numeric: tabular-nums;
  }
  .mrview .on .cnt {
    color: inherit;
  }
  /* 状態：枠は付けず、文字の色で見分ける */
  .kind {
    font-size: 12px;
  }
  .k-追加 {
    color: var(--success);
  }
  .k-削除 {
    color: var(--danger);
  }
  .k-名前変更 {
    color: var(--renamed);
  }
  .commits .num {
    width: 1%;
    white-space: nowrap;
    text-align: right;
    color: var(--fg2);
    font-variant-numeric: tabular-nums;
  }
  .cnt {
    margin-left: 6px;
    font-weight: 400;
    font-size: 12px;
    color: var(--fg2);
  }
  /* ファイルの名前（先頭にアイコン） */
  .fname {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .fname .fpath {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* ファイルを最後に変えたコミットの件名（「コミットメッセージ」の列。狭ければ省く） */
  td.cnote {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--fg2);
  }
  code {
    font-size: 12px;
  }
  /* 幅が狭いときはツリー（一覧）と履歴を縦に並べる（後に書いて上の指定より優先）。
     高さが足りなければ画面全体をスクロールさせ、中身をカードからはみ出させない */
  @container (max-width: 760px) {
    .cols {
      flex: 1 0 690px;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(220px, 2fr) minmax(460px, 3fr);
    }
    .gsplit {
      display: none;
    }
  }
</style>
