---
applyTo: "**/README.md,release/images/**"
---

# README と図のルール

- `README.md` は開発者向け、`release/README.md` はインストーラーに同梱する利用者向け。両方を実際の画面・動作と一致させる。
- 画面や流れは SVG の図（`release/images/`）で示す。アスキーアートは使わない。図の文字も実際のラベルと同じにする。
- 新しい画像を足したら `src-tauri/tauri.conf.json` の `bundle.resources` にも追加する（`tests/docs.test.ts` が確認する）。
- 目次などのページ内リンク（`#見出し`）は見出しと一致させる（`tests/docs.test.ts` が確認する）。
- 機能を足したら、使い方の節・設定の表・ショートカット表・困ったときは の該当箇所をそれぞれ更新する。
