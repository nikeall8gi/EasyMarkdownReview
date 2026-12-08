# セキュリティポリシー / Security Policy

[English](#english) | **日本語**

> [!IMPORTANT]
> 弱点（脆弱性）は**公開の Issue に書かず**、［Security］→［Report a vulnerability］から非公開で報告してください。

## 対象のバージョン

| バージョン | 修正の対象 |
| --- | :---: |
| [最新のリリース](https://github.com/nikeall8gi/EasyMarkdownReview/releases/latest) | ✅ |
| それより前 | ❌ |

古いバージョンをお使いの場合は、最新のリリースに更新してから確かめてください。

## 弱点（脆弱性）の報告のしかた

1. このリポジトリの［Security］タブを開く
2. ［Report a vulnerability］を押す
3. 次のことを書いて送る
   - どのバージョンで起きるか
   - 再現の手順と、使った Markdown ファイルなど
   - 起きること（外部への通信、ファイルの読み書きなど）

報告はできるだけ早く確認し、受け取ったことを返信します。修正したら、リリースノートと GitHub のセキュリティアドバイザリーでお知らせします。

## 特に知らせてほしいこと

このアプリは「開いた資料の内容をアプリの外へ送らない」ことを約束しています。次のようなことを見つけたら、ぜひ報告してください。

- ユーザーの承認なしに、アプリが外部と通信する
- Markdown の中のスクリプト・画像・リンクなどから、外部へ通信できる
- 承認した GitLab 以外の接続先へ、トークンやファイルの内容が送られる
- 保存したアクセストークンが、ログや設定ファイルに平文で残る

外部通信を防ぐ仕組みは [README の「セキュリティ方針」](README.md#セキュリティ方針外部通信の禁止) にまとめています。

---

## English

**English** | [日本語](#セキュリティポリシー--security-policy)

> [!IMPORTANT]
> Please **do not open a public issue** for a vulnerability. Report it privately from **Security** → **Report a vulnerability**.

### Supported versions

| Version | Supported |
| --- | :---: |
| [Latest release](https://github.com/nikeall8gi/EasyMarkdownReview/releases/latest) | ✅ |
| Older versions | ❌ |

If you are on an older version, please update to the latest release and check again.

### Reporting a vulnerability

1. Open the **Security** tab of this repository
2. Click **Report a vulnerability**
3. Include:
   - the version where it happens
   - steps to reproduce, and the Markdown file you used if any
   - what happens (network access, file reads or writes, and so on)

We will confirm and reply as soon as we can. Fixes are announced in the release notes and in a GitHub security advisory.

### What we especially want to hear about

This app promises that **the contents of the documents you open never leave the app**. Please report anything like:

- the app talking to the network without the user's approval
- scripts, images or links in a Markdown file reaching the network
- tokens or file contents being sent anywhere other than the approved GitLab server
- a saved access token left in plain text in logs or settings files

How outbound access is blocked is described in [Privacy and security](README.en.md#privacy-and-security) in the README.
