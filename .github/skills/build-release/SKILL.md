---
name: build-release
description: EasyMarkdownReview の exe とインストーラーをビルドし、実際の exe で確認して release フォルダーへ配置する手順。変更のたび、PR を作る前に必ず使う。
---

# exe のビルドと release への配置

## 1. ビルド

```powershell
mise exec -- pnpm build:release
```

できるもの：

- 実行 exe：`src-tauri\target\release\easy-markdown-review.exe`
- インストーラー：`src-tauri\target\release\bundle\nsis\EasyMarkdownReview_<版>_x64-setup.exe`

## 2. exe で確認

- `src-tauri\target\release\easy-markdown-review.exe` を起動し、変えた機能を実際に操作する。
- アプリは単一起動。すでに起動中（ユーザーが `release\easy-markdown-review.exe` を使用中）なら、新しい exe は既存のウィンドウに渡されて確認できない。ユーザーに閉じてもらう。勝手に終了させない。
- 外部通信がないことをスキル `network-check` で確かめる。
- 確認で作ったコメントや設定の変更は元に戻す（保存先：`%LOCALAPPDATA%\EasyMarkdownReview`）。

## 3. release へ配置（PR の前に毎回）

```powershell
Copy-Item src-tauri\target\release\easy-markdown-review.exe release\ -Force
Get-ChildItem release\EasyMarkdownReview_*_x64-setup.exe | Remove-Item
Copy-Item src-tauri\target\release\bundle\nsis\EasyMarkdownReview_*_x64-setup.exe release\ -Force
Get-ChildItem release\*.exe | Select-Object Name, Length, LastWriteTime
```

- exe の名前は `easy-markdown-review.exe` のまま（別名で増やさない）。
- `release/*.exe` は `.gitignore` 済み。Git には入れない。
- コピーに失敗したら、ユーザーのアプリが起動中でないか確認する。

## 4. 利用者向け README

`release/README.md` が今回の変更を反映しているか確認する（使い方・設定の表・ショートカット・困ったときは）。画像を足したら `src-tauri/tauri.conf.json` の `bundle.resources` にも追加する。
