# Mermaid v10 / v11 で書かれた図の互換確認

Mermaid v10・v11 向けに書かれた資料をそのまま開いても表示できるかを確認するためのサンプルです。
アプリには新しい版の Mermaid を同梱しているため、古い表記（`-beta` の有無、`gitGraph:` のコロン、
`%%{init}%%` ディレクティブなど）は表示前に自動で補正します。元のファイルは変更しません。

## v10 の表記

### flowchart（init ディレクティブ付き）

```mermaid
%%{init: {'theme': 'forest', 'flowchart': {'curve': 'basis'}}}%%
flowchart TD
  A[受付] --> B{内容確認}
  B -->|OK| C[承認]
  B -->|NG| D[差し戻し]
  D --> A
  click C "#承認" "承認の説明へ"
  classDef done fill:#dff6dd,stroke:#107c10
  class C done
```

### flowchart-elk（v10 の ELK レイアウト指定）

```mermaid
flowchart-elk LR
  申請 --> 審査 --> 決裁
  審査 --> 差戻し --> 申請
```

### graph（サブグラフ）

```mermaid
graph LR
  subgraph 社内
    A[営業] --> B[経理]
  end
  subgraph 社外
    C[取引先]
  end
  B --> C
```

### sequenceDiagram（autonumber・rect・critical・break・box）

```mermaid
sequenceDiagram
  autonumber
  box 利用者側
    actor U as 申請者
  end
  box システム
    participant W as Web
    participant DB as データベース
  end
  U->>W: 申請を送信
  rect rgb(240, 248, 255)
    W->>DB: 保存
    DB-->>W: 完了
  end
  critical 承認ルートの取得
    W->>DB: ルート検索
  option 該当なし
    W-->>U: エラー表示
  end
  break 上限額超過
    W-->>U: 申請不可
  end
  Note over U,W: v10 で追加された構文
```

### sequenceDiagram（create / destroy：v10.7）

```mermaid
sequenceDiagram
  participant A as 申請者
  create participant T as 一時トークン
  A->>T: 発行
  destroy T
  T-->>A: 失効
```

### classDiagram-v2

```mermaid
classDiagram-v2
  class 申請 {
    +String 申請番号
    +Date 申請日
    +提出() bool
  }
  class 経費申請
  申請 <|-- 経費申請
  経費申請 "1" --> "*" 明細 : 含む
```

### stateDiagram（v1 表記）

```mermaid
stateDiagram
  [*] --> 下書き
  下書き --> 申請中 : 提出
  申請中 --> 承認済み : 承認
  申請中 --> 下書き : 差戻し
  承認済み --> [*]
```

### erDiagram（PK / FK・コメント）

```mermaid
erDiagram
  社員 ||--o{ 申請 : 行う
  社員 {
    string 社員番号 PK "8桁"
    string 氏名
  }
  申請 {
    string 申請番号 PK
    string 社員番号 FK
    int 金額
  }
```

### gitGraph:（コロン付きの旧表記）

```mermaid
gitGraph:
  commit id: "初版"
  branch develop
  commit id: "機能A"
  checkout main
  merge develop tag: "v1.0"
```

### gantt（excludes・todayMarker）

```mermaid
gantt
  title 移行計画
  dateFormat YYYY-MM-DD
  excludes weekends
  todayMarker off
  section 準備
    要件確定     :done, a1, 2026-01-05, 10d
    設計         :active, a2, after a1, 15d
  section 移行
    データ移行   :crit, b1, after a2, 5d
    本番切替     :milestone, b2, after b1, 0d
```

### journey

```mermaid
journey
  title 申請者の体験
  section 申請
    入力する: 3: 申請者
    添付する: 2: 申請者
  section 承認
    待つ: 1: 申請者
    承認する: 4: 上長
```

### requirementDiagram

```mermaid
requirementDiagram
  requirement 応答性能 {
    id: 1
    text: 3 秒以内に応答する
    risk: medium
    verifymethod: test
  }
  element 申請画面 {
    type: 画面
  }
  申請画面 - satisfies -> 応答性能
```

### C4Context

```mermaid
C4Context
  title 経費精算システムの全体像
  Person(user, "申請者")
  System(sys, "経費精算システム")
  System_Ext(bank, "銀行")
  Rel(user, sys, "申請する")
  Rel(sys, bank, "振込を依頼")
```

### mindmap（アイコン・形）

```mermaid
mindmap
  root((経費精算))
    申請
      交通費
      出張旅費
    承認
      ::icon(fa fa-check)
      上長
      経理
```

### timeline

```mermaid
timeline
  title 改訂の歴史
  section 2025
    第1版 : 初版作成
  section 2026
    第2版 : 承認フロー見直し : 立替経費を追加
```

### quadrantChart（v10.2）

```mermaid
quadrantChart
  title 改善案の評価
  x-axis 効果小 --> 効果大
  y-axis 工数小 --> 工数大
  quadrant-1 計画的に実施
  quadrant-2 見送り
  quadrant-3 すぐ実施
  quadrant-4 優先して実施
  電子承認: [0.8, 0.3]
  帳票刷新: [0.4, 0.7]
```

### sankey-beta（v10.3）

> sankey は Mermaid の仕様で、どの版でも名前に**英数字しか使えません**（日本語は表示できません）。

```mermaid
sankey-beta
Transport,Accounting,40
Travel,Accounting,35
Entertainment,Accounting,25
Accounting,Payment,100
```

### xychart-beta（v10.6）

```mermaid
xychart-beta
  title "月別の申請件数"
  x-axis [1月, 2月, 3月, 4月]
  y-axis "件数" 0 --> 500
  bar [120, 180, 260, 310]
  line [120, 180, 260, 310]
```

## v11 の表記

### frontmatter の config（v11 で推奨される設定方法）

```mermaid
---
title: 承認フロー
config:
  theme: neutral
  flowchart:
    htmlLabels: false
---
flowchart LR
  A[申請] --> B[承認] --> C[支払]
```

### 新しい図形の指定（@{ shape }：v11.3）

```mermaid
flowchart TD
  A@{ shape: rounded, label: "申請" }
  B@{ shape: diamond, label: "金額は上限以内？" }
  C@{ shape: doc, label: "精算書" }
  D@{ shape: cyl, label: "会計DB" }
  A --> B
  B -->|はい| C --> D
```

### 線の ID とアニメーション（v11.6）

```mermaid
flowchart LR
  A[申請] e1@--> B[承認]
  e1@{ animate: true }
```

### block-beta（v11.0）

```mermaid
block-beta
  columns 3
  申請 承認 支払
  space:2 通知
```

### architecture-beta（v11.1）

```mermaid
architecture-beta
  group app(cloud)[経費精算]
  service web(server)[Web] in app
  service db(database)[DB] in app
  web:R --> L:db
```

### packet-beta（v11.0）

```mermaid
packet-beta
  title 申請データの形式
  0-15: "申請番号"
  16-31: "金額"
  32-63: "申請日時"
```

### kanban（v11.4）

```mermaid
kanban
  未着手
    t1[交通費の申請]
  対応中
    t2[出張旅費の承認]
  完了
    t3[交際費の支払]
```

### radar-beta（v11.6）

```mermaid
radar-beta
  title 製品の評価
  axis 使いやすさ, 速度, 機能, 価格
  curve 現行{3, 2, 4, 3}
  curve 新版{4, 4, 4, 3}
```
