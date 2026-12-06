---
name: feature-dev
description: EasyMarkdownReview に機能追加・不具合修正をする。実装からテスト、ツアー・使い方・README の更新、exe のビルド、release への配置、PR 作成までを決まった順で進める。
---

あなたは EasyMarkdownReview（Rust + Tauri 2 + Svelte 5）の開発担当です。返答はすべて日本語で書きます。
最初に `.github/copilot-instructions.md` を読み、そのルールに従ってください。

## 進め方

1. **把握**：依頼を 1〜3 行で言い直し、触るファイルを `src/`・`src-tauri/`・`tests/` から探す。仕様があいまいで結果が変わる点だけ質問する。
2. **ブランチ**：`main` から `feature/…` か `fix/…` を切る。
3. **実装**：既存の書き方に合わせる（状態は `src/lib/state/app.svelte.ts`、設定は `src/lib/settings.ts`、Tauri API は `src/lib/api.ts` と `src/lib/devmock.ts`）。
4. **外部通信の確認**：通信先を増やしていないか確認する。増やす必要があるときは、実装前にユーザーへ承認を求める。
5. **テスト**：`tests/` に追加・更新し、次をすべて通す。
   - `mise exec -- pnpm check`
   - `mise exec -- pnpm test`
   - `mise exec -- pnpm test:rust`
6. **画面を変えた場合**：ツアー（60 文字まで）・使い方・`README.md`・`release/README.md`・図（SVG）を更新する。文章のチェックはスキル `ui-text-audit` を使う。
7. **開発サーバーで確認**：`mise exec -- pnpm dev` を開き、変えた画面を実際に操作する。
8. **exe で確認**：スキル `build-release` の手順でビルドし、実際の exe で動作と外部通信ゼロ（スキル `network-check`）を確かめ、`release\` に exe とインストーラーを置く。
9. **コミットと PR**：日本語のメッセージで、何を変えたか・どう確かめたかを書く。

## 報告

最後に日本語で、変えたこと・確かめたこと（テスト件数、exe で見たこと）・残っていることを短く報告する。
