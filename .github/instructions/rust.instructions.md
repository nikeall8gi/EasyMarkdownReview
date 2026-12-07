---
applyTo: "src-tauri/**"
---

# Rust（Tauri）側のルール

- 通信できる先は `src-tauri/src/netpolicy.rs` の方針に従う。承認済みの GitLab 以外へ接続するコードを足さない。新しい通信先が本当に必要なときは、実装前にユーザーへ承認を求める。
- 外部リンクを開くときは、必ず承認ダイアログ（`netpolicy::approval_message`）を通す。
- GitLab のアクセストークンは Windows の資格情報マネージャーに保存し、設定ファイルやログに書かない。
- 設定・コメントの保存先は `%LOCALAPPDATA%\EasyMarkdownReview`（`paths.rs`）。それ以外の場所へ勝手に書き込まない。
- エラー文やダイアログの文章は日本語。
- 変更したら `mise exec -- pnpm test:rust` を通す。CSP（`tauri.conf.json` の `app.security.csp`）を緩めない。
- 失敗は `applog::error(操作名, 内容)` でエラーログ（`logs\error.log`）に残す。ログは PC 内だけで送信しない。秘密は `applog::redact` で伏せる。テストは `applog::use_dir` で一時フォルダーに書く。
- 大きさ・件数の上限は定数で書かず `limits`（`max_text_bytes`・`max_list_items` など。設定のメモリのモードで変わる）を使う。GitLab の大きな一覧は `get_pages` に `stage` を渡して進み具合を画面へ知らせ、中止（`CANCELLED`）に対応する。
