/**
 * 開発用モック（`pnpm dev` をブラウザで開いたときだけ使用。本番ビルドには含まれない）。
 */
import type { DirEntryInfo, FolderCompareResult, TextDoc } from './types';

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
};

/** 大規模サンプル（samples/large）。開くときだけ読み込む */
const LARGE = import.meta.glob('../../samples/large/**/*.md', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
const largePath = (k: string) => `C:\\Docs\\large\\${k.includes('/old/') ? 'old' : 'new'}\\詳細仕様書.md`;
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

export async function mockInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 30));
  switch (cmd) {
    case 'take_launch_request':
      return { kind: 'compare', paths: ['C:\\Docs\\v1\\要件定義書.md', 'C:\\Docs\\v2\\要件定義書.md'] };
    case 'read_text_file':
      await loadLarge(String(args.path));
      return doc(String(args.path));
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
      return files[String(args.path)] !== undefined ? 'file' : String(args.path).startsWith('C:\\Docs') ? 'dir' : 'none';
    case 'compare_folders': {
      const r: FolderCompareResult = {
        leftRoot: String(args.left),
        rightRoot: String(args.right),
        entries: [
          { relPath: 'README.md', name: 'README.md', folder: '', ext: 'md', isDir: false, status: 'rightOnly', left: null, right: { size: 100, modified: Date.now() }, message: null },
          { relPath: '要件定義書.md', name: '要件定義書.md', folder: '', ext: 'md', isDir: false, status: 'different', left: { size: 900, modified: Date.now() - 86400000 }, right: { size: 1100, modified: Date.now() }, message: null },
        ],
        summary: { identical: 0, different: 1, leftOnly: 0, rightOnly: 1, errors: 0 },
        elapsedMs: 3,
      };
      return r;
    }
    case 'join_rel_path':
      return `${args.root}\\${String(args.rel).replace(/\//g, '\\')}`;
    case 'pick_paths':
      return args.folder ? ['C:\\Docs'] : ['C:\\Docs\\v2\\README.md'];
    case 'load_settings':
      return settings;
    case 'save_settings':
      settings = args.settings as Record<string, unknown>;
      return null;
    case 'default_user_name':
      return 'yamada';
    case 'load_review':
      return reviews[String(args.key)] ?? {};
    case 'save_review':
      reviews[String(args.key)] = args.data;
      return null;
    case 'export_markdown':
      console.info(String(args.content));
      return 'C:\\Docs\\review.md';
    case 'get_selected_left':
      return null;
    case 'set_selected_left':
      return null;
    case 'open_external':
      return window.confirm(`外部アクセスの承認\n${args.url}`);
    case 'network_status':
      return { httpClientBuiltIn: false, automaticNetworkAccess: false, approvalRequired: true, cspConnectSrc: 'ipc: http://ipc.localhost' };
    case 'integration_status':
    case 'set_context_menu':
    case 'set_start_menu':
    case 'set_desktop_shortcut':
      return { contextMenu: false, startMenu: false, desktop: false, taskbar: false, exePath: 'C:\\Program Files\\EasyMarkdownReview\\easy-markdown-review.exe' };
    case 'pin_taskbar':
      return 'manual';
    case 'app_info':
      return { appVersion: '1.0.0', tauriVersion: '2.x', webviewVersion: '(dev)', os: 'windows x86_64', dataDir: '%LOCALAPPDATA%\\EasyMarkdownReview', exePath: '(dev)' };
    case 'open_popup_preview':
      window.open('/?view=popup', 'popup', 'width=900,height=900');
      return null;
    case 'reveal_in_explorer':
      return null;
    default:
      throw new Error(`mock: 未対応のコマンド ${cmd}`);
  }
}
