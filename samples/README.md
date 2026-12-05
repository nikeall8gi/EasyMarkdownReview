# テスト用サンプル

EasyMarkdownReview の動作確認に使う Markdown ファイルです。

| ファイル | 内容 | 開き方 |
| --- | --- | --- |
| [diagrams.md](diagrams.md) | Mermaid の主な図（シーケンス・ブロック・UML・フロー・コミュニケーション図の代替・タイミング図の代替など） | ドラッグ＆ドロップでプレビュー |
| [mermaid-v10-v11.md](mermaid-v10-v11.md) | Mermaid v10・v11 で書かれた図（init ディレクティブ・frontmatter・新しい図形指定・-beta の図など 26 図） | ドラッグ＆ドロップでプレビュー |
| [mermaid-autofix.md](mermaid-autofix.md) | 書き間違いのある Mermaid 図（自動修正の確認用） | ドラッグ＆ドロップでプレビュー |
| [security.md](security.md) | 外部画像・外部リンク・スクリプトを含む文書（外部通信が起きないことの確認用） | ドラッグ＆ドロップでプレビュー |
| [compare/old](compare/old) ⇔ [compare/new](compare/new) | 比較用の旧版・新版（ファイル比較・フォルダー比較） | 2 つを選んで比較 |
| [large/old](large/old) ⇔ [large/new](large/new) | **約 1 万行**の仕様書（表・コード・Mermaid 図 92 個を含む）。新版には文言変更・段落の追加削除・表と図の変更・節の追加削除を約 300 か所入れています | `Ctrl+O` で左右に指定して比較 |

フォルダー比較は `compare\old` と `compare\new` を指定してください。

大規模サンプルは `node scripts/gen-large-sample.ts` で作り直せます（テスト [tests/large-doc.test.ts](../tests/large-doc.test.ts) と同じ内容です）。
