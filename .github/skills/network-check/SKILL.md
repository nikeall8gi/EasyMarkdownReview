---
name: network-check
description: EasyMarkdownReview が外部へ通信していないことを確かめる手順。通信・画像・リンク・GitLab・ライブラリに関わる変更をしたとき、リリース前に必ず使う。
---

# 外部通信ゼロの確認

このアプリは「開いた文書の内容を外部へ送らない」「通信は承認した GitLab の 1 か所だけ」が絶対条件。

## 1. 自動テスト

```powershell
mise exec -- pnpm exec vitest run tests/netguard.test.ts tests/no-network-source.test.ts tests/render-security.test.ts
mise exec -- pnpm test:rust
```

- `no-network-source`：フロントのソースに `fetch`・外部 URL・CDN が書かれていないか。
- `netguard`：画面からの通信を遮断できているか。
- `render-security`：Markdown 内の外部画像・スクリプトを読み込まないか。
- Rust 側：`netpolicy.rs` の承認・接続先の制限。

## 2. 実際の exe で確認

1. ビルドした exe を起動する。
2. 別の PowerShell で監視を始める：

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\check-network.ps1 -Watch 120
   ```

3. 監視中に、ファイルを開く・比較する・Mermaid 図を表示する・コメントを書き出す・取り込む、などを操作する。
4. ループバック（127.0.0.1 / ::1）以外への接続が出たら失敗（終了コード 1）。原因を調べて直す。

WebView2 は自動で更新され、新しい版が独自の通信を始めることがある。`msedgewebview2.exe` からの接続が出たら、`commands.rs` の `BROWSER_ARGS` と `tauri.conf.json` の `additionalBrowserArgs` に止める指定を足す（同じ値に保つ）。

## 3. 新しい通信が必要なとき

実装する前に、通信先・送る内容・必要な理由をユーザーに説明し、承認を得る。承認なしで通信先を増やさない。
