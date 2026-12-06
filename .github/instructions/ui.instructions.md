---
applyTo: "src/**/*.svelte,src/**/*.ts"
---

# 画面（Svelte / TypeScript）のルール

## 文章

- 画面の文章は日本語。です・ます調で短く。1 文は 60 文字程度まで、説明は 1〜2 文。
- 数字・英字と日本語の間は半角スペース（例：`2 つのファイル`、`Ctrl+M`）。
- 表記をそろえる：「対応済み」「ブラウザー」「フォルダー」「ツール バー」「ステータス バー」「…」（`...` ではなく）。感嘆符は使わない。
- メニューやボタンに書くショートカットは、`src/App.svelte` の実際のキー処理と一致させる。
- 同じ画面に同じ説明を 2 度書かない（ツールチップと本文、表とリストの重複に注意）。

## 画面を変えたら

- `src/components/Tour.svelte`（ツアー。1 ステップ 60 文字まで、`data-tour` で部品を指す）
- `src/components/HelpView.svelte`（使い方。図・サンプル画面で見せる）
- `README.md` と `release/README.md`、必要なら `release/images/*.svg`

をすべて同じ変更で更新する。

## 実装

- Svelte 5 runes を使う。状態は `src/lib/state/app.svelte.ts`。
- メニューは `app.openMenu(x, y, items)`。`MenuItem.children` でサブメニューを出せる。
- 外部 URL を読み込むコード（`fetch`・`<img src="https://…">`・CDN の `<script>`）を書かない。`tests/no-network-source.test.ts` が検出する。
- Tauri の API を足したら `src/lib/devmock.ts` にもモックを足し、開発サーバーで動くようにする。
