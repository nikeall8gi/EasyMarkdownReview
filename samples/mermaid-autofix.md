# Mermaid 自動修正のサンプル

どの図も書き間違いを含みますが、表示前に自動修正されます（元ファイルは変更しません）。図の上に修正内容が表示されます。

## 全角の矢印・括弧

```mermaid
graph TD
  A［開始］ーー＞B（終了）
```

## ラベル内の括弧

```mermaid
flowchart TD
  A[関数 f(x) を呼ぶ] --> B[結果(OK)]
```

## 予約語 end をノード名に使用

```mermaid
graph TD
  start --> end
```

## 種別名の大文字・小文字・綴りの誤り

```mermaid
Graph td
  A --> B
```

```mermaid
sequencediagram
  A->>B: こんにちは
```

## 版による表記の違い（-beta の有無）

```mermaid
architecture
  group api(cloud)[API]
  service db(database)[DB] in api
```

## 直せない行（その行だけ無効化して表示）

```mermaid
graph TD
  A --> B
  B --> %%% ???
  B --> C
```

## gitGraph の日本語ブランチ名

```mermaid
gitGraph
  commit
  branch 改訂
  commit
  checkout main
  merge 改訂
```
