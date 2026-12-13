/**
 * はじめてのツアーで使うサンプル資料（メモリ上だけ。ファイルの読み書き・通信・コメントの保存はしない）。
 * 比較やプレビューを開いていなくても、各部品を実際の画面で説明できるようにする。
 * 画面の言語が日本語なら日本語、それ以外は英語の資料にする（setTourSampleLang で切り替え）
 */
import { i18n } from './i18n.svelte';

const JA_LEFT_NAME = '製品仕様書_v1.md';
const JA_RIGHT_NAME = '製品仕様書_v2.md';

const JA_LEFT = `# 製品仕様書（サンプル）

この資料は、はじめてのツアー用のサンプルです。ツアーを終えると閉じます。

## 1. 概要

社内の Markdown 資料を、差分を見ながらレビューするためのアプリです。

## 2. 対応するファイル

| 種類 | 拡張子 |
| --- | --- |
| Markdown | .md |
| テキスト | .txt |

## 3. 動作環境

- Windows 10 / 11
- メモリ 4GB 以上

## 4. 制限事項

- 1 ファイルの大きさは 10MB まで
`;

const JA_RIGHT = `# 製品仕様書（サンプル）

この資料は、はじめてのツアー用のサンプルです。ツアーを終えると閉じます。

## 1. 概要

社内の Markdown 資料を、差分とプレビューを見ながらレビューするためのアプリです。変わった所は色で示す。

## 2. 対応するファイル

| 種類 | 拡張子 |
| --- | --- |
| Markdown | .md / .markdown |
| テキスト | .txt |

## 3. 動作環境

- Windows 10 / 11
- メモリ 8GB 以上（推奨）

## 4. 制限事項

- 1 ファイルの大きさは 50MB まで
- 画像は同じフォルダにあるものだけ表示（[画像の置き方](#6-画像)）

## 5. 用語

- **差分**：旧版と新版で変わった箇所
- **サーバ**：資料を置く社内のサーバー。サーバーの場所は管理者に確認
`;

/** 3 者比較のサンプル：元（LEFT）を、自分（RIGHT）とは別に相手が直したもの */
const JA_THEIRS_NAME = '製品仕様書_相手.md';
const JA_THEIRS = JA_LEFT.replace('# 製品仕様書（サンプル）', '# 製品仕様書（サンプル・改訂）')
  .replace('差分を見ながらレビューするためのアプリです。', '差分とプレビューを見ながらレビューするためのアプリです。変わった所は色で示す。')
  .replace('## 3. 動作環境', '## 3. 動作する環境')
  .replace('- メモリ 4GB 以上', '- メモリ 6GB 以上');

const EN_LEFT = `# Product Specification (sample)

This document is a sample for the first-run tour. It closes when the tour ends.

## 1. Overview

An app for reviewing in-house Markdown documents while looking at the differences.

## 2. Supported files

| Type | Extension |
| --- | --- |
| Markdown | .md |
| Text | .txt |

## 3. Requirements

- Windows 10 / 11
- 4GB of memory or more

## 4. Limitations

- Up to 10MB per file
`;

const EN_RIGHT = `# Product Specification (sample)

This document is a sample for the first-run tour. It closes when the tour ends.

## 1. Overview

An app for reviewing in-house Markdown documents while looking at the differences and the preview. Changes are shown in color.

## 2. Supported files

| Type | Extension |
| --- | --- |
| Markdown | .md / .markdown |
| Text | .txt |

## 3. Requirements

- Windows 10 / 11
- 8GB of memory or more (recommended)

## 4. Limitations

- Up to 50MB per file
- Only images in the same folder are shown ([Placing images](#6-images))

## 5. Terms

- **Diff**: what changed between the old and new versions
- **Server**: the in-house server that stores documents. Ask your administrator where it is
`;

const EN_THEIRS = EN_LEFT.replace('# Product Specification (sample)', '# Product Specification (sample, revised)')
  .replace('while looking at the differences.', 'while looking at the differences and the preview. Changes are shown in color.')
  .replace('## 3. Requirements', '## 3. System requirements')
  .replace('- 4GB of memory or more', '- 6GB of memory or more');

export let TOUR_LEFT_NAME = JA_LEFT_NAME;
export let TOUR_RIGHT_NAME = JA_RIGHT_NAME;
export let TOUR_THEIRS_NAME = JA_THEIRS_NAME;
export let TOUR_LEFT = JA_LEFT;
export let TOUR_RIGHT = JA_RIGHT;
export let TOUR_THEIRS = JA_THEIRS;

/** サンプル資料の言語を合わせる（日本語以外は英語） */
export function setTourSampleLang(lang: string) {
  const ja = lang === 'ja';
  TOUR_LEFT_NAME = ja ? JA_LEFT_NAME : 'product_spec_v1.md';
  TOUR_RIGHT_NAME = ja ? JA_RIGHT_NAME : 'product_spec_v2.md';
  TOUR_THEIRS_NAME = ja ? JA_THEIRS_NAME : 'product_spec_theirs.md';
  TOUR_LEFT = ja ? JA_LEFT : EN_LEFT;
  TOUR_RIGHT = ja ? JA_RIGHT : EN_RIGHT;
  TOUR_THEIRS = ja ? JA_THEIRS : EN_THEIRS;
}
setTourSampleLang(i18n.lang);
