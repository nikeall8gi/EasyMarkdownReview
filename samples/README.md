# テスト用サンプル

[English](README.en.md) | **日本語**

EasyMarkdownReview の動作確認に使う Markdown ファイルです。

| ファイル | 内容 | 開き方 |
| --- | --- | --- |
| [diagrams.md](diagrams.md) | Mermaid の主な図（シーケンス・ブロック・UML・フロー・コミュニケーション図の代替・タイミング図の代替など） | ドラッグ＆ドロップでプレビュー |
| [mermaid-v10-v11.md](mermaid-v10-v11.md) | Mermaid v10・v11 で書かれた図（init ディレクティブ・frontmatter・新しい図形指定・-beta の図など 26 図） | ドラッグ＆ドロップでプレビュー |
| [mermaid-autofix.md](mermaid-autofix.md) | 書き間違いのある Mermaid 図（自動修正の確認用） | ドラッグ＆ドロップでプレビュー |
| [security.md](security.md) | 外部画像・外部リンク・スクリプトを含む文書（外部通信が起きないことの確認用） | ドラッグ＆ドロップでプレビュー |
| [compare/old](compare/old) ⇔ [compare/new](compare/new) | 比較用の旧版・新版（ファイル比較・フォルダー比較） | 2 つを選んで比較 |
| [large/old](large/old) ⇔ [large/new](large/new) | **約 1 万行**の仕様書（表・コード・Mermaid 図 92 個を含む）。新版には文言変更・段落の追加削除・表と図の変更・節の追加削除を約 300 か所入れています | `Ctrl+O` で左右に指定して比較 |
| [design/old](design/old) ⇔ [design/new](design/new) | **約 1 万行・Mermaid 図 167 個**の詳細設計書（架空の統合基幹システム）。UML の各図（ユースケース・クラス・オブジェクト・パッケージ・コンポーネント・配置・コンポジット構造・プロファイル・アクティビティ・状態マシン・シーケンス・コミュニケーション・相互作用概要・タイミング）と、C4・ER・要求図・ガント・Git グラフ・かんばん・サンキー・XY・レーダー・ツリーマップなど **26 種類**の図を含みます。新版には文言・表・図（約 50 個）・コード・節の追加削除など部分的な変更を入れています | `Ctrl+O` で左右に指定して比較 |
| [mermaid-text-diff/old](mermaid-text-diff/old) ⇔ [mermaid-text-diff/new](mermaid-text-diff/new) | **図の中の文字を一部だけ変えた**図（フローチャート・複数行の文字・シーケンス・クラス・状態・ER・ガント・マインドマップ）と、変えていない図・図形を足した図。変わった文字だけに印が付くことの確認用 | `Ctrl+O` で左右に指定して比較 |

フォルダー比較は `compare\old` と `compare\new` を指定してください。

大規模サンプルは `node scripts/gen-large-sample.ts` で作り直せます（テスト [tests/large-doc.test.ts](../tests/large-doc.test.ts) と同じ内容です）。

設計書サンプルは `node scripts/gen-design-sample.ts` で作り直せます（テスト [tests/design-doc.test.ts](../tests/design-doc.test.ts) と同じ内容です）。新版で変えた主な箇所：受注の「保留」（状態・API・クラス・ER・シーケンス）、在庫の「ロット」（クラス・ER・アクティビティ）、配送業者 API の名称変更、購買のユースケース入れ替え、請求のエラーメッセージ・登録番号、会計の金額桁（DDL・ER）、認証の多要素認証、通知の状態遷移、需要予測の再学習の節（追加）、旧勤怠システム並行稼働の節（削除）。
