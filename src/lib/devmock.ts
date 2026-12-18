/**
 * 開発用モック（`pnpm dev` をブラウザで開いたときだけ使用。本番ビルドには含まれない）。
 */
import { LIST_STAGE } from './progress';
import type { DirEntryInfo, EntryStatus, FolderCompareResult, FolderEntry, TextDoc } from './types';

const OLD = `# 経費精算システム 要件定義書

## 1. 目的
本書は、経費精算システムの刷新にあたり、業務要件を定義するものである。
申請から承認までの期間を **5営業日** 以内に短縮することを目標とする。

## 2. 対象範囲
- 交通費精算
- 出張旅費精算
- 交際費精算

## 3. 承認フロー

\`\`\`mermaid
flowchart LR
  A[申請者] --> B{上長承認}
  B -->|承認| C[経理確認]
  B -->|差戻し| A
  C --> D[支払]
\`\`\`

## 4. 画面一覧

| No | 画面名 | 利用者 |
|----|--------|--------|
| 1 | 申請入力 | 全社員 |
| 2 | 承認一覧 | 管理職 |

## 5. 非機能要件
応答時間は3秒以内とする。

\`\`\`yaml
timeout: 3s
\`\`\`

![構成図](https://example.com/diagram.png)

## 6. シーケンス

\`\`\`mermaid
sequenceDiagram
  participant U as 利用者
  participant S as システム
  U->>S: 申請
  S-->>U: 受付完了
\`\`\`
`;

const NEW = `# 経費精算システム 要件定義書

## 1. 目的
本書は、経費精算システムの刷新にあたり、業務要件および非機能要件を定義するものである。
申請から承認までの期間を **3営業日** 以内に短縮することを目標とする。

## 2. 対象範囲
- 交通費精算
- 出張旅費精算
- 交際費精算
- 立替経費精算（新規）

## 3. 承認フロー

\`\`\`mermaid
flowchart LR
  A[申請者] --> B{上長承認}
  B -->|承認| C[経理確認 (一次)]
  B -->|差戻し| A
  C --> E[部長承認]
  E --> D[支払]
  end --> D
\`\`\`

## 4. 画面一覧

| No | 画面名 | 利用者 |
|----|--------|--------|
| 1 | 申請入力 | 全社員 |
| 2 | 承認一覧 | 管理職・部長 |
| 3 | 支払管理 | 経理部 |

## 5. 非機能要件
応答時間は2秒以内とする。
同時接続数は500ユーザーを想定する。

\`\`\`yaml
timeout: 2s
max_connections: 500
\`\`\`

## 6. シーケンス

\`\`\`mermaid
sequencediagram
  participant U as 利用者
  participant S as システム
  U->>S: 申請
  S-->>U: 受付完了
  S->>U
\`\`\`
`;

const files: Record<string, string> = {
  'C:\\Docs\\v1\\要件定義書.md': OLD,
  'C:\\Docs\\v2\\要件定義書.md': NEW,
  'C:\\Docs\\v2\\README.md': '# README\n\nサンプルです。\n\n- [ ] 未完了タスク\n- [x] 完了タスク\n\n[外部リンク](https://example.com)\n',
  // 用語集（設定の［用語集］で選ぶと読む）
  'C:\\Docs\\用語集.csv': '使わない表記,正しい表記,説明\n申請書、申込書,申請フォーム,画面の名前に合わせる\n承認者,決裁者,\nシステム,仕組み,\n',
};

/** 大規模サンプル（samples/large・samples/design）。開くときだけ読み込む */
const LARGE = import.meta.glob(['../../samples/large/**/*.md', '../../samples/design/**/*.md', '../../samples/mermaid-text-diff/**/*.md'], { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
const largePath = (k: string) => `C:\\Docs\\${k.match(/\/samples\/([^/]+)\//)?.[1] ?? 'large'}\\${k.includes('/old/') ? 'old' : 'new'}\\${k.split('/').pop()}`;
for (const k of Object.keys(LARGE)) files[largePath(k)] ??= '';
async function loadLarge(path: string) {
  for (const [k, load] of Object.entries(LARGE)) if (largePath(k) === path && !files[path]) files[path] = await load();
}

let settings: Record<string, unknown> = {};
const reviews: Record<string, unknown> = {};

function doc(path: string): TextDoc {
  const text = files[path];
  if (text === undefined) throw new Error(`ファイルが見つかりません: ${path}`);
  return {
    path,
    name: path.split('\\').pop() ?? path,
    text,
    encoding: 'UTF-8',
    bom: false,
    eol: 'LF',
    size: text.length,
    modified: Date.now(),
    readonly: false,
    binary: false,
  };
}

// ---------------------------------------------------------------- GitLab（偽のプロジェクト）
const SHA = { v1: '1111111111111111111111111111111111111111', v2: '2222222222222222222222222222222222222222', v3: '3333333333333333333333333333333333333333' };
// ?approve：接続の承認を済ませた状態で始める（確認のダイアログを出せないブラウザーで画面を確かめるとき）
let glApproved = new URLSearchParams(location.search).has('approve');
/** 開発用：別ウィンドウ（ポップアップ）の代わりに開いたブラウザーのウィンドウ */
let popupWin: Window | null = null;
// 追加した言語パック（開発用の模擬）
let langPacks: unknown[] = [];
let glToken = false;
let glLogin = '';
function glStatus() {
  const url = String(settings.gitlabUrl ?? '').trim();
  return { url, configured: !!url, approved: glApproved, tokenSaved: glToken, loggedIn: !!glLogin, loginUser: glLogin, error: url ? '' : 'GitLab の URL を設定してください' };
}
/** MR の変更ファイルにある、Markdown 以外のコード（色分けの確認用）。[変更前, 変更後] */
const GL_CODE: Record<string, [string, string]> = {
  'tools/report.py': ['import csv\n\n\ndef total(rows):\n    s = 0\n    for r in rows:\n        s += int(r["amount"])\n    return s\n', 'import csv\nfrom collections import defaultdict\n\n\ndef total(rows, by="dept"):\n    s = defaultdict(int)  # 部門ごと\n    for r in rows:\n        s[r[by]] += int(r["amount"])\n    return dict(s)\n'],
  'tools/setup.bat': ['@echo off\nset APP=keihi\necho Setup %APP%\n', '@echo off\nsetlocal\nrem 初期設定\nset APP=keihi\nif not exist node_modules (\n  call npm install\n)\necho Setup %APP% done\n'],
};
const isGlCode = (p: string) => p in GL_CODE;

function glText(sha: string, path: string): string {
  if (sha.startsWith('0000000')) return '';
  if (isGlCode(path)) return GL_CODE[path][sha === SHA.v3 ? 1 : 0];
  if (!path.endsWith('.md')) return 'binary';
  if (sha === SHA.v1) return OLD;
  if (sha === SHA.v2) return NEW;
  return NEW.replace('3営業日', '2営業日');
}
/**
 * 模擬の遅さ：実際の環境（拠点間の距離・VPN・10GB のリポジトリ）に合わせ、1 回の要求に約 3 秒かける。
 * 画面だけを急いで確かめるときは、http://localhost:1420/?gl=0.1 のように秒数を付けて開く
 */
const GL_SEC = Number(new URLSearchParams(globalThis.location?.search ?? '').get('gl') ?? 3);
let glConnected = false;
/** Rust がコミットごとに覚えているもの（2 回目からは通信しない） */
const glKnown = new Set<string>();
/** 要求 n 回分だけ待つ。op：中止できる取得の番号、step：1 回終わるたびに呼ぶ */
async function glRequests(n: number, op?: number, step?: (i: number) => void) {
  for (let i = 1; i <= n; i++) {
    // 最初の 1 回は、接続の確立（VPN・証明書）にもう 1 回分の半分
    const end = Date.now() + GL_SEC * 1000 * (0.8 + Math.random() * 0.4 + (glConnected ? 0 : 0.5));
    glConnected = true;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, Math.min(100, Math.max(1, end - Date.now()))));
      if (op !== undefined && glCancelled.has(op)) {
        glCancelled.delete(op);
        throw new Error('取得を中止しました');
      }
    }
    step?.(i);
  }
}
/** 1 つの操作で GitLab へ送る要求の回数（進み具合を出すものは、それぞれの中で待つ） */
function glCount(cmd: string, a: Record<string, unknown>): number {
  const full = (r: unknown) => /^[0-9a-f]{40}$/.test(String(r));
  const once = (key: string) => {
    if (glKnown.has(key)) return 0;
    glKnown.add(key);
    return 1;
  };
  switch (cmd) {
    case 'gitlab_check':
      return 2;
    case 'gitlab_branches':
      return a.search ? 1 : 2;
    case 'gitlab_tree':
      return full(a.gitRef) ? once(`tree|${a.gitRef}|${a.path}`) : 1;
    case 'gitlab_read_file':
      return once(`file|${a.sha}|${a.path}`);
    case 'gitlab_read_files':
      // Git でまとめて受け取る：まだ受け取っていないファイルがあっても 1 回
      return Math.min(1, (a.items as [string, string][]).reduce((n, [sha, path]) => n + once(`file|${sha}|${path}`), 0));
    case 'gitlab_merge_request':
      return 2;
    case 'gitlab_range_log':
      // Git で範囲のコミットとフォルダの一覧を受け取る（1〜2 回）。2 回目からは通信しない
      return once(`range|${a.from}|${a.to}`) * 2;
    case 'gitlab_blame':
      // 範囲の中の版の中身を、まとめて 1 回で受け取る
      return once(`blame|${a.from}|${a.to}|${a.path}`);
    case 'gitlab_blame_old':
      // 過去 256 コミットの歴史（初回だけ）と、その中の版の中身
      return once(`blameold|${a.from}|${a.path}`);
    case 'gitlab_prefetch_files':
    case 'gitlab_prefetch_notes':
      // 進み具合は中で模擬する
      return 0;
    case 'gitlab_open_mr':
    case 'gitlab_files':
    case 'gitlab_compare_folders':
    case 'gitlab_folder_files':
      return 0;
  }
  return 1;
}
/** 中止された取得の番号（Rust と同じく取得ごとに分ける） */
const glCancelled = new Set<number>();
type GlChannel = { onmessage?: (p: { stage: string; done: number; total: number | null; items?: number[] }) => void } | undefined;
/** 一覧の取得の模擬：100 件ごとに要求 1 回（［中止］で止まる） */
async function glPages(a: Record<string, unknown>, stage: string, total: number) {
  const ch = a.onProgress as GlChannel;
  await glRequests(Math.ceil(total / 100), Number(a.op), (i) => ch?.onmessage?.({ stage, done: Math.min(total, i * 100), total }));
}
/** 変わったフォルダを調べる取得の模擬：1 フォルダごとに左右で要求 2 回 */
async function glFolders(a: Record<string, unknown>, stage: string, folders: number) {
  const ch = a.onProgress as GlChannel;
  ch?.onmessage?.({ stage, done: 0, total: null });
  await glRequests(folders * 2, Number(a.op), (i) => i % 2 === 0 && ch?.onmessage?.({ stage, done: i / 2, total: null }));
}
/** フォルダ比較の取得の模擬：Git が使えれば一覧を要求 2 回で受け取る。使えなければ（?nogit）1 フォルダずつ */
async function glListing(a: Record<string, unknown>, folders: number) {
  if (new URLSearchParams(location.search).has('nogit')) return glFolders(a, 'Git が入っていない：変わったフォルダを調べています', folders);
  const ch = a.onProgress as GlChannel;
  ch?.onmessage?.({ stage: LIST_STAGE, done: 0, total: null });
  await glRequests(2, Number(a.op), (i) => ch?.onmessage?.({ stage: LIST_STAGE, done: i * 50, total: 100 }));
}
/** 大量の変更ファイル（進み具合の表示の確認用） */
/** `?big=100000`：大量のファイルで画面の速さを確かめる（MR 15・片側だけのフォルダの中身・ファイルの一覧） */
const BIG = Number(new URLSearchParams(location.search).get('big')) || 0;
function manyChanges(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const p = `docs/章${String(Math.floor(i / 100) + 1).padStart(2, '0')}/節${String(i + 1).padStart(4, '0')}.md`;
    return { oldPath: p, newPath: p, newFile: i % 7 === 0, renamedFile: false, deletedFile: i % 11 === 0 && i % 7 !== 0 };
  });
}
async function mockGitLab(cmd: string, a: Record<string, unknown>): Promise<unknown> {
  const net = ['gitlab_check', 'gitlab_projects', 'gitlab_project', 'gitlab_branches', 'gitlab_tree', 'gitlab_resolve', 'gitlab_file_commits', 'gitlab_all_commits', 'gitlab_read_file', 'gitlab_read_files', 'gitlab_prefetch_files', 'gitlab_merge_requests', 'gitlab_merge_request', 'gitlab_mr_discussions', 'gitlab_open_mr', 'gitlab_compare_folders', 'gitlab_folder_files', 'gitlab_files', 'gitlab_login', 'gitlab_range_log', 'gitlab_blame', 'gitlab_blame_old', 'gitlab_prefetch_notes'];
  if (net.includes(cmd)) {
    if (!glStatus().configured) throw new Error('GitLab の URL を設定してください');
    if (cmd !== 'gitlab_login' && !glToken && !glLogin) throw new Error('GitLab にログインしていません（GitLab 画面の「接続設定」で、アクセストークンを保存するか ID・パスワードでログインしてください）');
    if (!glApproved) {
      if (!window.confirm(`GitLab への接続の確認（開発用の模擬）\n${glStatus().url}`)) throw new Error('GitLab への接続を許可しなかったため、取得しませんでした');
      glApproved = true;
    }
    if (!a.counted) await glRequests(glCount(cmd, a));
  }
  const commits = [
    { id: SHA.v3, shortId: '33333333', title: '承認期間を2営業日に変更', authorName: '佐藤 花子', committedDate: '2026-12-03T10:00:00+09:00', parentIds: [SHA.v2] },
    { id: SHA.v2, shortId: '22222222', title: '第2版（立替経費を追加）', authorName: '山田 太郎', committedDate: '2026-11-20T15:30:00+09:00', parentIds: [SHA.v1] },
    { id: SHA.v1, shortId: '11111111', title: '初版', authorName: '山田 太郎', committedDate: '2026-11-01T09:00:00+09:00', parentIds: [] },
  ];
  // ?commits=200：履歴が多いときの画面を確かめる
  const extra = Number(new URLSearchParams(location.search).get('commits') ?? 0);
  for (let i = 0; i < extra; i++) commits.push({ id: `${i}`.padStart(40, 'a'), shortId: `${i}`.padStart(8, 'a'), title: `以前の変更 ${extra - i}`, authorName: '山田 太郎', committedDate: '2026-10-01T09:00:00+09:00', parentIds: [] });
  switch (cmd) {
    case 'gitlab_status':
      return glStatus();
    case 'gitlab_save_token':
      glToken = true;
      return glStatus();
    case 'gitlab_delete_token':
      glToken = false;
      return glStatus();
    case 'gitlab_login':
      if (String(a.password) !== 'test') throw new Error('ログインできません（ID・パスワードを確認してください）');
      glLogin = String(a.username);
      return glStatus();
    case 'gitlab_logout':
      glLogin = '';
      return glStatus();
    case 'gitlab_check':
      return { version: '16.3.8-ee', username: glLogin || 'yamada', name: '山田 太郎' };
    case 'gitlab_projects': {
      const names = ['文書管理/経費精算', '文書管理/勤怠管理', '共通/用語集', ...Array.from({ length: 117 }, (_, i) => `group${(i % 9) + 1}/subgroup/repo-${String(i + 1).padStart(3, '0')}`)];
      const q = String(a.search ?? '').toLowerCase();
      const hit = names.filter((n) => n.toLowerCase().includes(q));
      return { projects: hit.slice(0, 100).map((n, i) => ({ id: i + 1, name: n.split('/').pop(), pathWithNamespace: n, defaultBranch: 'main', webUrl: '' })), hasMore: hit.length > 100 };
    }
    case 'gitlab_project':
      if (!String(a.project).includes('/')) throw new Error('見つかりません（プロジェクト名・パス・ハッシュ・番号を確認してください）');
      return { id: 7, name: 'docs', pathWithNamespace: String(a.project), defaultBranch: 'main', webUrl: '' };
    case 'gitlab_branches': {
      // 候補一覧の確認用に、たくさんのブランチを返す
      const extra = Array.from({ length: 120 }, (_, i) => ({ name: `feature/task-${String(i + 1).padStart(3, '0')}`, default: false, commit: { id: SHA.v2 } }));
      const all = [{ name: 'main', default: true, commit: { id: SHA.v2 } }, { name: 'feature/keihi-v3', default: false, commit: { id: SHA.v3 } }, ...extra];
      const q = String(a.search ?? '');
      return q ? all.filter((b) => b.name.includes(q)) : all;
    }
    case 'gitlab_tree': {
      const p = String(a.path);
      if (p === '') return [{ name: 'docs', path: 'docs', kind: 'tree' }, { name: 'README.md', path: 'README.md', kind: 'blob' }];
      if (p === 'docs') return [{ name: '設計', path: 'docs/設計', kind: 'tree' }, { name: 'img.png', path: 'docs/img.png', kind: 'blob' }, { name: '要件定義書.md', path: 'docs/要件定義書.md', kind: 'blob' }];
      if (p === 'docs/設計') return [{ name: '基本設計書.md', path: 'docs/設計/基本設計書.md', kind: 'blob' }];
      return [];
    }
    case 'gitlab_resolve': {
      const r = String(a.gitRef);
      const hit = r === 'main' || r.startsWith('feature/') ? commits[0] : commits.find((c) => c.id.startsWith(r));
      if (!hit) throw new Error('見つかりません（プロジェクト名・パス・ハッシュ・番号を確認してください）');
      return hit;
    }
    case 'gitlab_file_commits':
      // task-002 には、どのファイルも無い
      if (a.gitRef === 'feature/task-002') return { commits: [], hasMore: false };
      // ［このブランチのみ］：main に無いのは最新の 1 件だけ（task-001 は 1 件も無い）
      if (a.base) return { commits: a.gitRef === 'feature/task-001' ? [] : commits.slice(0, 1), hasMore: false };
      return { commits, hasMore: false };
    case 'gitlab_all_commits':
      return { commits, hasMore: false };
    case 'gitlab_prefetch_files': {
      // Git でまとめて受け取る模擬：最初は 8 件、あとは 150〜300 件ずつ、要求 1 回ずつ
      // 追加・削除の反対側（NULL_SHA）は受け取らない。そろったファイルは、渡された並びの番号で知らせる
      const idx = (a.items as [string, string][]).map(([sha], i) => (sha.startsWith('0000000') ? -1 : i)).filter((i) => i >= 0);
      const total = idx.length;
      const ch = a.onProgress as GlChannel;
      const sizes: number[] = [];
      for (let left = total, k = 0; left > 0; k++) {
        const n = Math.min(left, [8, 40, 150][k] ?? 300);
        sizes.push(n);
        left -= n;
      }
      let done = 0;
      ch?.onmessage?.({ stage: 'ファイルを先読み中', done: 0, total });
      await glRequests(sizes.length, Number(a.op), (i) => {
        const from = done;
        done = sizes.slice(0, i).reduce((x, y) => x + y, 0);
        ch?.onmessage?.({ stage: 'ファイルを先読み中', done, total, items: idx.slice(from, done) });
      });
      return { total, had: 0, fetched: total, error: null, unused: false };
    }
    case 'gitlab_prefetch_notes': {
      // 行ごとのコミットに要る中身をまとめて受け取る模擬：40 件、150 件、あとは 300 件ずつ、要求 1 回ずつ
      const total = (a.files as unknown[]).length;
      const ch = a.onProgress as GlChannel;
      const sizes: number[] = [];
      for (let left = total, k = 0; left > 0; k++) {
        const n = Math.min(left, [40, 150][k] ?? 300);
        sizes.push(n);
        left -= n;
      }
      let done = 0;
      ch?.onmessage?.({ stage: 'コミットメッセージを先読み中', done: 0, total });
      await glRequests(sizes.length + 1, Number(a.op), (i) => {
        if (i === 1) return;
        const from = done;
        done = sizes.slice(0, i - 1).reduce((x, y) => x + y, 0);
        ch?.onmessage?.({ stage: 'コミットメッセージを先読み中', done, total, items: Array.from({ length: done - from }, (_, k) => from + k) });
      });
      return { total, had: 0, fetched: total, error: null, unused: false };
    }
    case 'gitlab_read_files':
      return Promise.all((a.items as [string, string][]).map(([sha, path]) => mockGitLab('gitlab_read_file', { project: a.project, sha, path, counted: true })));
    case 'gitlab_read_file': {
      const path = String(a.path);
      const sha = String(a.sha);
      const text = glText(sha, path);
      const name = path.split('/').pop()!;
      return { path: `gitlab:${sha}:${a.project}:${path}`, name: sha.startsWith('0000000') ? `${name}（なし）` : `${name}@${sha.slice(0, 8)}`, text, encoding: 'UTF-8', bom: false, eol: 'LF', size: text.length, modified: 0, readonly: true, binary: !path.endsWith('.md') && !isGlCode(path) };
    }
    case 'gitlab_merge_requests':
      // 本物と同じく、状態（opened・merged・all）で絞る
      return [
        { iid: 12, title: '経費精算 要件定義書 第3版', state: 'opened', sourceBranch: 'feature/keihi-v3', targetBranch: 'main', author: { name: '佐藤 花子', username: 'sato' }, createdAt: '2026-11-30T09:12:00+09:00', updatedAt: '2026-12-03T10:00:00+09:00', webUrl: '', userNotesCount: 4 },
        { iid: 9, title: 'README の誤字修正', state: 'opened', sourceBranch: 'fix/readme', targetBranch: 'main', author: { name: '山田 太郎', username: 'yamada' }, createdAt: '2026-11-27T16:40:00+09:00', updatedAt: '2026-11-28T10:00:00+09:00', webUrl: '', userNotesCount: 0 },
        { iid: 15, title: '全章の書式統一（2,500 ファイル）', state: 'opened', sourceBranch: 'chore/format', targetBranch: 'main', author: { name: '山田 太郎', username: 'yamada' }, createdAt: '2026-11-20T13:05:00+09:00', updatedAt: '2026-11-25T10:00:00+09:00', webUrl: '' },
        { iid: 7, title: '用語集の追加', state: 'merged', sourceBranch: 'feature/glossary', targetBranch: 'main', author: { name: '鈴木 一郎', username: 'suzuki' }, createdAt: '2026-11-10T11:20:00+09:00', updatedAt: '2026-11-14T18:30:00+09:00', mergedAt: '2026-11-14T18:30:00+09:00', webUrl: '', userNotesCount: 12 },
      ].filter((m) => a.state === 'all' || !a.state || m.state === a.state);
    case 'gitlab_git_status': {
      const no = new URLSearchParams(location.search).has('nogit');
      return { installed: !no, usable: !no, version: no ? '' : '2.41.0', lastError: new URLSearchParams(location.search).get('giterr') ?? '' };
    }
    case 'gitlab_server_data':
      return mockServerData;
    case 'gitlab_server_data_delete': {
      const gone = mockServerData.filter((d) => a.id === null || d.id === a.id);
      mockServerData = mockServerData.filter((d) => !gone.includes(d));
      return gone.reduce((n, d) => n + d.bytes, 0);
    }
    case 'gitlab_cache_info':
      return { bytes: mockCacheBytes, files: mockCacheBytes ? 42 : 0, enabled: settings.gitlabCache !== false, maxBytes: 256 * 1024 * 1024 };
    case 'gitlab_cache_clear': {
      const n = mockCacheBytes;
      mockCacheBytes = 0;
      glKnown.clear();
      return n;
    }
    case 'gitlab_cancel':
      glCancelled.add(Number(a.op));
      return null;
    case 'gitlab_files':
      await glPages(a, 'ファイルの一覧を取得中', 50_000);
      return ['README.md', 'docs/要件定義書.md', 'docs/旧資料.md', 'docs/追加資料.md', 'docs/設計/設計.md', 'docs/設計/基本設計書.md', 'docs/img.png', ...manyChanges(BIG || 40).map((c) => c.newPath)];
    case 'gitlab_merge_request':
      if (Number(a.iid) === 15) {
        await glPages(a, '変更ファイルを取得中', 1000);
        await glListing(a, 25);
        return { mr: { iid: 15, title: '全章の書式統一（2,500 ファイル）', state: 'opened', sourceBranch: 'chore/format', targetBranch: 'main', author: { name: '山田 太郎', username: 'yamada' }, createdAt: '2026-11-20T13:05:00+09:00', updatedAt: '2026-11-25T10:00:00+09:00', webUrl: '', changesCount: '1000+' }, baseSha: SHA.v2, headSha: SHA.v3, changes: manyChanges(BIG || 2500) };
      }
      return {
        mr: { iid: Number(a.iid), title: '経費精算 要件定義書 第3版', state: 'opened', sourceBranch: 'feature/keihi-v3', targetBranch: 'main', author: { name: '佐藤 花子', username: 'sato' }, createdAt: '2026-11-30T09:12:00+09:00', updatedAt: '2026-12-03T10:00:00+09:00', webUrl: '' },
        baseSha: SHA.v2,
        headSha: SHA.v3,
        changes: [
          { oldPath: 'docs/要件定義書.md', newPath: 'docs/要件定義書.md', newFile: false, renamedFile: false, deletedFile: false },
          { oldPath: 'docs/追加資料.md', newPath: 'docs/追加資料.md', newFile: true, renamedFile: false, deletedFile: false },
          { oldPath: 'docs/旧資料.md', newPath: 'docs/旧資料.md', newFile: false, renamedFile: false, deletedFile: true },
          { oldPath: 'docs/設計/設計.md', newPath: 'docs/設計/基本設計書.md', newFile: false, renamedFile: true, deletedFile: false },
          { oldPath: 'docs/img.png', newPath: 'docs/img.png', newFile: false, renamedFile: false, deletedFile: false },
          { oldPath: 'tools/report.py', newPath: 'tools/report.py', newFile: false, renamedFile: false, deletedFile: false },
          { oldPath: 'tools/setup.bat', newPath: 'tools/setup.bat', newFile: false, renamedFile: false, deletedFile: false },
        ],
      };
    case 'gitlab_range_log': {
      if (new URLSearchParams(location.search).has('nogit')) return null;
      const mine = [commits[0], { ...commits[0], id: 'c'.repeat(40), shortId: 'cccccccc', title: '表の列を見直す', authorName: '鈴木 一郎', committedDate: '2026-12-02T17:20:00+09:00' }];
      const paths = ['docs/要件定義書.md', 'docs/追加資料.md', 'docs/旧資料.md', 'docs/設計/基本設計書.md', 'docs/設計/設計.md', 'docs/img.png', 'tools/report.py', 'tools/setup.bat', ...manyChanges(BIG || 2500).map((c) => c.newPath)];
      return { commits: mine, files: paths.map((p, i) => [p, i % 3 === 1 ? 1 : 0]) };
    }
    case 'gitlab_blame': {
      if (new URLSearchParams(location.search).has('nogit')) return null;
      // 変更前に無い行を、範囲のコミットが変えたことにする（交互に 2 つのコミット）
      // 変更前に無かったファイル（MR で足したもの）は、すべての行が範囲のコミット
      const oldPath = String(a.oldPath ?? a.path);
      const existed = !oldPath.endsWith('.md') || isGlCode(oldPath) || oldPath in GL_BEFORE;
      const before = new Set(existed ? glText(String(a.from), oldPath).split('\n') : []);
      const mine = [commits[0], { ...commits[0], id: 'c'.repeat(40), shortId: 'cccccccc', title: '表の列を見直す', authorName: '鈴木 一郎', committedDate: '2026-12-02T17:20:00+09:00' }];
      let k = 0;
      let prev = false;
      const lines = glText(String(a.to), String(a.path)).split('\n').map((l) => {
        const changed = !before.has(l);
        if (changed && !prev) k++;
        prev = changed;
        return changed ? k % 2 : -1;
      });
      return { commits: mine, lines };
    }
    case 'gitlab_blame_old': {
      if (new URLSearchParams(location.search).has('nogit')) return null;
      // 古い版の行を、範囲より前の 2 つのコミットが交互に変えたことにする（3 行に 1 行は 256 コミットより前で、出さない）
      const olds = [
        { ...commits[0], id: 'd'.repeat(40), shortId: 'dddddddd', title: '承認期間を 3 営業日に決める', authorName: '高橋 次郎', committedDate: '2026-10-14T11:05:00+09:00' },
        { ...commits[0], id: 'e'.repeat(40), shortId: 'eeeeeeee', title: '要件定義書の初版', authorName: '佐藤 花子', committedDate: '2026-09-01T09:30:00+09:00' },
      ];
      const lines = glText(String(a.from), String(a.path))
        .split('\n')
        .map((_, i) => (i % 3 === 2 ? -1 : i % 2));
      return { commits: olds, lines };
    }
    case 'gitlab_open_mr':
      // 開発用：ブラウザーは開かず、開く URL を知らせるだけ
      console.info(`[模擬] ブラウザーで開く: ${glStatus().url.replace(/\/+$/, '')}/${String(a.project)}/-/merge_requests/${String(a.iid)}`);
      return null;
    case 'gitlab_mr_discussions': {
      const n = (id: number, name: string, body: string, pos: object | null = null, resolved = false) => ({ id, body, author: { name, username: '' }, createdAt: '2026-12-02T10:00:00+09:00', updatedAt: '2026-12-02T10:00:00+09:00', resolvable: !!pos, resolved, position: pos });
      const at = (oldLine: number | null, newLine: number | null) => ({ oldPath: 'docs/要件定義書.md', newPath: 'docs/要件定義書.md', oldLine, newLine, headSha: SHA.v3 });
      return [
        { id: 'd1', notes: [n(1, '鈴木 一郎', '3営業日の根拠を追記してください', at(null, 5)), n(2, '佐藤 花子', '議事録 11/28 を参照する一文を足しました')] },
        { id: 'd2', notes: [n(3, '鈴木 一郎', '「業務要件」だけでは範囲が曖昧です', at(3, null), true)] },
        { id: 'd3', notes: [n(4, '鈴木 一郎', '全体として問題ありません。表記ゆれだけ確認をお願いします', null)] },
      ];
    }
    case 'gitlab_compare_folders': {
      const key = `cmp|${a.leftRef}|${a.rightRef}|${a.path}|${a.rightPath}`;
      if (!glKnown.has(key)) await glListing(a, 12);
      if ([a.leftRef, a.rightRef].every((r) => /^[0-9a-f]{40}$/.test(String(r)))) glKnown.add(key);
      return glCompareFolders(a, commits.map((c) => c.id));
    }
    case 'gitlab_folder_files':
      await glPages(a, 'フォルダ内のファイルを取得中', 300);
      return glFolderFiles(a);
  }
  throw new Error(`mock: 未対応のコマンド ${cmd}`);
}

/** GitLab のフォルダ比較の模擬（Rust の compare_trees と同じ規則：片側にしか無いフォルダは 1 行だけ） */
// 版のツリー（パス → blob の ID。フォルダは tree）。v3 で docs/廃止 フォルダが消え、資料が増えた
const GL_BEFORE: Record<string, string> = { 'README.md': 'r', docs: 'tree', 'docs/要件定義書.md': 'a1', 'docs/旧資料.md': 'o', 'docs/img.png': 'p1', 'docs/設計': 'tree', 'docs/設計/設計.md': 's', 'docs/廃止': 'tree', 'docs/廃止/旧手順.md': 'k', 'docs/廃止/旧様式.md': 'f' };
const GL_AFTER: Record<string, string> = { 'README.md': 'r', docs: 'tree', 'docs/要件定義書.md': 'a2', 'docs/追加資料.md': 'n', 'docs/img.png': 'p2', 'docs/設計': 'tree', 'docs/設計/基本設計書.md': 's' };
const glTree = (s: string) => (s === SHA.v3 ? GL_AFTER : GL_BEFORE);
const glWanted = (a: Record<string, unknown>, p: string) => {
  const opts = (a.options ?? {}) as { markdownOnly?: boolean; extensions?: string[] };
  return opts.extensions?.length ? opts.extensions.some((x) => p.toLowerCase().endsWith(`.${x.toLowerCase()}`)) : !opts.markdownOnly || p.endsWith('.md');
};

function glFolderFiles(a: Record<string, unknown>): FolderEntry[] {
  const base = String(a.base ?? '');
  const pre = (base ? `${base}/` : '') + `${a.rel}/`;
  const left = !!a.left;
  const meta = { size: 0, modified: 0 };
  if (BIG)
    return manyChanges(BIG).map((c) => {
      const relPath = `${a.rel}/${c.newPath}`;
      const i = relPath.lastIndexOf('/');
      return { relPath, name: relPath.slice(i + 1), folder: relPath.slice(0, i), ext: 'md', isDir: false, status: left ? 'leftOnly' : 'rightOnly', left: left ? meta : null, right: left ? null : meta, message: null } as FolderEntry;
    });
  return Object.entries(glTree(String(a.sha)))
    .filter(([p, id]) => p.startsWith(pre) && id !== 'tree' && glWanted(a, p))
    .map(([p]) => {
      const k = base ? p.slice(base.length + 1) : p;
      const i = k.lastIndexOf('/');
      const name = k.slice(i + 1);
      return { relPath: k, name, folder: k.slice(0, i), ext: name.split('.').pop() ?? '', isDir: false, status: left ? 'leftOnly' : 'rightOnly', left: left ? meta : null, right: left ? null : meta, message: null } as FolderEntry;
    });
}

function glCompareFolders(a: Record<string, unknown>, ids: string[]): FolderCompareResult {
  const sha = (r: string) => (/^[0-9a-f]{40}$/.test(r) ? r : r === 'main' ? SHA.v2 : (ids.find((id) => id.startsWith(r)) ?? SHA.v3));
  const [ls, rs] = [sha(String(a.leftRef)), sha(String(a.rightRef))];
  const tree = glTree;
  const base = String(a.path ?? '');
  // 左右個別指定：右は別のフォルダ（null なら左と同じ）
  const rbase = a.rightPath == null ? base : String(a.rightPath);
  const wanted = (p: string) => glWanted(a, p);
  const side = (t: Record<string, string>, b: string) => {
    const pre = b ? `${b}/` : '';
    return new Map(Object.entries(t).filter(([p, id]) => p.startsWith(pre) && (id === 'tree' || wanted(p))).map(([p, id]) => [p.slice(pre.length), id]));
  };
  const [L, R] = [side(tree(ls), base), side(tree(rs), rbase)];
  if (L.size === 0 && R.size === 0) throw new Error(base ? `左右どちらにもフォルダ「${base}」がありません` : '左右どちらにもファイルがありません');
  const gone: string[] = [];
  const entries: FolderEntry[] = [];
  for (const k of [...new Set([...L.keys(), ...R.keys()])].sort()) {
    const [l, r] = [L.get(k), R.get(k)];
    if (gone.some((d) => k.startsWith(`${d}/`)) || (l === 'tree' && r === 'tree')) continue;
    const isDir = (l ?? r) === 'tree';
    const status: EntryStatus = l && r ? (l === r ? 'identical' : 'different') : l ? 'leftOnly' : 'rightOnly';
    if (isDir) gone.push(k);
    const i = k.lastIndexOf('/');
    const name = k.slice(i + 1);
    const meta = { size: 0, modified: 0 };
    entries.push({ relPath: k, name, folder: i < 0 ? '' : k.slice(0, i), ext: isDir ? '' : (name.split('.').pop() ?? ''), isDir, status, left: l ? meta : null, right: r ? meta : null, message: null });
  }
  // Git が使えるときは、片側だけのフォルダの中も一度に出す
  const complete = !new URLSearchParams(location.search).has('nogit');
  if (complete)
    for (const d of entries.filter((e) => e.isDir && (e.status === 'leftOnly' || e.status === 'rightOnly'))) {
      const left = d.status === 'leftOnly';
      for (const f of glFolderFiles({ ...a, sha: left ? ls : rs, base: left ? base : rbase, rel: d.relPath, left })) entries.push(f);
    }
  const n = (s: EntryStatus) => entries.filter((e) => e.status === s).length;
  const root = (s: string, b: string) => `gitlab:${s}:${a.project}:${b}`;
  return { leftRoot: root(ls, base), rightRoot: root(rs, rbase), entries, summary: { identical: n('identical'), different: n('different'), leftOnly: n('leftOnly'), rightOnly: n('rightOnly'), errors: 0 }, complete };
}

/** 模擬：PC に保存した GitLab の一覧の大きさ */
let mockCacheBytes = 3_400_000;
let mockServerData = [
  { id: '0123456789abcdef', project: '文書管理/経費精算', bytes: 4_580_000, used: Date.parse('2026-12-11T09:00:00+09:00') },
  { id: 'fedcba9876543210', project: '文書管理/とても長いグループ名/とても長いプロジェクト名', bytes: 820_000, used: Date.parse('2026-12-08T15:00:00+09:00') },
];

export async function mockInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 30));
  switch (cmd) {
    case 'take_launch_request':
      return { kind: 'compare', paths: ['C:\\Docs\\v1\\要件定義書.md', 'C:\\Docs\\v2\\要件定義書.md'] };
    case 'read_text_file':
      await loadLarge(String(args.path));
      return doc(String(args.path));
    case 'file_modified':
      return 0;
    case 'write_text_file':
      files[String(args.path)] = String(args.text);
      return Date.now();
    case 'list_dir': {
      const p = String(args.path);
      const list: DirEntryInfo[] =
        p === 'C:\\Docs'
          ? [
              { name: 'v1', path: 'C:\\Docs\\v1', isDir: true, isMarkdown: false, size: 0, modified: 0 },
              { name: 'v2', path: 'C:\\Docs\\v2', isDir: true, isMarkdown: false, size: 0, modified: 0 },
            ]
          : Object.keys(files)
              .filter((f) => f.startsWith(p + '\\') && !f.slice(p.length + 1).includes('\\'))
              .map((f) => ({ name: f.split('\\').pop()!, path: f, isDir: false, isMarkdown: true, size: files[f].length, modified: Date.now() }));
      return list;
    }
    case 'path_kind':
      return files[String(args.path)] !== undefined
        ? 'file'
        : String(args.path) === 'C:\\Docs' || Object.keys(files).some((k) => k.startsWith(String(args.path) + '\\'))
          ? 'dir'
          : 'none';
    case 'compare_folders': {
      const r: FolderCompareResult = {
        leftRoot: String(args.left),
        rightRoot: String(args.right),
        // 左右の両方にあるフォルダ（設計・設計/画面）は行を出さず、中のファイルだけを返す（Rust と同じ）
        entries: [
          { relPath: 'README.md', name: 'README.md', folder: '', ext: 'md', isDir: false, status: 'rightOnly', left: null, right: { size: 100, modified: Date.now() }, message: null },
          { relPath: '要件定義書.md', name: '要件定義書.md', folder: '', ext: 'md', isDir: false, status: 'different', left: { size: 900, modified: Date.now() - 86400000 }, right: { size: 1100, modified: Date.now() }, message: null },
          { relPath: '設計/基本設計書.md', name: '基本設計書.md', folder: '設計', ext: 'md', isDir: false, status: 'identical', left: { size: 500, modified: Date.now() - 86400000 }, right: { size: 500, modified: Date.now() - 86400000 }, message: null },
          { relPath: '設計/画面/一覧画面.md', name: '一覧画面.md', folder: '設計/画面', ext: 'md', isDir: false, status: 'different', left: { size: 300, modified: Date.now() - 86400000 }, right: { size: 320, modified: Date.now() }, message: null },
          { relPath: '設計/廃止', name: '廃止', folder: '設計', ext: '', isDir: true, status: 'leftOnly', left: { size: 0, modified: Date.now() - 86400000 }, right: null, message: null },
          { relPath: '設計/廃止/旧手順.md', name: '旧手順.md', folder: '設計/廃止', ext: 'md', isDir: false, status: 'leftOnly', left: { size: 80, modified: Date.now() - 86400000 }, right: null, message: null },
          { relPath: '運用/手順書.md', name: '手順書.md', folder: '運用', ext: 'md', isDir: false, status: 'identical', left: { size: 80, modified: Date.now() - 86400000 }, right: { size: 80, modified: Date.now() - 86400000 }, message: null },
        ],
        summary: { identical: 2, different: 2, leftOnly: 2, rightOnly: 1, errors: 0 },
        complete: true,
        empty: [{ relPath: '設計/空', name: '空', folder: '設計', ext: '', isDir: true, status: 'identical', left: { size: 0, modified: 0 }, right: { size: 0, modified: 0 }, message: null }],
      };
      return r;
    }
    case 'search_folder': {
      // 開発用：模擬のファイルの中を探す（実際は Rust の search.rs）
      const { searchFiles } = await import('./searchSample');
      const root = String(args.root);
      const o = args.options as import('./types').SearchOptions;
      const under = Object.keys(files).filter((k) => k.startsWith(root + '\\') && (!o.markdownOnly || /\.md$/i.test(k)));
      for (const k of under) await loadLarge(k);
      const list = under.sort().map((k) => ({ relPath: k.slice(root.length + 1).replace(/\\/g, '/'), path: k, text: files[k] }));
      try {
        return searchFiles(root, list, o);
      } catch (e) {
        throw `正規表現が正しくありません：${(e as Error).message}`;
      }
    }
    case 'pick_paths':
      if (args.kind === 'csv') return ['C:\\Docs\\用語集.csv'];
      if (args.kind === 'json') return ['C:\\Docs\\fr.json'];
      return args.folder ? ['C:\\Docs'] : ['C:\\Docs\\v2\\README.md'];
    case 'read_glossary': {
      const t = files[String(args.path)];
      if (t === undefined) throw `ファイルを開けません: ${args.path}`;
      return t;
    }
    case 'load_settings':
      return settings;
    case 'update_settings':
      settings = { ...settings, ...(args.patch as Record<string, unknown>) };
      return settings;
    case 'take_store_warnings':
      return [];
    case 'default_user_name':
      return 'yamada';
    case 'load_review':
      return reviews[String(args.key)] ?? {};
    case 'list_reviews':
      return Object.entries(reviews).map(([key, v]) => ({ ...(v as object), key })).filter((v) => ((v as { comments?: unknown[] }).comments ?? []).length);
    case 'merge_review': {
      const key = String(args.key);
      const del = new Set(args.deletes as string[]);
      const list = (((reviews[key] as { comments?: { id: string }[] } | undefined)?.comments ?? []) as { id: string }[]).filter((c) => !del.has(c.id));
      for (const u of args.upserts as { id: string }[]) {
        if (del.has(u.id)) continue;
        const i = list.findIndex((c) => c.id === u.id);
        if (i >= 0) list[i] = u;
        else list.push(u);
      }
      reviews[key] = { version: 1, key, comments: list };
      return list;
    }
    case 'export_markdown':
      console.info(String(args.content));
      return 'C:\\Docs\\review.md';
    case 'save_text_as':
      files[`C:\\Docs\\${args.defaultName}`] = String(args.text);
      return `C:\\Docs\\${args.defaultName}`;
    case 'export_patch':
      console.info((args.parts as { text: string }[]).map((p) => p.text).join(''));
      return `C:\\Docs\\${String(args.defaultName)}`;
    case 'read_file_bytes':
      if (files[String(args.path)] === undefined) throw new Error(`ファイルを開けません: ${String(args.path)}`);
      return new TextEncoder().encode(files[String(args.path)]).buffer;
    case 'encode_text':
      return new TextEncoder().encode((args.bom ? '\uFEFF' : '') + String(args.text)).buffer;
    case 'export_csv': {
      console.info(String(args.content));
      const p = `C:\\Docs\\${String(args.defaultName)}`;
      // 保存した CSV は読み直せる（用語集のテンプレート）
      files[p] = String(args.content);
      return p;
    }
    case 'get_selected_left':
      return null;
    case 'set_selected_left':
      return null;
    case 'open_external':
      return window.confirm(`外部アクセスの承認\n${args.url}`);
    case 'network_status':
      return { httpClient: 'GitLab 連携のみ（Windows 標準の WinHTTP・接続先ごとに承認）', automaticNetworkAccess: false, approvalRequired: true, cspConnectSrc: 'ipc: http://ipc.localhost' };
    case 'integration_status':
    case 'set_context_menu':
    case 'set_start_menu':
    case 'set_desktop_shortcut':
      return { contextMenu: false, startMenu: false, desktop: false, taskbar: false, exePath: 'C:\\Program Files\\EasyMarkdownReview\\easy-markdown-review.exe' };
    case 'pin_taskbar':
      return 'manual';
    case 'app_info':
      return { appVersion: __APP_VERSION__, tauriVersion: '2.x', webviewVersion: '(dev)', os: 'windows x86_64', dataDir: '%LOCALAPPDATA%\\EasyMarkdownReview', exePath: '(dev)', logFile: '%LOCALAPPDATA%\\EasyMarkdownReview\\logs\\error.log', memoryGb: 15.8, largeMemoryAvailable: true, largeMemory: settings.memoryMode === 'large', cpuCount: 16 };
    case 'open_popup_preview':
      popupWin = window.open('/?view=popup', 'popup', 'width=900,height=900');
      return null;
    case 'close_popup_preview':
      popupWin?.close();
      popupWin = null;
      return null;
    case 'list_language_packs':
      return langPacks;
    case 'add_language_pack': {
      const p = { code: 'fr', name: 'Français', messages: { 設定: 'Paramètres', 一般: 'Général', 言語: 'Langue' } };
      langPacks = [...langPacks.filter((x) => (x as { code: string }).code !== p.code), p];
      return p;
    }
    case 'save_language_template':
      console.info(String(args.content).slice(0, 400));
      return 'C:\\Docs\\language.json';
    case 'set_ui_language':
    case 'open_languages_dir':
    case 'user_languages':
      return [];
    case 'open_syntax_dir':
      return 'C:\\Users\\demo\\AppData\\Local\\EasyMarkdownReview\\syntax';
    case 'reveal_in_explorer':
    case 'write_log':
    case 'open_log':
      return null;
    default:
      if (cmd.startsWith('gitlab_')) return mockGitLab(cmd, args);
      throw new Error(`mock: 未対応のコマンド ${cmd}`);
  }
}
