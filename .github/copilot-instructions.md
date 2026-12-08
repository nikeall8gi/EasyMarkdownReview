# EasyMarkdownReview — Copilot 向け作業ルール

Markdown 文書を WinMerge のように比較し、プレビューでも差分を見ながらレビューコメントを付けて Markdown に書き出す Windows 用デスクトップアプリ。
Rust + Tauri 2（`src-tauri/`）と Svelte 5 + TypeScript（`src/`）、パッケージ管理は pnpm、ツールは mise で入れる。

## 必ず守ること

1. **返答・コミット・PR・画面の文章はすべて日本語。** 作業途中の報告も日本語で書く。
2. **外部通信の禁止。** 開いた文書の内容を外へ送らない。アプリ自身の通信は「ユーザーが承認した GitLab の 1 か所」だけ。新しい通信先・ライブラリの CDN 読み込み・自動更新・利用統計を足さない。どうしても必要なら、実装前にユーザーへ承認を求める。通信に関わる変更では `tests/netguard.test.ts`・`tests/no-network-source.test.ts`・`src-tauri/src/netpolicy.rs` のテストを必ず通す。
3. **8GB の PC で軽く動くこと。** 重いライブラリや常時動くアニメーションを足さない。
4. **個人情報を外部へ出さない。** ユーザー名・メールアドレス・パスを、外部サービスへのリクエストやサンプルデータに入れない。
5. **画面を変えたら、ツアー・使い方・README も同じ変更で直す**（下の「画面を変えたとき」）。

## よく使うコマンド（PowerShell）

| 目的 | コマンド |
| --- | --- |
| 開発サーバー（ブラウザーで UI 確認・モック動作） | `mise exec -- pnpm dev`（http://localhost:1420） |
| 型チェック | `mise exec -- pnpm check` |
| フロントのテスト | `mise exec -- pnpm test` |
| Rust のテスト | `mise exec -- pnpm test:rust` |
| exe とインストーラーを作る | `mise exec -- pnpm build:release` |
| 外部通信がないか確認（アプリ起動中に） | `powershell -ExecutionPolicy Bypass -File scripts\check-network.ps1 -Watch 60` |

## 変更の進め方

1. `main` から作業ブランチを切る（`feature/…`・`fix/…`）。
2. 実装 → テストを追加・更新 → `pnpm check`・`pnpm test`・`pnpm test:rust` をすべて通す。
3. **毎回** `pnpm build:release` で exe を作り、実際の exe で動作と外部通信ゼロを確認する（開発サーバーの確認だけで済ませない）。
4. PR を作る前に、ビルドした exe とインストーラーを `release\` に置く（手順はスキル `build-release`）。`release/*.exe` は Git に入れない。
5. PR の説明は日本語で、何を変えたか・どう確かめたかを書く。

ユーザーは普段 `release\easy-markdown-review.exe` を使っている。起動中は上書きできず、アプリは単一起動なので新しい exe を起動しても既存のウィンドウに渡される。その場合はユーザーにアプリを閉じてもらう（勝手に終了させない）。

## 画面を変えたとき

- **はじめてのツアー**：`src/components/Tour.svelte`。1 ステップの説明は **60 文字まで**（`tests/fileFilter.test.ts` で確認）。指す部品には `data-tour="…"` を付ける。
- **使い方**：`src/components/HelpView.svelte`。文章より図・サンプル画面で見せる。
- **README**：開発者向け `README.md` と、インストーラーに同梱する利用者向け `release/README.md` の両方。画面の絵は SVG（`release/images/`）で描き、アスキーアートは使わない。新しい画像は `src-tauri/tauri.conf.json` の `bundle.resources` にも足す。
- 同じ説明を 1 つの画面に 2 度書かない。メニュー・ツールチップ・ショートカット表記は実際の動作と一致させる。

## コードの約束

- Svelte 5 の runes（`$state`・`$derived`・`$effect`・`$props`）を使う。アプリ全体の状態は `src/lib/state/app.svelte.ts` の `AppState`（`app`）。
- Tauri 外（開発サーバー）では `src/lib/api.ts` が `src/lib/devmock.ts` に切り替わる。新しいコマンドを足したらモックも足す。
- 設定は `src/lib/settings.ts`（既定値と読み込み時の検証）。保存先は `%LOCALAPPDATA%\EasyMarkdownReview`。
- コメントの書き出しは `src/lib/exportMd.ts`、取り込みは `src/lib/importMd.ts`。書き出し形式を変えるときは、古い書き出しも読めることをテストで確かめる。
- 多くのファイルは CRLF。置換スクリプトで編集するときは改行コードを保ったまま書き戻す。

## 参考

- カスタム エージェント：`.github/agents/`
- スキル（手順書）：`.github/skills/`
- ファイル別のルール：`.github/instructions/`
