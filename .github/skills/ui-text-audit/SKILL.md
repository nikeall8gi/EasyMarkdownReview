---
name: ui-text-audit
description: アプリ内の文章（メニュー・ボタン・ツールチップ・通知・設定・使い方・ツアー）と README を点検する手順とチェック項目。画面を変えたとき、リリース前に使う。
---

# 画面の文章と README の点検

## 対象

| 場所 | ファイル |
| --- | --- |
| メニュー・ツール バー | `src/components/MenuBar.svelte`、`Toolbar.svelte` |
| 各画面 | `src/components/*.svelte`、`src/popup/PopupApp.svelte` |
| 通知（トースト）・確認 | `src/lib/state/app.svelte.ts`、`src/App.svelte` |
| 書き出し形式 | `src/lib/exportMd.ts` |
| ダイアログ（Rust） | `src-tauri/src/commands.rs` |
| ツアー | `src/components/Tour.svelte` |
| 使い方 | `src/components/HelpView.svelte` |
| README | `README.md`、`release/README.md`、`release/images/*.svg` |

日本語を含む行を一覧にすると速い：

```powershell
Select-String -Path src\components\*.svelte -Pattern '[ぁ-んァ-ン一-龥]' | Where-Object { $_.Line -notmatch '^\s*(//|\*|<!--)' }
```

## チェック項目

1. **動作と一致**：ショートカット（`src/App.svelte` のキー処理）、メニュー名、設定名、ボタンのラベル、色の説明（設定で緑にもできる等）が実際と同じか。
2. **長すぎない**：1 文 60 文字程度、説明は 1〜2 文。ツアーは 1 ステップ 60 文字まで。
3. **重複しない**：同じ画面で同じ説明を 2 度していないか（説明文と表、ツールチップと本文、設定の説明と選択肢）。
4. **説明漏れ**：新しい機能が、ツアー・使い方・両 README のどれにも載っていない状態になっていないか。
5. **表記ゆれ**：「対応済み」「ブラウザー」「フォルダー」「ツール バー」「…」。数字・英字の前後に半角スペース。感嘆符なし。
6. **アプリらしい言い方**：命令口調・開発者向けの用語（例：「ペイン」「WebView」）を利用者向けの画面で多用しない。
7. **README の図**：画面や流れは `release/images/` の SVG で示す。図の中のラベルが今の画面と同じか。新しい画像は `tauri.conf.json` の `bundle.resources` に追加。
8. **README のリンク**：目次・ページ内リンクの行き先があるか。

## 仕上げ

```powershell
mise exec -- pnpm check
mise exec -- pnpm test
```

直した箇所は「ファイル:行 — 前 → 後」の一覧で報告する。
