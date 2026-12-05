# Mermaid 図のサンプル

EasyMarkdownReview が表示できる図の一覧です。すべて同梱の Mermaid で描画します（外部通信なし）。

## 1. フロー図（flowchart）

```mermaid
flowchart TD
  A[申請] --> B{金額は 10 万円以上？}
  B -->|はい| C[部長承認]
  B -->|いいえ| D[課長承認]
  C --> E[経理確認]
  D --> E
  E --> F((完了))
```

## 2. シーケンス図（sequenceDiagram）

```mermaid
sequenceDiagram
  autonumber
  actor U as 利用者
  participant W as 画面
  participant S as サーバー
  U->>W: 申請を入力
  W->>S: 登録要求
  alt 入力エラー
    S-->>W: エラー
    W-->>U: エラー表示
  else 正常
    S-->>W: 受付番号
    W-->>U: 完了表示
  end
  Note over W,S: 通信はすべて社内ネットワーク
```

## 3. ブロック図（block-beta）

```mermaid
block-beta
  columns 3
  画面 space サーバー
  space space space
  DB["データベース"]:3
  画面 --> サーバー
  サーバー --> DB
```

## 4. UML クラス図（classDiagram）

```mermaid
classDiagram
  class 申請 {
    +String 申請番号
    +Date 申請日
    +int 金額
    +提出()
  }
  class 承認 {
    +String 承認者
    +承認する()
    +差し戻す()
  }
  申請 "1" --> "*" 承認 : 承認履歴
```

## 5. UML 状態遷移図（stateDiagram-v2）

```mermaid
stateDiagram-v2
  [*] --> 下書き
  下書き --> 申請中 : 提出
  申請中 --> 承認済み : 承認
  申請中 --> 下書き : 差し戻し
  承認済み --> [*]
```

## 6. ER 図（erDiagram）

```mermaid
erDiagram
  社員 ||--o{ 申請 : 提出する
  申請 ||--|{ 明細 : 含む
```

## 7. コミュニケーション図（代替表現）

Mermaid にはコミュニケーション図の専用記法がないため、フロー図に番号付きメッセージを書いて表現します。

```mermaid
flowchart LR
  U((利用者)) -- "1: 申請()" --> W[画面]
  W -- "2: 登録()" --> S[サーバー]
  S -- "3: 保存()" --> D[(DB)]
  S -. "4: 受付番号" .-> W
```

## 8. タイミングチャート（代替表現）

Mermaid にはタイミング図の専用記法がないため、ガントチャートで各信号の状態の時間変化を表現します。

```mermaid
gantt
  title 信号のタイミング
  dateFormat ss
  axisFormat %S秒
  section CLK
    High :c1, 00, 1s
    Low  :c2, after c1, 1s
    High :c3, after c2, 1s
    Low  :c4, after c3, 1s
  section REQ
    Low  :r1, 00, 1s
    High :r2, after r1, 2s
    Low  :r3, after r2, 1s
  section ACK
    Low  :a1, 00, 2s
    High :a2, after a1, 1s
    Low  :a3, after a2, 1s
```

## 9. その他

```mermaid
pie title 申請の内訳
  "交通費" : 55
  "出張旅費" : 30
  "交際費" : 15
```

```mermaid
gitGraph
  commit id: "初版"
  branch "改訂"
  commit id: "承認フロー修正"
  checkout main
  merge "改訂"
```

```mermaid
mindmap
  root((経費精算))
    申請
      交通費
      出張旅費
    承認
      課長
      部長
```

```mermaid
timeline
  title 導入スケジュール
  2026-04 : 要件定義
  2026-07 : 開発
  2026-10 : 本番稼働
```
