# 統合基幹システム「NOVA」詳細設計書

> 本書は EasyMarkdownReview の差分機能を評価するための**架空のサンプル**です。実在の組織・システムとは関係ありません。

| 項目 | 内容 |
|---|---|
| 文書番号 | NOVA-DD-001 |
| 版 | 第 2.0 版 |
| 作成日 | 2026-04-01 |
| 最終更新日 | 2026-12-07 |
| 作成部署 | 情報システム部 基幹システム課 |
| 承認者 | 情報システム部長 |
| 機密区分 | 社外秘 |

## 改訂履歴

| 版 | 日付 | 内容 | 担当 |
|---|---|---|---|
| 第 0.1 版 | 2026-04-01 | 初版作成（骨子） | 基幹システム課 |
| 第 0.5 版 | 2026-06-15 | 各サブシステムの設計を追加 | 基幹システム課 |
| 第 0.9 版 | 2026-08-31 | レビュー指摘を反映 | 基幹システム課 |
| 第 1.0 版 | 2026-09-30 | 基本設計レビュー承認 | 情報システム部長 |
| 第 2.0 版 | 2026-12-07 | 受注の保留、ロット管理、多要素認証、需要予測の再学習を追加。旧勤怠システム並行稼働の節を削除 | 基幹システム課 |

## 目次

1. はじめに
2. システム全体構成
3. 共通設計方針
4. 受注管理サブシステム
5. 在庫管理サブシステム
6. 出荷・物流サブシステム
7. 購買・調達サブシステム
8. 請求・入金サブシステム
9. 会計・仕訳サブシステム
10. 人事・勤怠サブシステム
11. 認証・権限サブシステム
12. 通知サブシステム
13. 帳票サブシステム
14. 分析・需要予測サブシステム
15. 外部連携サブシステム
16. データモデル全体とデータ連携
17. 非機能要件
18. 移行・運用・開発体制
19. 付録

## 1. はじめに

### 1.1 目的

営業担当は、承認ルートが確定した後に連携データを保管する。処理は 1 トランザクションで行う。倉庫担当は、必要に応じて連携データを承認する。この処理は画面から行う。倉庫担当は、受付から 3 営業日以内に連携データを照会する。

倉庫担当は、監査の求めがあった場合は操作ログを出力する。対象外のデータは一覧に表示しない。経理担当は、金額が 10 万円を超える場合は業務ルールを差し戻す。対象外のデータは一覧に表示しない。

### 1.2 対象範囲

- 受注管理（ORD）：見積を作成する・受注を登録する・受注を変更する など
- 在庫管理（INV）：入庫を登録する・在庫を引き当てる・引当を解除する など
- 出荷・物流（SHP）：出荷指示を作成する・ピッキングリストを出力する・梱包を記録する など
- 購買・調達（PUR）：購買依頼を登録する・見積を依頼する・発注を作成する など
- 請求・入金（BIL）：請求書を発行する・請求を締める・入金を登録する など
- 会計・仕訳（ACC）：仕訳を起票する・自動仕訳を生成する・仕訳を承認する など
- 人事・勤怠（HRM）：勤怠を打刻する・休暇を申請する・残業を申請する など
- 認証・権限（AUT）：ログインする・多要素認証を行う・パスワードを変更する など
- 通知（NTF）：通知を送信する・通知テンプレートを管理する・配信先を設定する など
- 帳票（RPT）：帳票を出力する・帳票を予約する・レイアウトを管理する など
- 分析・需要予測（ANA）：売上を分析する・需要を予測する・ダッシュボードを閲覧する など
- 外部連携（EXT）：EDIを受信する・EDIを送信する・連携を再実行する など

### 1.3 用語集

| 用語 | 説明 |
|---|---|
| NOVA | 本書で設計する統合基幹システムの名称 |
| サブシステム | 業務単位に分けたシステムの構成要素。本書では 12 個 |
| 集約 | 一貫性を保つ単位でまとめたエンティティの集まり |
| 引当 | 受注に対して在庫を確保すること（第 2.0 版で見直し） |
| 消込 | 入金を請求に充当し、売掛金を減らすこと |
| 与信 | 取引先に許容する未回収金額の上限と、その判定。四半期ごとに見直す |
| EDI | 企業間で受発注などのデータを電子的にやり取りする仕組み |
| IdP | 利用者の認証を受け持つ社内の認証基盤 |
| DWH | 分析用に履歴データを蓄積するデータウェアハウス |
| イベント基盤 | サブシステム間で変更を非同期に伝える仕組み |
| 冪等 | 同じ要求を何度受けても結果が変わらない性質 |
| 電子保存 | 電子帳簿保存法の要件を満たしてデータを保管すること |
| 適格請求書 | インボイス制度で定められた記載事項を満たす請求書 |
| ロケーション | 倉庫内の保管場所（区画・段） |
| バッチ | 夜間などにまとめて実行する処理 |
| RPO | 障害時に失ってよいデータの時間的な上限 |
| RTO | 障害から復旧するまでの目標時間 |
| ロット | 同じ条件で製造・入荷した商品のまとまり。品質追跡の単位 |
| 多要素認証 | パスワードに加えて別の要素で本人を確かめる方式 |

### 1.4 参照文書

- NOVA 要件定義書 第 2.1 版
- NOVA 基本設計書 第 1.3 版
- 全社情報セキュリティ規程
- データ保管規程
- 外部接続に関する承認手順書

### 1.5 表記の約束

システム管理者は、承認ルートが確定した後に承認ルートを連携する。結果は操作ログに記録する。経理担当は、金額が 10 万円を超える場合は操作ログを出力する。外部への送信は承認済みの接続先に限る。

- 図はすべて Mermaid で記述し、本文と同じファイルで版管理する
- UML の図のうち Mermaid に専用の記法がないものは、フロー図・クラス図・ガントチャートで代替する
- 金額は税抜・円単位で表す
- 日時は日本時間（JST）で表す

## 2. システム全体構成

### 2.1 システムコンテキスト図（C4 Context）

倉庫担当は、承認ルートが確定した後に承認ルートを確認する。処理結果は通知基盤から利用者へ知らせる。監査担当は、承認ルートが確定した後に帳票を集計する。

```mermaid
C4Context
  title NOVA のシステムコンテキスト
  Enterprise_Boundary(corp, "株式会社サンプル商事") {
    Person(sales, "営業担当", "受注・見積を入力する")
    Person(acct, "経理担当", "請求・仕訳を管理する")
    Person(wh, "倉庫担当", "入出庫・棚卸を行う")
    Person(admin, "システム管理者", "権限と設定を管理する")
    System(nova, "NOVA", "受注から会計までを一元管理する統合基幹システム")
    SystemDb(dwh, "DWH", "分析用の履歴データ")
    System(idp, "社内IdP", "シングルサインオン")
  }
  Person_Ext(customer, "顧客", "ポータルから発注・照会する")
  Person_Ext(supplier, "仕入先", "EDI で受注・出荷を通知する")
  System_Ext(bank, "銀行", "振込・入金明細")
  System_Ext(carrier, "配送業者", "送り状・配送状況")
  System_Ext(tax, "税務申告システム", "申告データ")
  System_Ext(ebook, "電子帳簿保存サービス", "帳票の長期保存")
  SystemQueue_Ext(edi, "EDI 網", "取引先との電文")
  Rel(sales, nova, "受注を入力")
  Rel(acct, nova, "請求・仕訳")
  Rel(wh, nova, "入出庫")
  Rel(admin, nova, "設定")
  Rel(customer, nova, "発注・照会", "HTTPS")
  BiRel(nova, edi, "電文の送受信")
  Rel(supplier, edi, "受注・出荷通知")
  Rel(nova, bank, "振込依頼", "全銀形式")
  Rel(bank, nova, "入金明細")
  Rel(nova, carrier, "送り状")
  Rel(nova, tax, "申告データ")
  Rel(nova, ebook, "帳票を保存", "HTTPS")
  Rel(nova, dwh, "履歴を蓄積")
  Rel(nova, idp, "認証", "OIDC")
  UpdateLayoutConfig($c4ShapeInRow="4", $c4BoundaryInRow="1")
```

### 2.2 コンテナ図（C4 Container）

倉庫担当は、月末締めの前日までに業務ルールを集計する。監査担当は、承認ルートが確定した後に基幹データを通知する。

```mermaid
C4Container
  title NOVA のコンテナ構成
  Person(user, "社内利用者")
  Person_Ext(customer, "顧客")
  System_Boundary(nova, "NOVA") {
    Container(web, "業務画面", "Svelte / TypeScript", "社内向けの画面")
    Container(portal, "顧客ポータル", "Svelte", "顧客向けの画面")
    Container(gw, "API ゲートウェイ", "Envoy", "認可・流量制御")
    Container(core, "業務 API 群", "Rust / axum", "12 サブシステムの API")
    Container(batch, "バッチ基盤", "Rust", "締め・連携・集計")
    Container(rpt, "帳票サーバー", "Typst", "PDF 帳票の生成")
    ContainerQueue(bus, "イベント基盤", "Kafka", "サブシステム間の非同期連携")
    ContainerDb(db, "業務 DB", "PostgreSQL 17", "サブシステムごとのスキーマ")
    ContainerDb(cache, "キャッシュ", "Redis", "セッション・参照データ")
    ContainerDb(obj, "オブジェクトストレージ", "S3 互換", "帳票・添付ファイル")
  }
  System_Ext(idp, "社内IdP")
  System_Ext(edi, "EDI 網")
  Rel(user, web, "使う", "HTTPS")
  Rel(customer, portal, "使う", "HTTPS")
  Rel(web, gw, "API 呼び出し", "JSON/HTTPS")
  Rel(portal, gw, "API 呼び出し", "JSON/HTTPS")
  Rel(gw, core, "転送")
  Rel(gw, idp, "トークン検証", "OIDC")
  Rel(core, db, "読み書き", "SQL")
  Rel(core, cache, "参照")
  BiRel(core, bus, "イベント")
  Rel(batch, db, "集計", "SQL")
  Rel(batch, bus, "購読")
  Rel(core, rpt, "帳票要求")
  Rel(rpt, obj, "保存")
  BiRel(batch, edi, "電文", "AS2")
  UpdateLayoutConfig($c4ShapeInRow="4", $c4BoundaryInRow="1")
```

### 2.3 配置図（architecture）

経理担当は、承認ルートが確定した後に基幹データを登録する。入力内容に誤りがある場合はエラーを表示する。営業担当は、金額が 10 万円を超える場合は承認ルートを確認する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
architecture-beta
  group dc(cloud)[東京データセンター]
  group dmz(internet)[DMZ] in dc
  group app(server)[アプリケーション層] in dc
  group data(database)[データ層] in dc
  service lb(internet)[ロードバランサー] in dmz
  service gw(server)[API ゲートウェイ] in dmz
  service web(server)[業務画面] in app
  service api(server)[業務 API] in app
  service batch(server)[バッチ] in app
  service bus(server)[イベント基盤] in app
  service db(database)[業務 DB] in data
  service replica(database)[参照用レプリカ] in data
  service obj(disk)[オブジェクトストレージ] in data
  service cache(database)[キャッシュ] in data
  junction j1 in app
  lb:R --> L:gw
  gw:B --> T:web
  web:R --> L:api
  api:B --> T:j1
  j1:L --> R:batch
  j1:R --> L:bus
  api:R --> L:db
  db:B --> T:replica
  batch:B --> T:obj
  api:T --> B:cache
```

### 2.4 配置図（C4 Deployment）

購買担当は、年度末には承認ルートを出力する。結果は操作ログに記録する。監査担当は、月末締めの前日までにマスタデータを差し戻す。

```mermaid
C4Deployment
  title 本番環境の配置
  Deployment_Node(dc, "東京データセンター", "オンプレミス") {
    Deployment_Node(dmz, "DMZ", "VLAN 10") {
      Container(lb, "ロードバランサー", "HAProxy")
      Container(gw, "API ゲートウェイ", "Envoy")
    }
    Deployment_Node(k8s, "アプリ用クラスター", "Kubernetes 1.31") {
      Deployment_Node(ns1, "名前空間 nova-core", "Pod × 24") {
        Container(api, "業務 API", "Rust")
        Container(web, "業務画面", "nginx")
      }
      Deployment_Node(ns2, "名前空間 nova-batch", "CronJob") {
        Container(batch, "バッチ", "Rust")
      }
    }
    Deployment_Node(dbn, "DB サーバー", "RHEL 9 × 2") {
      ContainerDb(db, "業務 DB", "PostgreSQL 17 主")
      ContainerDb(rep, "レプリカ", "PostgreSQL 17 副")
    }
  }
  Deployment_Node(dr, "大阪データセンター", "災害対策") {
    ContainerDb(drdb, "待機 DB", "PostgreSQL 17")
  }
  Rel(lb, gw, "HTTPS")
  Rel(gw, api, "HTTP/2")
  Rel(gw, web, "HTTP")
  Rel(api, db, "SQL")
  Rel(batch, db, "SQL")
  Rel(db, rep, "同期レプリケーション")
  Rel(db, drdb, "非同期レプリケーション")
```

### 2.5 論理レイヤー（ブロック図）

```mermaid
block-beta
  columns 4
  ui["プレゼンテーション層"]:4
  web["業務画面"] portal["顧客ポータル"] mobile["ハンディ端末"] bi["BI ツール"]
  space:4
  gw["API ゲートウェイ（認可・流量制御・監査）"]:4
  block:app:4
    columns 4
    ord["受注"] inv["在庫"] shp["出荷"] pur["購買"]
    bil["請求"] acc["会計"] hrm["人事"] aut["認証"]
    ntf["通知"] rpt["帳票"] ana["分析"] ext["外部連携"]
  end
  bus<["イベント基盤"]>(down):4
  db[("業務 DB")]:2 obj[("オブジェクトストレージ")] dwh[("DWH")]
  ui --> gw
  gw --> app
  style gw fill:#ebf3fc,stroke:#0f6cbd
```

### 2.6 機能の全体像（マインドマップ）

```mermaid
mindmap
  root((NOVA))
    ORD[受注管理]
      見積
      受注
      受注
    INV(在庫管理)
      入庫
      在庫
      引当
    SHP{{出荷・物流}}
      出荷指示
      ピッキングリスト
      梱包
    PUR[購買・調達]
      購買依頼
      見積
      発注
    BIL(請求・入金)
      請求書
      請求
      入金
    ACC{{会計・仕訳}}
      仕訳
      自動仕訳
      仕訳
    HRM[人事・勤怠]
      勤怠
      休暇
      残業
    AUT(認証・権限)
      ログインする
      多要素認証
      パスワード
    NTF{{通知}}
      通知
      通知テンプレート
      配信先
    RPT[帳票]
      帳票
      帳票
      レイアウト
    ANA(分析・需要予測)
      売上
      需要
      ダッシュボード
    EXT{{外部連携}}
      EDI
      EDI
      連携
```

### 2.7 サブシステム間の依存（パッケージ図）

倉庫担当は、金額が 10 万円を超える場合はマスタデータを確認する。処理結果は通知基盤から利用者へ知らせる。購買担当は、必要に応じてマスタデータを差し戻す。

```mermaid
flowchart LR
  subgraph P_FRONT["«package» front"]
    direction TB
    pWeb["業務画面"]
    pPortal["顧客ポータル"]
  end
  subgraph P_SALES["«package» sales"]
    direction TB
    ORD["受注管理"]
    SHP["出荷・物流"]
    BIL["請求・入金"]
  end
  subgraph P_SCM["«package» scm"]
    direction TB
    INV["在庫管理"]
    PUR["購買・調達"]
  end
  subgraph P_BACK["«package» backoffice"]
    direction TB
    ACC["会計・仕訳"]
    HRM["人事・勤怠"]
  end
  subgraph P_COMMON["«package» common"]
    direction TB
    AUT["認証・権限"]
    NTF["通知"]
    RPT["帳票"]
    EXT["外部連携"]
    ANA["分析・需要予測"]
  end
  P_FRONT -.->|"«use»"| P_SALES
  P_FRONT -.->|"«use»"| P_SCM
  ORD -->|"«import»"| INV
  ORD --> SHP --> BIL --> ACC
  PUR --> INV
  PUR --> ACC
  HRM --> ACC
  P_SALES -.->|"«access»"| P_COMMON
  P_SCM -.->|"«access»"| P_COMMON
  P_BACK -.->|"«access»"| P_COMMON
  ANA -.-> ORD
  ANA -.-> INV
  classDef pkg fill:#f5f5f5,stroke:#8a8886
```

## 3. 共通設計方針

### 3.1 アーキテクチャの原則

購買担当は、前回の処理が完了してから帳票を集計する。購買担当は、障害の発生時は帳票を連携する。処理は 1 トランザクションで行う。経理担当は、監査の求めがあった場合は承認ルートを検証する。外部への送信は承認済みの接続先に限る。

1. サブシステムは自分のスキーマだけを直接読み書きする
2. 他のサブシステムのデータは API またはイベントで受け取る
3. 更新系の API はすべて冪等キーを受け付ける
4. 外部への通信は承認済みの接続先だけに限り、送信内容を監査ログに残す
5. 画面に表示する日時は日本時間に変換する

### 3.2 共通クラス（プロファイル図）

営業担当は、前回の処理が完了してから業務ルールを登録する。営業担当は、金額が 10 万円を超える場合は帳票を連携する。

```mermaid
classDiagram
  direction TB
  class Entity {
    <<stereotype>>
    +Id id
    +int version
    +DateTime createdAt
    +DateTime updatedAt
  }
  class AggregateRoot {
    <<stereotype>>
    -List~DomainEvent~ events
    +pullEvents() List~DomainEvent~
  }
  class ValueObject {
    <<stereotype>>
    +equals(other) bool
  }
  class DomainEvent {
    <<interface>>
    +String eventId
    +DateTime occurredAt
    +String aggregateId
  }
  class Repository~T~ {
    <<interface>>
    +findById(id) T
    +save(entity T) void
    +delete(id) void
  }
  class Result~T~ {
    <<enumeration>>
    Ok(T)
    Err(AppError)
  }
  class AppError {
    +String code
    +String message
    +int httpStatus
    +bool retryable
  }
  class Money {
    +Decimal amount
    +String currency
    +add(other) Money
  }
  class AuditTrail {
    <<abstract>>
    +String operator
    +record(action)* void
  }
  Entity <|-- AggregateRoot
  ValueObject <|-- Money
  AggregateRoot o-- DomainEvent : events
  Repository~T~ ..> AggregateRoot : 保存する
  Result~T~ --> AppError
  AuditTrail <|-- AggregateRoot
  note for AggregateRoot "集約の外から内部のエンティティを直接変更しない"
```

### 3.3 API ゲートウェイの内部構造（コンポジット構造図の代替）

システム管理者は、毎営業日の 18 時までに基幹データを通知する。同時に複数の利用者が操作しても整合性を保つ。購買担当は、必要に応じて連携データを修正する。

```mermaid
flowchart LR
  pIn(("in:HTTPS"))
  subgraph GW["API ゲートウェイ"]
    direction LR
    tls["TLS 終端"] --> authz["認可フィルター"]
    authz --> rate["流量制御"]
    rate --> route["ルーティング"]
    authz -.-> audit["監査ログ出力"]
    subgraph CB["サーキットブレーカー"]
      direction TB
      cbClosed["閉"] --> cbOpen["開"] --> cbHalf["半開"] --> cbClosed
    end
    route --> CB
  end
  pOut(("out:HTTP/2"))
  pIdp(("idp:OIDC"))
  pIn --> tls
  CB --> pOut
  authz <--> pIdp
```

### 3.4 電文の形式（パケット図）

倉庫担当は、金額が 10 万円を超える場合は業務ルールを検証する。営業担当は、承認ルートが確定した後に承認ルートを出力する。外部への送信は承認済みの接続先に限る。

```mermaid
packet-beta
  title イベント電文のヘッダー（64 バイト）
  0-7: "版"
  8-15: "種別"
  16-31: "フラグ"
  32-63: "長さ"
  64-191: "イベント ID（UUID）"
  192-255: "発生日時（UNIX ミリ秒）"
  256-383: "集約 ID"
  384-447: "相関 ID"
  448-479: "送信元サブシステム"
  480-511: "チェックサム"
```

```mermaid
packet-beta
  title 全銀形式の振込データ（ヘッダーの先頭）
  0-7: "区分"
  8-23: "種別"
  24-31: "コード区分"
  32-111: "依頼人コード"
  112-191: "依頼人名（カナ）"
  192-223: "取組日"
  224-255: "銀行番号"
```

### 3.5 相互作用概要図（受注から入金まで）

営業担当は、受付から 3 営業日以内に連携データを確認する。倉庫担当は、前回の処理が完了してから承認ルートを差し戻す。処理結果は通知基盤から利用者へ知らせる。

```mermaid
flowchart TB
  start(["開始"]) --> sd1
  subgraph sd1["sd 受注を登録する（4.4 参照）"]
    a1["営業担当 → 受注API"] --> a2["受注API → 与信サービス"]
  end
  sd1 --> d1{"与信 OK？"}
  d1 -->|"いいえ"| sd2
  subgraph sd2["sd 与信を確認する"]
    b1["与信担当 → 受注API"] --> b2["受注API → 顧客"]
  end
  sd2 --> d1
  d1 -->|"はい"| sd3
  subgraph sd3["sd 在庫を引き当てる（5.4 参照）"]
    c1["受注API → 在庫API"] --> c2["在庫API → 倉庫"]
  end
  sd3 --> d3{"在庫不足？"}
  d3 -->|"はい"| hold["ref 受注を保留する"] --> sd3
  d3 -->|"いいえ"| sd4
  subgraph sd4["sd 出荷を確定する（6.4 参照）"]
    e1["出荷API → 配送業者"] --> e2["出荷API → イベント基盤"]
  end
  sd4 --> sd5
  subgraph sd5["sd 請求・入金（8.4 参照）"]
    f1["請求API → 顧客"] --> f2["銀行 → 請求API"]
  end
  sd5 --> fin((("終了")))
```

### 3.6 エラー処理の方針

倉庫担当は、月末締めの前日までに連携データを承認する。この処理は画面から行う。購買担当は、年度末には業務ルールを集計する。対象外のデータは一覧に表示しない。監査担当は、前回の処理が完了してからマスタデータを通知する。処理は 1 トランザクションで行う。

```mermaid
flowchart TD
  E0["例外の発生"] --> E1{"業務エラー？"}
  E1 -->|"はい"| E2["AppError に変換"] --> E3["4xx を返す"]
  E1 -->|"いいえ"| E4{"再試行できる？"}
  E4 -->|"はい"| E5["指数バックオフで再試行（最大 3 回）"]
  E5 --> E6{"成功？"}
  E6 -->|"はい"| E7(["処理を続ける"])
  E6 -->|"いいえ"| E8["デッドレターへ退避"]
  E4 -->|"いいえ"| E9["5xx を返す"]
  E8 --> E10["運用担当へ通知"]
  E9 --> E10
  E10 --> E11[("障害記録")]
  E3 --> E12[("操作ログ")]
  classDef bad fill:#fde7e9,stroke:#d13438
  classDef ok fill:#dff6dd,stroke:#107c10
  class E8,E9 bad
  class E7 ok
```

| 分類 | HTTP | 再試行 | 利用者への表示 | 記録先 |
|---|---|---|---|---|
| 入力エラー | 400 | しない | 項目ごとのメッセージ | 操作ログ |
| 認証エラー | 401 | しない | ログイン画面へ | 監査ログ |
| 権限エラー | 403 | しない | 権限がありません | 監査ログ |
| 競合 | 409 | 画面から | 他の人が更新しました | 操作ログ |
| 外部の一時障害 | 503 | 自動（3 回） | しばらくしてから | 障害記録 |
| 想定外 | 500 | しない | 管理者へ連絡 | 障害記録 |

### 3.7 タイミング図（イベント配信）

システム管理者は、金額が 10 万円を超える場合は承認ルートを差し戻す。監査担当は、毎営業日の 18 時までに操作ログを検証する。結果は操作ログに記録する。

```mermaid
gantt
  title イベント配信のタイミング（ミリ秒）
  dateFormat x
  axisFormat %L
  section 受注API
    処理中     :o1, 0, 120ms
    発行       :milestone, o2, 120, 0ms
    待機       :o3, 120, 380ms
  section イベント基盤
    受付       :b1, 120, 30ms
    複製       :b2, after b1, 60ms
    配信       :b3, after b2, 40ms
  section 在庫API
    待機       :i1, 0, 250ms
    引当       :crit, i2, 250, 150ms
    完了通知   :i3, after i2, 20ms
  section 通知
    待機       :n1, 0, 250ms
    メール送信 :n2, 250, 200ms
```

```mermaid
gantt
  title 夜間バッチの状態の時間変化
  dateFormat HH:mm
  axisFormat %H:%M
  section 締め処理
    待機       :w1, 22:00, 60m
    実行       :active, w2, after w1, 90m
  section 連携
    待機       :x1, 22:00, 150m
    送信       :crit, x2, after x1, 45m
  section 集計
    待機       :y1, 22:00, 195m
    集計       :y2, after y1, 60m
    完了       :milestone, y3, after y2, 0m
```

### 3.8 認証の流れ（共通）

購買担当は、年度末には承認ルートを承認する。営業担当は、月末締めの前日までに基幹データを承認する。

```mermaid
sequenceDiagram
  autonumber
  actor U as 利用者
  participant B as ブラウザー
  participant G as API ゲートウェイ
  participant I as 社内IdP
  participant A as 業務 API
  U->>B: 業務画面を開く
  B->>G: GET /app
  G-->>B: 302 認可エンドポイントへ
  B->>I: 認可要求（PKCE）
  I->>U: ログイン画面
  U->>I: ID とパスワード
  opt 社外からの接続
    I->>U: ワンタイムコードを要求
    U->>I: ワンタイムコード
  end
  I-->>B: 認可コード
  B->>G: コールバック
  G->>I: トークン要求
  I-->>G: ID トークン・アクセストークン
  G-->>B: セッション Cookie
  loop 画面操作ごと
    B->>G: API 呼び出し
    G->>G: トークン検証・権限確認
    G->>A: 転送（利用者 ID 付き）
    A-->>G: 結果
    G-->>B: 結果
  end
  Note over G,I: アクセストークンの有効期限は 15 分。更新トークンで延長する
```

### 3.9 イベント配信の動的図（C4 Dynamic）

```mermaid
C4Dynamic
  title 受注確定から出荷指示まで
  Container(ord, "受注 API", "Rust")
  ContainerQueue(bus, "イベント基盤", "Kafka")
  Container(inv, "在庫 API", "Rust")
  Container(shp, "出荷 API", "Rust")
  ContainerDb(db, "業務 DB", "PostgreSQL")
  Rel(ord, db, "受注を確定", "SQL")
  Rel(ord, bus, "OrderConfirmed を発行")
  Rel(bus, inv, "購読")
  Rel(inv, db, "在庫を引当", "SQL")
  Rel(inv, bus, "StockAllocated を発行")
  Rel(bus, shp, "購読")
  Rel(shp, db, "出荷指示を作成", "SQL")
```

## 4. 受注管理サブシステム（ORD）

### 4.1 概要

与信担当は、承認ルートが確定した後に値引きを差し戻す。処理結果は通知基盤から利用者へ知らせる。営業担当は、前回の処理が完了してから見積を確認する。外部への送信は承認済みの接続先に限る。システムは、監査の求めがあった場合は受注明細を確認する。

与信担当は、月末締めの前日までに受注残を集計する。受注事務は、承認ルートが確定した後に希望納期を差し戻す。同時に複数の利用者が操作しても整合性を保つ。

- ORD-UC-01：見積を作成する
- ORD-UC-02：受注を登録する
- ORD-UC-03：受注を変更する
- ORD-UC-04：受注を取り消す
- ORD-UC-05：与信を確認する
- ORD-UC-06：納期を回答する
- ORD-UC-07：受注を承認する
- ORD-UC-08：受注残を照会する

### 4.2 ユースケース図

与信担当は、年度末には与信枠を修正する。システムは、毎営業日の 18 時までに与信枠を連携する。処理は 1 トランザクションで行う。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 営業担当" }
  A1@{ shape: stadium, label: "👤 顧客" }
  A2@{ shape: stadium, label: "👤 与信担当" }
  A3@{ shape: stadium, label: "👤 受注事務" }
  subgraph SYS["受注管理サブシステム"]
    direction TB
    U0(["見積を作成する"])
    U1(["受注を登録する"])
    U2(["受注を変更する"])
    U3(["受注を取り消す"])
    U4(["与信を確認する"])
    U5(["納期を回答する"])
    U6(["受注を承認する"])
    U7(["受注残を照会する"])
  end
  X0[["«system» 与信サービス"]]
  X1[["«system» 顧客ポータル"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A3 --- U3
  A0 --- U4
  A1 --- U5
  A2 --- U6
  A3 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2,A3 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 4.3 ドメインモデル（クラス図）

システムは、必要に応じて値引きを通知する。システムは、承認ルートが確定した後に受注明細を出力し、電子保存する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
classDiagram
  direction LR
  namespace OrderDomain {
    class 顧客 {
      <<Entity>>
      +String 顧客コード
      -String 顧客名
      -Decimal 与信限度額
      -int 締め日
      -int 支払サイト
      -bool 有効
      +検証() bool
      +変更() void
    }
    class 見積 {
      <<Entity>>
      +String 見積番号
      -String 顧客コード
      -Date 見積日
      -Date 有効期限
      -Decimal 見積金額
      -String 状態
      +検証() bool
      +変更() void
    }
    class 受注 {
      <<AggregateRoot>>
      +String 受注番号
      -String 顧客コード
      -String 見積番号
      -Date 受注日
      -Date 希望納期
      -Decimal 合計金額
      -String 状態
      -String 保留理由
      -String 担当者コード
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 SalesOrderStatus) void
    }
    class 受注明細 {
      <<Entity>>
      +String 受注番号
      +int 行番号
      -String 商品コード
      -int 数量
      -Decimal 単価
      -Decimal 金額
      +検証() bool
      +変更() void
    }
    class 商品 {
      <<Entity>>
      +String 商品コード
      -String 商品名
      -String 単位
      -Decimal 標準単価
      -String 課税区分
      +検証() bool
      +照合() void
    }
    class 与信 {
      <<Entity>>
      +String 与信番号
      -String 顧客コード
      -Date 判定日
      -String 判定結果
      -Decimal 残高
      +検証() bool
      +変更() void
    }
    class SalesOrderStatus {
      <<enumeration>>
      下書き
      与信確認中
      承認待ち
      受注確定
      引当済み
      出荷済み
      完了
      取消
    }
  }
  namespace OrderApplication {
    class OrderController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class OrderService {
      <<service>>
      -SalesOrderRepository repo
      -EventPublisher publisher
      +register(cmd) SalesOrderId
      +approve(id) void
      +cancel(id, reason) void
    }
    class SalesOrderRepository {
      <<interface>>
      +findById(id) SalesOrder
      +save(e SalesOrder) void
      +search(cond) List
    }
    class PgSalesOrderRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  OrderController --> OrderService : 委譲
  OrderService --> SalesOrderRepository
  OrderService --> EventPublisher
  SalesOrderRepository <|.. PgSalesOrderRepository
  OrderService ..> 受注 : 生成・更新
  受注 --> SalesOrderStatus
  顧客 "1" --> "0..*" 受注 : 発注する
  顧客 "1" --> "0..*" 見積 : 依頼する
  見積 "0..1" --> "0..1" 受注 : 転換
  受注 "1" *-- "1..*" 受注明細 : 含む
  受注明細 "0..*" o-- "1" 商品 : 参照
  顧客 "1" --> "0..*" 与信 : 判定
  note for OrderService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 4.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["customer1 : 顧客"] {
    顧客コード = ORD-000100
    顧客名 = 顧客名1
    与信限度額 = 12,800.00
    締め日 = 4
    支払サイト = 6
  }
  class o1["quote2 : 見積"] {
    見積番号 = ORD-000111
    顧客コード = ORD-000111
    見積日 = 2026-12-02
    有効期限 = 2026-12-02
    見積金額 = 17,100.00
  }
  class o2["salesorder3 : 受注"] {
    受注番号 = ORD-000122
    顧客コード = ORD-000122
    見積番号 = ORD-000122
    受注日 = 2026-12-03
    希望納期 = 2026-12-03
  }
  class o3["orderline4 : 受注明細"] {
    受注番号 = ORD-000133
    行番号 = 5
    商品コード = ORD-000133
    数量 = 4
    単価 = 25,700.00
  }
  o0 --> o2 : 発注する
  o0 --> o1 : 依頼する
  o1 --> o2 : 転換
  o2 --> o3 : 含む
  note for o0 "受注管理の典型的な 1 件（2026-12-07 時点）"
```

### 4.4 主要な処理の流れ（シーケンス図）

#### 4.4.1 受注を登録する

システムは、年度末には値引きを連携する。営業担当は、金額が 10 万円を超える場合は受注明細を差し戻す。外部への送信は承認済みの接続先に限る。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 営業担当
    participant W as 受注詳細画面
  end
  box rgb(245, 245, 245) 受注管理
    participant C as OrderController
    participant S as OrderService
    participant R as SalesOrderRepository
  end
  participant D as 受注管理DB
  participant Q as イベント基盤
  participant X as 与信サービス
  U->>W: 受注を登録する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/orders
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(受注番号)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 受注明細ごと
      S->>S: 金額・数量を計算
    end
    opt 合計金額が 300 万円以上
      S->>S: 保留理由「大口」を設定
      S-)Q: OrderHeld
    end
    S->>X: 見積を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: SalesOrderCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 受注番号
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 受注番号 を受け取り詳細画面へ移る
  Note right of Q: 購読先は 在庫管理
```

#### 4.4.2 承認・取消

与信担当は、毎営業日の 18 時までに見積を差し戻す。この処理は画面から行う。営業担当は、金額が 10 万円を超える場合は受注残を通知する。結果は操作ログに記録する。

【第 2.0 版で追記】システムは、見積の変更履歴を 10 年間保管する。

```mermaid
sequenceDiagram
  actor A as 受注事務
  participant W as 承認画面
  participant S as OrderService
  participant WF as 承認ワークフロー
  participant D as 受注管理DB
  participant N as 通知基盤
  A->>W: 承認待ちの受注を開く
  W->>S: GET SalesOrder
  S->>D: SELECT 受注
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「受注確定」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「取消」に更新
    S-)N: SalesOrderCancelled
  end
  Note over A,N: 承認の履歴は受注管理DB の監査ログに残す
```

#### 4.4.3 外部との連携

営業担当は、年度末には受注残を通知する。入力内容に誤りがある場合はエラーを表示する。顧客は、前回の処理が完了してから見積を保管する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as OrderService
  participant G as 外部接続ゲートウェイ
  participant X as 与信サービス
  participant Y0 as 顧客ポータル
  participant L as 監査ログ
  B->>S: 夜間の受注連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 受注を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（顧客ポータル）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは受注の業務データだけ。認証情報はゲートウェイで付与する
```

#### 4.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：営業担当"))
  W["：受注詳細画面"]
  C["：OrderController"]
  S["：OrderService"]
  R["：SalesOrderRepository"]
  D[("：受注管理DB")]
  X[["：与信サービス"]]
  Q>"：イベント基盤"]
  U -- "1: 受注を登録する" --> W
  W -- "2: POST /orders" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 4.5 状態遷移（状態マシン図）

顧客は、監査の求めがあった場合は受注明細を出力する。結果は操作ログに記録する。顧客は、金額が 10 万円を超える場合は値引きを連携する。対象外のデータは一覧に表示しない。

```mermaid
stateDiagram-v2
  state "下書き" as st0
  state "与信確認中" as st1
  state "承認待ち" as st2
  state "出荷済み" as st5
  state "完了" as st6
  state "取消" as st7
  [*] --> st0
  st0 --> st1 : 提出
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "受注確定" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 承認
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "引当済み" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> st6
  st6 --> [*]
  st0 --> st7 : 取消
  st1 --> st7 : 取消
  st2 --> st7 : 取消
  st7 --> [*]
  state "保留" as hold
  st2 --> hold : 保留指示
  hold --> st2 : 保留解除
  hold --> st7 : 保留期限切れ
  note right of st1
    与信確認中の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st6 done
  class st7 bad
```

### 4.6 業務の流れ（アクティビティ図）

営業担当は、監査の求めがあった場合は与信枠を差し戻す。営業担当は、年度末には希望納期を保管する。処理結果は通知基盤から利用者へ知らせる。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["営業部"]
    direction TB
    a1["見積を作成する"]
    a2{"受注に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["受注センター"]
    direction TB
    a4["受注を登録する"]
    f1@{ shape: fork }
    a5["受注を変更する"]
    a6["受注を取り消す"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["倉庫"]
    direction TB
    a8["与信を確認する"]
    a9["納期を回答する"]
    a10[/"受注明細を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 4.7 コンポーネント構成

```mermaid
C4Component
  title 受注管理のコンポーネント構成
  Container(web, "受注画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "受注管理 API") {
    Component(ctl, "OrderController", "axum", "HTTP を受け付ける")
    Component(svc, "OrderService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "顧客・見積・受注・受注明細・商品・与信")
    Component(repo, "SalesOrderRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "受注管理DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "与信サービス")
  System_Ext(x1, "顧客ポータル")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 4.8 データモデル（ER 図）

顧客は、年度末には受注を登録する。受注事務は、受付から 3 営業日以内に見積を集計する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
erDiagram
  顧客 ||--o{ 受注 : 発注する
  顧客 ||--o{ 見積 : 依頼する
  見積 |o--o| 受注 : 転換
  受注 ||--|{ 受注明細 : 含む
  受注明細 }o--|| 商品 : 参照
  顧客 ||--o{ 与信 : 判定
  顧客 {
    string 顧客コード PK "主キー"
    string 顧客名
    decimal 与信限度額
    int 締め日
    int 支払サイト
    boolean 有効
  }
  見積 {
    string 見積番号 PK "主キー"
    string 顧客コード FK
    date 見積日
    date 有効期限
    decimal 見積金額
    string 状態
  }
  受注 {
    string 受注番号 PK "主キー"
    string 顧客コード FK
    string 見積番号 FK
    date 受注日
    date 希望納期
    decimal 合計金額
    string 状態
    string 保留理由
    string 担当者コード FK
  }
  受注明細 {
    string 受注番号 PK, FK "主キー"
    int 行番号 PK "主キー"
    string 商品コード FK
    int 数量
    decimal 単価
    decimal 金額
  }
  商品 {
    string 商品コード PK "主キー"
    string 商品名
    string 単位
    decimal 標準単価
    string 課税区分
  }
  与信 {
    string 与信番号 PK "主キー"
    string 顧客コード FK
    date 判定日
    string 判定結果
    decimal 残高
  }
```

#### 4.8.1 エンティティ定義

##### 顧客（Customer）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 顧客コード | string | 40 | ○ | PK | 顧客を一意に識別する |
| 2 | 顧客名 | string | 40 | ○ |  | 顧客名 |
| 3 | 与信限度額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 4 | 締め日 | int | 9 |  |  | 0 以上の整数 |
| 5 | 支払サイト | int | 9 |  |  | 0 以上の整数 |
| 6 | 有効 | boolean | - |  |  | はい／いいえ |

##### 見積（Quote）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 見積番号 | string | 40 | ○ | PK | 見積を一意に識別する |
| 2 | 顧客コード | string | 40 | ○ | FK | 顧客への参照 |
| 3 | 見積日 | date | - |  |  | 日付（JST） |
| 4 | 有効期限 | date | - |  |  | 日付（JST） |
| 5 | 見積金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 6 | 状態 | string | 40 |  |  | 下書き・与信確認中・承認待ち・受注確定 など |

##### 受注（SalesOrder）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 受注番号 | string | 40 | ○ | PK | 受注を一意に識別する |
| 2 | 顧客コード | string | 40 | ○ | FK | 顧客への参照 |
| 3 | 見積番号 | string | 40 |  | FK | 見積への参照 |
| 4 | 受注日 | date | - |  |  | 日付（JST） |
| 5 | 希望納期 | date | - |  |  | 日付（JST） |
| 6 | 合計金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 7 | 状態 | string | 40 |  |  | 下書き・与信確認中・承認待ち・受注確定 など |
| 8 | 保留理由 | string | 40 |  |  | 保留理由 |
| 9 | 担当者コード | string | 40 |  | FK | 担当者への参照 |

##### 受注明細（OrderLine）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 受注番号 | string | 40 | ○ | PK, FK | 受注への参照 |
| 2 | 行番号 | int | 9 | ○ | PK | 受注明細を一意に識別する |
| 3 | 商品コード | string | 40 |  | FK | 商品への参照 |
| 4 | 数量 | int | 9 |  |  | 0 以上の整数 |
| 5 | 単価 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 6 | 金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |

##### 商品（Product）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 商品コード | string | 40 | ○ | PK | 商品を一意に識別する |
| 2 | 商品名 | string | 40 | ○ |  | 商品名 |
| 3 | 単位 | string | 40 |  |  | 単位 |
| 4 | 標準単価 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 5 | 課税区分 | string | 40 |  |  | 課税区分 |

##### 与信（Credit）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 与信番号 | string | 40 | ○ | PK | 与信を一意に識別する |
| 2 | 顧客コード | string | 40 | ○ | FK | 顧客への参照 |
| 3 | 判定日 | date | - |  |  | 日付（JST） |
| 4 | 判定結果 | string | 40 |  |  | 判定結果 |
| 5 | 残高 | decimal | 15,2 |  |  | 金額・数量（税抜） |

### 4.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| ORD-S01 | 顧客一覧 | 顧客を条件で検索し、一覧で表示する | 営業担当 |
| ORD-S02 | 顧客詳細 | 顧客の登録・変更・削除を行う | 顧客 |
| ORD-S03 | 見積一覧 | 見積を条件で検索し、一覧で表示する | 顧客 |
| ORD-S04 | 見積詳細 | 見積の登録・変更・削除を行う | 与信担当 |
| ORD-S05 | 受注一覧 | 受注を条件で検索し、一覧で表示する | 与信担当 |
| ORD-S06 | 受注詳細 | 受注の登録・変更・削除を行う | 受注事務 |
| ORD-S07 | 受注明細一覧 | 受注明細を条件で検索し、一覧で表示する | 受注事務 |
| ORD-S08 | 受注明細詳細 | 受注明細の登録・変更・削除を行う | 営業担当 |

### 4.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/orders | 受注を検索する | ord:read | － |
| 2 | POST | /api/v1/orders | 受注を登録する | ord:write | ○ |
| 3 | GET | /api/v1/orders/{id} | 受注を取得する | ord:read | － |
| 4 | PUT | /api/v1/orders/{id} | 受注を変更する | ord:write | ○ |
| 5 | DELETE | /api/v1/orders/{id} | 受注を削除する（論理削除） | ord:write | ○ |
| 6 | POST | /api/v1/orders/{id}/approve | 受注を承認する | ord:approve | ○ |
| 7 | POST | /api/v1/orders/{id}/cancel | 受注を取り消す | ord:write | ○ |
| 8 | POST | /api/v1/orders/{id}/hold | 受注を保留する（理由を指定） | ord:write | ○ |
| 9 | POST | /api/v1/orders/{id}/release | 受注の保留を解除する | ord:approve | ○ |
| 10 | GET | /api/v1/orders/{id}/history | 変更履歴を取得し、結果を記録する | ord:read | － |
| 11 | GET | /api/v1/customers | 顧客を検索する | ord:read | － |
| 12 | POST | /api/v1/customers | 顧客を登録する | ord:write | ○ |

### 4.11 API 仕様（受注の登録）

要求の例：

```http
POST /api/v1/orders HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "customerCode": "ORD-000100",
  "quoteNo": "ORD-000100",
  "orderDate": "2026-12-01",
  "requestedDueDate": "2026-12-01",
  "totalAmount": 12800.00,
  "status": "下書き",
  "holdReason": "保留理由1",
  "staffCode": "ORD-000100"
}
```

応答の例：

```json
{
  "salesOrderId": "ORD-2026-000123",
  "version": 1,
  "status": "下書き",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 4.12 テーブル定義（DDL）

```sql
-- 顧客
CREATE TABLE ord.customer (
  customer_code varchar(40) NOT NULL, -- 顧客コード
  customer_name varchar(40), -- 顧客名
  credit_limit_amount numeric(15,2), -- 与信限度額
  closing_date integer, -- 締め日
  payment_terms integer, -- 支払サイト
  active boolean, -- 有効
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_code)
);

-- 見積
CREATE TABLE ord.quote (
  quote_no varchar(40) NOT NULL, -- 見積番号
  customer_code varchar(40), -- 顧客コード
  quote_date date, -- 見積日
  active_expiry date, -- 有効期限
  quote_amount numeric(15,2), -- 見積金額
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (quote_no)
);

-- 受注
CREATE TABLE ord.sales_order (
  order_no varchar(40) NOT NULL, -- 受注番号
  customer_code varchar(40), -- 顧客コード
  quote_no varchar(40), -- 見積番号
  order_date date, -- 受注日
  requested_due_date date, -- 希望納期
  total_amount numeric(15,2), -- 合計金額
  status varchar(40), -- 状態
  hold_reason varchar(40), -- 保留理由
  staff_code varchar(40), -- 担当者コード
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_no)
);

CREATE INDEX ix_sales_order_updated ON ord.sales_order (updated_at DESC);
```

### 4.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| ORD-E001 | 受注が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| ORD-E002 | 受注は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| ORD-E003 | この状態の受注は変更できません | 状態が「受注確定」以降 | 取消してから登録し直す |
| ORD-E004 | 顧客コードを入力してください | 必須項目が空 | 入力する |
| ORD-E005 | 顧客コードの形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| ORD-E006 | 与信サービスに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| ORD-E007 | 権限がありません | ord:write の権限がない | 管理者に権限を依頼する |
| ORD-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| ORD-E009 | 見積の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| ORD-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 4.14 設計上の注意

営業担当は、毎営業日の 18 時までに受注明細を集計する。外部への送信は承認済みの接続先に限る。営業担当は、金額が 10 万円を超える場合は受注明細を出力する。同時に複数の利用者が操作しても整合性を保つ。与信担当は、監査の求めがあった場合は見積を登録する。

- 受注の更新は楽観ロック（version 列）で競合を検出する
- 与信サービスへの接続はタイムアウトを 5 秒とする
- 受注の削除は論理削除とし、見積から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

受注事務は、金額が 10 万円を超える場合は受注残を検証する。受注事務は、障害の発生時は受注残を確認する。入力内容に誤りがある場合はエラーを表示する。

## 5. 在庫管理サブシステム（INV）

### 5.1 概要

倉庫担当は、承認ルートが確定した後にロケーションを修正する。システムは、障害の発生時は安全在庫を連携する。購買担当は、金額が 10 万円を超える場合は入庫予定を検証する。

倉庫担当は、毎営業日の 18 時までにロケーションを集計する。倉庫担当は、必要に応じて安全在庫を連携する。対象外のデータは一覧に表示しない。

- INV-UC-01：入庫を登録する
- INV-UC-02：在庫を引き当てる
- INV-UC-03：引当を解除する
- INV-UC-04：棚卸を実施する
- INV-UC-05：在庫を移動する
- INV-UC-06：在庫を照会する
- INV-UC-07：安全在庫を設定する
- INV-UC-08：廃棄を登録する

### 5.2 ユースケース図

倉庫担当は、承認ルートが確定した後に在庫を通知する。結果は操作ログに記録する。システムは、年度末には引当を保管する。外部への送信は承認済みの接続先に限る。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 倉庫担当" }
  A1@{ shape: stadium, label: "👤 在庫管理者" }
  A2@{ shape: stadium, label: "👤 購買担当" }
  subgraph SYS["在庫管理サブシステム"]
    direction TB
    U0(["入庫を登録する"])
    U1(["在庫を引き当てる"])
    U2(["引当を解除する"])
    U3(["棚卸を実施する"])
    U4(["在庫を移動する"])
    U5(["在庫を照会する"])
    U6(["安全在庫を設定する"])
    U7(["廃棄を登録する"])
  end
  X0[["«system» WMS"]]
  X1[["«system» ハンディ端末"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 5.3 ドメインモデル（クラス図）

システムは、月末締めの前日までに安全在庫を保管する。処理は 1 トランザクションで行う。購買担当は、承認ルートが確定した後に引当を差し戻す。処理は 1 トランザクションで行う。

```mermaid
classDiagram
  direction LR
  namespace InventoryDomain {
    class 倉庫 {
      <<Entity>>
      +String 倉庫コード
      -String 倉庫名
      -String 所在地
      -bool 温度管理
      +検証() bool
      +複製() void
    }
    class ロケーション {
      <<Entity>>
      +String ロケーションコード
      -String 倉庫コード
      -String 区画
      -int 段
      -int 容量
      +検証() bool
      +集計() void
    }
    class 在庫 {
      <<AggregateRoot>>
      +String 在庫ID
      -String 商品コード
      -String ロケーションコード
      -int 数量
      -int 引当数
      -DateTime 更新日時
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 StockStatus) void
    }
    class 入出庫履歴 {
      <<Entity>>
      +String 履歴ID
      -String 在庫ID
      -String 区分
      -int 数量
      -DateTime 発生日時
      -String 伝票番号
      +検証() bool
      +照合() void
    }
    class 棚卸 {
      <<Entity>>
      +String 棚卸番号
      -String 倉庫コード
      -Date 実施日
      -String 状態
      +検証() bool
      +照合() void
    }
    class 棚卸明細 {
      <<Entity>>
      +String 棚卸番号
      +int 行番号
      -String 在庫ID
      -int 帳簿数
      -int 実数
      -int 差異
      +検証() bool
      +集計() void
    }
    class ロット {
      <<Entity>>
      +String ロット番号
      -String 商品コード
      -Date 製造日
      -Date 使用期限
      -String 品質区分
      +検証() bool
      +複製() void
    }
    class StockStatus {
      <<enumeration>>
      入荷予定
      検品中
      保管中
      引当済み
      ピッキング中
      出庫済み
      廃棄
    }
  }
  namespace InventoryApplication {
    class InventoryController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class InventoryService {
      <<service>>
      -StockRepository repo
      -EventPublisher publisher
      +register(cmd) StockId
      +approve(id) void
      +cancel(id, reason) void
    }
    class StockRepository {
      <<interface>>
      +findById(id) Stock
      +save(e Stock) void
      +search(cond) List
    }
    class PgStockRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  InventoryController --> InventoryService : 委譲
  InventoryService --> StockRepository
  InventoryService --> EventPublisher
  StockRepository <|.. PgStockRepository
  InventoryService ..> 在庫 : 生成・更新
  在庫 --> StockStatus
  倉庫 "1" *-- "1..*" ロケーション : 区画を持つ
  ロケーション "1" --> "0..*" 在庫 : 保管
  在庫 "1" --> "0..*" 入出庫履歴 : 記録
  倉庫 "1" --> "0..*" 棚卸 : 実施
  棚卸 "1" *-- "1..*" 棚卸明細 : 含む
  棚卸明細 "0..*" o-- "1" 在庫 : 対象
  ロット "1" --> "0..*" 在庫 : 識別
  note for InventoryService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 5.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["warehouse1 : 倉庫"] {
    倉庫コード = INV-000100
    倉庫名 = 倉庫名1
    所在地 = 所在地1
    温度管理 = true
  }
  class o1["location2 : ロケーション"] {
    ロケーションコード = INV-000111
    倉庫コード = INV-000111
    区画 = 区画2
    段 = 9
    容量 = 10
  }
  class o2["stock3 : 在庫"] {
    在庫ID = INV-000122
    商品コード = INV-000122
    ロケーションコード = INV-000122
    数量 = 17
    引当数 = 18
  }
  class o3["stockmove4 : 入出庫履歴"] {
    履歴ID = INV-000133
    在庫ID = INV-000133
    区分 = 区分4
    数量 = 4
    発生日時 = 2026-12-04T10:13
  }
  o0 --> o1 : 区画を持つ
  o1 --> o2 : 保管
  o2 --> o3 : 記録
  note for o0 "在庫管理の典型的な 1 件（2026-12-07 時点）"
```

### 5.4 主要な処理の流れ（シーケンス図）

#### 5.4.1 在庫を引き当てる

システムは、前回の処理が完了してから棚卸結果を集計する。対象外のデータは一覧に表示しない。在庫管理者は、障害の発生時は在庫を確認する。対象外のデータは一覧に表示しない。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 倉庫担当
    participant W as 在庫詳細画面
  end
  box rgb(245, 245, 245) 在庫管理
    participant C as InventoryController
    participant S as InventoryService
    participant R as StockRepository
  end
  participant D as 在庫管理DB
  participant Q as イベント基盤
  participant X as WMS
  U->>W: 在庫を引き当てる
  W->>W: 入力チェック
  W->>+C: POST /api/v1/stocks
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(在庫ID)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 入出庫履歴ごと
      S->>S: 金額・数量を計算
    end
    S->>X: 入庫予定を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: StockCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 在庫ID
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 在庫ID を受け取り詳細画面へ移る
  Note right of Q: 購読先は 出荷・物流
```

#### 5.4.2 承認・取消

システムは、年度末には引当を保管する。結果は操作ログに記録する。倉庫担当は、受付から 3 営業日以内に入庫予定を確認する。

```mermaid
sequenceDiagram
  actor A as 購買担当
  participant W as 承認画面
  participant S as InventoryService
  participant WF as 承認ワークフロー
  participant D as 在庫管理DB
  participant N as 通知基盤
  A->>W: 承認待ちの在庫を開く
  W->>S: GET Stock
  S->>D: SELECT 在庫
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「引当済み」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「廃棄」に更新
    S-)N: StockCancelled
  end
  Note over A,N: 承認の履歴は在庫管理DB の監査ログに残す
```

#### 5.4.3 外部との連携

購買担当は、必要に応じて廃棄予定を出力する。結果は操作ログに記録する。システムは、障害の発生時は棚卸結果を出力する。処理は 1 トランザクションで行う。

【第 2.0 版で追記】倉庫担当は、引当の変更履歴を 7 年間保管する。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as InventoryService
  participant G as 外部接続ゲートウェイ
  participant X as WMS
  participant Y0 as ハンディ端末
  participant L as 監査ログ
  B->>S: 夜間の在庫連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 在庫を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（ハンディ端末）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは在庫の業務データだけ。認証情報はゲートウェイで付与する
```

#### 5.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：倉庫担当"))
  W["：在庫詳細画面"]
  C["：InventoryController"]
  S["：InventoryService"]
  R["：StockRepository"]
  D[("：在庫管理DB")]
  X[["：WMS"]]
  Q>"：イベント基盤"]
  U -- "1: 在庫を引き当てる" --> W
  W -- "2: POST /stocks" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 5.5 状態遷移（状態マシン図）

システムは、必要に応じて入庫予定を出力する。同時に複数の利用者が操作しても整合性を保つ。在庫管理者は、年度末には棚卸結果を承認する。

```mermaid
stateDiagram-v2
  state "入荷予定" as st0
  state "検品中" as st1
  state "保管中" as st2
  state "出庫済み" as st5
  state "廃棄" as st6
  [*] --> st0
  st0 --> st1 : 提出
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "引当済み" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 開始
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "ピッキング中" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    検品中の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 5.6 業務の流れ（アクティビティ図）

購買担当は、障害の発生時は入庫予定を保管する。購買担当は、受付から 3 営業日以内にロケーションを修正する。結果は操作ログに記録する。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["倉庫"]
    direction TB
    a1["入庫を登録する"]
    a2{"在庫に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["在庫管理課"]
    direction TB
    a4["在庫を引き当てる"]
    f1@{ shape: fork }
    a5["引当を解除する"]
    a6["棚卸を実施する"]
    a6b["ロットを引き当てる（先入れ先出し）"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["購買部"]
    direction TB
    a8["在庫を移動する"]
    a9["在庫を照会する"]
    a10[/"引当を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> a6b --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 5.7 コンポーネント構成

```mermaid
C4Component
  title 在庫管理のコンポーネント構成
  Container(web, "在庫画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "在庫管理 API") {
    Component(ctl, "InventoryController", "axum", "HTTP を受け付ける")
    Component(svc, "InventoryService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "倉庫・ロケーション・在庫・入出庫履歴・棚卸・棚卸明細・ロット")
    Component(repo, "StockRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "在庫管理DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "WMS")
  System_Ext(x1, "ハンディ端末")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 5.8 データモデル（ER 図）

倉庫担当は、受付から 3 営業日以内に棚卸結果を承認する。購買担当は、障害の発生時は棚卸結果を保管する。外部への送信は承認済みの接続先に限る。

```mermaid
erDiagram
  倉庫 ||--|{ ロケーション : 区画を持つ
  ロケーション ||--o{ 在庫 : 保管
  在庫 ||--o{ 入出庫履歴 : 記録
  倉庫 ||--o{ 棚卸 : 実施
  棚卸 ||--|{ 棚卸明細 : 含む
  棚卸明細 }o--|| 在庫 : 対象
  ロット ||--o{ 在庫 : 識別
  倉庫 {
    string 倉庫コード PK "主キー"
    string 倉庫名
    string 所在地
    boolean 温度管理
  }
  ロケーション {
    string ロケーションコード PK "主キー"
    string 倉庫コード FK
    string 区画
    int 段
    int 容量
  }
  在庫 {
    string 在庫ID PK "主キー"
    string 商品コード FK
    string ロケーションコード FK
    int 数量
    int 引当数
    datetime 更新日時
  }
  入出庫履歴 {
    string 履歴ID PK "主キー"
    string 在庫ID FK
    string 区分
    int 数量
    datetime 発生日時
    string 伝票番号
  }
  棚卸 {
    string 棚卸番号 PK "主キー"
    string 倉庫コード FK
    date 実施日
    string 状態
  }
  棚卸明細 {
    string 棚卸番号 PK, FK "主キー"
    int 行番号 PK "主キー"
    string 在庫ID FK
    int 帳簿数
    int 実数
    int 差異
  }
  ロット {
    string ロット番号 PK "主キー"
    string 商品コード FK
    date 製造日
    date 使用期限
    string 品質区分
  }
```

#### 5.8.1 エンティティ定義

##### 倉庫（Warehouse）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 倉庫コード | string | 40 | ○ | PK | 倉庫を一意に識別する |
| 2 | 倉庫名 | string | 40 | ○ |  | 倉庫名 |
| 3 | 所在地 | string | 40 |  |  | 所在地 |
| 4 | 温度管理 | boolean | - |  |  | はい／いいえ |

##### ロケーション（Location）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | ロケーションコード | string | 40 | ○ | PK | ロケーションを一意に識別する |
| 2 | 倉庫コード | string | 40 | ○ | FK | 倉庫への参照 |
| 3 | 区画 | string | 40 |  |  | 区画 |
| 4 | 段 | int | 9 |  |  | 0 以上の整数 |
| 5 | 容量 | int | 9 |  |  | 0 以上の整数 |

##### 在庫（Stock）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 在庫ID | string | 40 | ○ | PK | 在庫を一意に識別する |
| 2 | 商品コード | string | 40 | ○ | FK | 商品への参照 |
| 3 | ロケーションコード | string | 40 |  | FK | ロケーションへの参照 |
| 4 | 数量 | int | 9 |  |  | 0 以上の整数 |
| 5 | 引当数 | int | 9 |  |  | 0 以上の整数 |
| 6 | 更新日時 | datetime | - |  |  | 日時（JST、秒まで） |

##### 入出庫履歴（StockMove）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 履歴ID | string | 40 | ○ | PK | 入出庫履歴を一意に識別する |
| 2 | 在庫ID | string | 40 | ○ | FK | 在庫への参照 |
| 3 | 区分 | string | 40 |  |  | 区分 |
| 4 | 数量 | int | 9 |  |  | 0 以上の整数 |
| 5 | 発生日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 6 | 伝票番号 | string | 40 |  |  | 伝票番号 |

##### 棚卸（Stocktake）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 棚卸番号 | string | 40 | ○ | PK | 棚卸を一意に識別する |
| 2 | 倉庫コード | string | 40 | ○ | FK | 倉庫への参照 |
| 3 | 実施日 | date | - |  |  | 日付（JST） |
| 4 | 状態 | string | 40 |  |  | 入荷予定・検品中・保管中・引当済み など |

##### 棚卸明細（StocktakeLine）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 棚卸番号 | string | 40 | ○ | PK, FK | 棚卸への参照 |
| 2 | 行番号 | int | 9 | ○ | PK | 棚卸明細を一意に識別する |
| 3 | 在庫ID | string | 40 |  | FK | 在庫への参照 |
| 4 | 帳簿数 | int | 9 |  |  | 0 以上の整数 |
| 5 | 実数 | int | 9 |  |  | 0 以上の整数 |
| 6 | 差異 | int | 9 |  |  | 0 以上の整数 |

##### ロット（Lot）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | ロット番号 | string | 40 | ○ | PK | ロットを一意に識別する |
| 2 | 商品コード | string | 40 | ○ | FK | 商品への参照 |
| 3 | 製造日 | date | - |  |  | 日付（JST） |
| 4 | 使用期限 | date | - |  |  | 日付（JST） |
| 5 | 品質区分 | string | 40 |  |  | 品質区分 |

### 5.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| INV-S01 | 倉庫一覧 | 倉庫を条件で検索し、一覧で表示する | 倉庫担当 |
| INV-S02 | 倉庫詳細 | 倉庫の登録・変更・削除を行う | 在庫管理者 |
| INV-S03 | ロケーション一覧 | ロケーションを条件で検索し、一覧で表示する | 在庫管理者 |
| INV-S04 | ロケーション詳細 | ロケーションの登録・変更・削除を行う | 購買担当 |
| INV-S05 | 在庫一覧 | 在庫を条件で検索し、一覧で表示する | 購買担当 |
| INV-S06 | 在庫詳細 | 在庫の登録・変更・削除を行う（第 2.0 版で見直し） | 倉庫担当 |
| INV-S07 | 入出庫履歴一覧 | 入出庫履歴を条件で検索し、一覧で表示する | 倉庫担当 |
| INV-S08 | 入出庫履歴詳細 | 入出庫履歴の登録・変更・削除を行う | 在庫管理者 |

### 5.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/stocks | 在庫を検索する | inv:read | － |
| 2 | POST | /api/v1/stocks | 在庫を登録する | inv:write | ○ |
| 3 | GET | /api/v1/stocks/{id} | 在庫を取得する | inv:read | － |
| 4 | PUT | /api/v1/stocks/{id} | 在庫を変更する | inv:write | ○ |
| 5 | DELETE | /api/v1/stocks/{id} | 在庫を削除する（論理削除） | inv:write | ○ |
| 6 | POST | /api/v1/stocks/{id}/approve | 在庫を承認する | inv:approve | ○ |
| 7 | POST | /api/v1/stocks/{id}/cancel | 在庫を取り消す | inv:write | ○ |
| 8 | GET | /api/v1/stocks/{id}/history | 変更履歴を取得する | inv:read | － |
| 9 | GET | /api/v1/warehouses | 倉庫を検索する | inv:read | － |
| 10 | POST | /api/v1/warehouses | 倉庫を登録する | inv:write | ○ |

### 5.11 API 仕様（在庫の登録）

倉庫担当は、前回の処理が完了してから棚卸結果を通知する。対象外のデータは一覧に表示しない。システムは、金額が 10 万円を超える場合は廃棄予定を確認し、結果を記録する。外部への送信は承認済みの接続先に限る。

要求の例：

```http
POST /api/v1/stocks HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "productCode": "INV-000100",
  "locationCode": "INV-000100",
  "qty": 3,
  "allocatedQty": 4,
  "updatedAt": "2026-12-01T10:10"
}
```

応答の例：

```json
{
  "stockId": "INV-2026-000123",
  "version": 1,
  "status": "入荷予定",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 5.12 テーブル定義（DDL）

```sql
-- 倉庫
CREATE TABLE inv.warehouse (
  warehouse_code varchar(40) NOT NULL, -- 倉庫コード
  warehouse_name varchar(40), -- 倉庫名
  address varchar(40), -- 所在地
  temperature_control boolean, -- 温度管理
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (warehouse_code)
);

-- ロケーション
CREATE TABLE inv.location (
  location_code varchar(40) NOT NULL, -- ロケーションコード
  warehouse_code varchar(40), -- 倉庫コード
  zone varchar(40), -- 区画
  level integer, -- 段
  capacity integer, -- 容量
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_code)
);

-- 在庫
CREATE TABLE inv.stock (
  stock_id varchar(40) NOT NULL, -- 在庫ID
  product_code varchar(40), -- 商品コード
  location_code varchar(40), -- ロケーションコード
  qty integer, -- 数量
  allocated_qty integer, -- 引当数
  updated_at timestamptz, -- 更新日時
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (stock_id)
);

CREATE INDEX ix_stock_updated ON inv.stock (updated_at DESC);
```

### 5.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| INV-E001 | 在庫が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| INV-E002 | 在庫は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| INV-E003 | この状態の在庫は変更できません | 状態が「引当済み」以降 | 取消してから登録し直す |
| INV-E004 | 商品コードを入力してください | 必須項目が空 | 入力する |
| INV-E005 | 商品コードの形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| INV-E006 | WMSに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| INV-E007 | 権限がありません | inv:write の権限がない | 管理者に権限を依頼する |
| INV-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| INV-E009 | 入庫予定の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| INV-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 5.14 設計上の注意

倉庫担当は、承認ルートが確定した後に棚卸結果を登録する。在庫管理者は、障害の発生時は引当を登録する。システムは、金額が 30 万円を超える場合は廃棄予定を出力する。入力内容に誤りがある場合はエラーを表示する。

- 在庫の更新は楽観ロック（version 列）で競合を検出する
- WMSへの接続はタイムアウトを 5 秒とする
- 在庫の削除は論理削除とし、入庫予定から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

在庫管理者は、月末締めの前日までに廃棄予定を集計する。倉庫担当は、監査の求めがあった場合は棚卸結果を登録する。

## 6. 出荷・物流サブシステム（SHP）

### 6.1 概要

顧客は、承認ルートが確定した後に返品を照会する。顧客は、承認ルートが確定した後に出荷指示を連携する。出荷担当は、必要に応じて出荷予定を修正する。結果は操作ログに記録する。

顧客は、承認ルートが確定した後に配送料を連携する。配送業者は、月末締めの前日までに配送料を連携する。

- SHP-UC-01：出荷指示を作成する
- SHP-UC-02：ピッキングリストを出力する
- SHP-UC-03：梱包を記録する
- SHP-UC-04：送り状を発行する
- SHP-UC-05：配送状況を照会する
- SHP-UC-06：出荷を確定する（対象を拡大）
- SHP-UC-07：返品を受け付ける
- SHP-UC-08：配送料を計算する

### 6.2 ユースケース図

出荷担当は、年度末には返品を通知する。結果は操作ログに記録する。配送業者は、受付から 3 営業日以内に出荷指示を通知する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 出荷担当" }
  A1@{ shape: stadium, label: "👤 配送業者" }
  A2@{ shape: stadium, label: "👤 顧客" }
  subgraph SYS["出荷・物流サブシステム"]
    direction TB
    U0(["出荷指示を作成する"])
    U1(["ピッキングリストを出力する"])
    U2(["梱包を記録する"])
    U3(["送り状を発行する"])
    U4(["配送状況を照会する"])
    U5(["出荷を確定する"])
    U6(["返品を受け付ける"])
    U7(["配送料を計算する"])
  end
  X0[["«system» 配送連携ゲートウェイ"]]
  X1[["«system» 顧客ポータル"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 6.3 ドメインモデル（クラス図）

出荷担当は、承認ルートが確定した後に出荷指示を承認する。処理は 1 トランザクションで行う。出荷担当は、必要に応じて送り状を集計する。

```mermaid
classDiagram
  direction LR
  namespace ShippingDomain {
    class 出荷指示 {
      <<AggregateRoot>>
      +String 出荷指示番号
      -String 受注番号
      -Date 出荷予定日
      -String 配送先コード
      -String 状態
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 ShipOrderStatus) void
    }
    class 出荷明細 {
      <<Entity>>
      +String 出荷指示番号
      +int 行番号
      -String 商品コード
      -int 数量
      +検証() bool
      +変更() void
    }
    class 梱包 {
      <<Entity>>
      +String 梱包番号
      -String 出荷指示番号
      -Decimal 重量
      -String サイズ区分
      +検証() bool
      +変更() void
    }
    class 送り状 {
      <<Entity>>
      +String 送り状番号
      -String 梱包番号
      -String 配送業者コード
      -DateTime 発行日時
      +検証() bool
      +複製() void
    }
    class 配送先 {
      <<Entity>>
      +String 配送先コード
      -String 顧客コード
      -String 住所
      -String 電話番号
      +検証() bool
      +照合() void
    }
    class 配送業者 {
      <<Entity>>
      +String 配送業者コード
      -String 名称
      -bool API接続
      +検証() bool
      +変更() void
    }
    class ShipOrderStatus {
      <<enumeration>>
      指示待ち
      ピッキング中
      梱包中
      出荷待ち
      配送中
      配達済み
      返品
    }
  }
  namespace ShippingApplication {
    class ShippingController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class ShippingService {
      <<service>>
      -ShipOrderRepository repo
      -EventPublisher publisher
      +register(cmd) ShipOrderId
      +approve(id) void
      +cancel(id, reason) void
    }
    class ShipOrderRepository {
      <<interface>>
      +findById(id) ShipOrder
      +save(e ShipOrder) void
      +search(cond) List
    }
    class PgShipOrderRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  ShippingController --> ShippingService : 委譲
  ShippingService --> ShipOrderRepository
  ShippingService --> EventPublisher
  ShipOrderRepository <|.. PgShipOrderRepository
  ShippingService ..> 出荷指示 : 生成・更新
  出荷指示 --> ShipOrderStatus
  出荷指示 "1" *-- "1..*" 出荷明細 : 含む
  出荷指示 "1" --> "0..*" 梱包 : 梱包
  梱包 "1" --> "1" 送り状 : 対応
  配送先 "1" --> "0..*" 出荷指示 : 届け先
  配送業者 "1" --> "0..*" 送り状 : 発行
  note for ShippingService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 6.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["shiporder1 : 出荷指示"] {
    出荷指示番号 = SHP-000100
    受注番号 = SHP-000100
    出荷予定日 = 2026-12-01
    配送先コード = SHP-000100
    状態 = 指示待ち
  }
  class o1["shipline2 : 出荷明細"] {
    出荷指示番号 = SHP-000111
    行番号 = 11
    商品コード = SHP-000111
    数量 = 10
  }
  class o2["package3 : 梱包"] {
    梱包番号 = SHP-000122
    出荷指示番号 = SHP-000122
    重量 = 21,400.00
    サイズ区分 = サイズ区分3
  }
  class o3["waybill4 : 送り状"] {
    送り状番号 = SHP-000133
    梱包番号 = SHP-000133
    配送業者コード = SHP-000133
    発行日時 = 2026-12-04T10:13
  }
  o0 --> o1 : 含む
  o0 --> o2 : 梱包
  o2 --> o3 : 対応
  note for o0 "出荷・物流の典型的な 1 件（2026-12-07 時点）"
```

### 6.4 主要な処理の流れ（シーケンス図）

#### 6.4.1 ピッキングリストを出力する

システムは、前回の処理が完了してから配送料を確認する。配送業者は、障害の発生時は出荷指示を登録する。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 出荷担当
    participant W as 出荷指示詳細画面
  end
  box rgb(245, 245, 245) 出荷・物流
    participant C as ShippingController
    participant S as ShippingService
    participant R as ShipOrderRepository
  end
  participant D as 出荷・物流DB
  participant Q as イベント基盤
  participant X as 配送連携ゲートウェイ
  U->>W: ピッキングリストを出力する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/shipments
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(出荷指示番号)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 出荷明細ごと
      S->>S: 金額・数量を計算
    end
    S->>X: 送り状を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: ShipOrderCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 出荷指示番号
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 出荷指示番号 を受け取り詳細画面へ移る
  Note right of Q: 購読先は 購買・調達
```

#### 6.4.2 承認・取消

システムは、障害の発生時は出荷指示を検証する。システムは、受付から 3 営業日以内に配送料を出力する。

```mermaid
sequenceDiagram
  actor A as 顧客
  participant W as 承認画面
  participant S as ShippingService
  participant WF as 承認ワークフロー
  participant D as 出荷・物流DB
  participant N as 通知基盤
  A->>W: 承認待ちの出荷指示を開く
  W->>S: GET ShipOrder
  S->>D: SELECT 出荷指示
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「出荷待ち」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「返品」に更新
    S-)N: ShipOrderCancelled
  end
  Note over A,N: 承認の履歴は出荷・物流DB の監査ログに残す
```

#### 6.4.3 外部との連携

出荷担当は、年度末には梱包を保管する。対象外のデータは一覧に表示しない。システムは、金額が 10 万円を超える場合は出荷指示を通知する。結果は操作ログに記録する。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as ShippingService
  participant G as 外部接続ゲートウェイ
  participant X as 配送連携ゲートウェイ
  participant Y0 as 顧客ポータル
  participant L as 監査ログ
  B->>S: 夜間の出荷指示連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 出荷指示を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（顧客ポータル）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは出荷指示の業務データだけ。認証情報はゲートウェイで付与する
```

#### 6.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：出荷担当"))
  W["：出荷指示詳細画面"]
  C["：ShippingController"]
  S["：ShippingService"]
  R["：ShipOrderRepository"]
  D[("：出荷・物流DB")]
  X[["：配送連携ゲートウェイ"]]
  Q>"：イベント基盤"]
  U -- "1: ピッキングリストを出力する" --> W
  W -- "2: POST /shipments" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 6.5 状態遷移（状態マシン図）

システムは、毎営業日の 18 時までに配送状況を保管する。出荷担当は、前回の処理が完了してから梱包を検証する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
stateDiagram-v2
  state "指示待ち" as st0
  state "ピッキング中" as st1
  state "梱包中" as st2
  state "配達済み" as st5
  state "返品" as st6
  [*] --> st0
  st0 --> st1 : 提出
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "出荷待ち" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 確定
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "配送中" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    ピッキング中の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 6.6 業務の流れ（アクティビティ図）

顧客は、前回の処理が完了してから出荷予定を検証する。この処理は画面から行う。配送業者は、毎営業日の 18 時までに出荷指示を連携する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["出荷係"]
    direction TB
    a1["出荷指示を作成する"]
    a2{"出荷指示に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["梱包係"]
    direction TB
    a4["ピッキングリストを出力する"]
    f1@{ shape: fork }
    a5["梱包を記録する"]
    a6["送り状を発行する"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["配送業者"]
    direction TB
    a8["配送状況を照会する"]
    a9["出荷を確定する"]
    a10[/"梱包を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 6.7 コンポーネント構成

```mermaid
C4Component
  title 出荷・物流のコンポーネント構成
  Container(web, "出荷指示画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "出荷・物流 API") {
    Component(ctl, "ShippingController", "axum", "HTTP を受け付ける")
    Component(svc, "ShippingService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "出荷指示・出荷明細・梱包・送り状・配送先・配送業者")
    Component(repo, "ShipOrderRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "出荷・物流DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "配送連携ゲートウェイ")
  System_Ext(x1, "顧客ポータル")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 6.8 データモデル（ER 図）

システムは、受付から 3 営業日以内に梱包を通知する。同時に複数の利用者が操作しても整合性を保つ。顧客は、受付から 3 営業日以内に送り状を承認する。

```mermaid
erDiagram
  出荷指示 ||--|{ 出荷明細 : 含む
  出荷指示 ||--o{ 梱包 : 梱包
  梱包 ||--|| 送り状 : 対応
  配送先 ||--o{ 出荷指示 : 届け先
  配送業者 ||--o{ 送り状 : 発行
  出荷指示 {
    string 出荷指示番号 PK "主キー"
    string 受注番号 FK
    date 出荷予定日
    string 配送先コード FK
    string 状態
  }
  出荷明細 {
    string 出荷指示番号 PK, FK "主キー"
    int 行番号 PK "主キー"
    string 商品コード FK
    int 数量
  }
  梱包 {
    string 梱包番号 PK "主キー"
    string 出荷指示番号 FK
    decimal 重量
    string サイズ区分
  }
  送り状 {
    string 送り状番号 PK "主キー"
    string 梱包番号 FK
    string 配送業者コード FK
    datetime 発行日時
  }
  配送先 {
    string 配送先コード PK "主キー"
    string 顧客コード FK
    string 住所
    string 電話番号
  }
  配送業者 {
    string 配送業者コード PK "主キー"
    string 名称
    boolean API接続
  }
```

#### 6.8.1 エンティティ定義

##### 出荷指示（ShipOrder）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 出荷指示番号 | string | 40 | ○ | PK | 出荷指示を一意に識別する |
| 2 | 受注番号 | string | 40 | ○ | FK | 受注への参照 |
| 3 | 出荷予定日 | date | - |  |  | 日付（JST） |
| 4 | 配送先コード | string | 40 |  | FK | 配送先への参照 |
| 5 | 状態 | string | 40 |  |  | 指示待ち・ピッキング中・梱包中・出荷待ち など |

##### 出荷明細（ShipLine）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 出荷指示番号 | string | 40 | ○ | PK, FK | 出荷指示への参照 |
| 2 | 行番号 | int | 9 | ○ | PK | 出荷明細を一意に識別する |
| 3 | 商品コード | string | 40 |  | FK | 商品への参照 |
| 4 | 数量 | int | 9 |  |  | 0 以上の整数 |

##### 梱包（Package）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 梱包番号 | string | 40 | ○ | PK | 梱包を一意に識別する |
| 2 | 出荷指示番号 | string | 40 | ○ | FK | 出荷指示への参照 |
| 3 | 重量 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 4 | サイズ区分 | string | 40 |  |  | サイズ区分 |

##### 送り状（Waybill）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 送り状番号 | string | 40 | ○ | PK | 送り状を一意に識別する |
| 2 | 梱包番号 | string | 40 | ○ | FK | 梱包への参照 |
| 3 | 配送業者コード | string | 40 |  | FK | 配送業者への参照 |
| 4 | 発行日時 | datetime | - |  |  | 日時（JST、秒まで） |

##### 配送先（Destination）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 配送先コード | string | 40 | ○ | PK | 配送先を一意に識別する |
| 2 | 顧客コード | string | 40 | ○ | FK | 顧客への参照 |
| 3 | 住所 | string | 40 |  |  | 住所 |
| 4 | 電話番号 | string | 40 |  |  | 電話番号 |

##### 配送業者（Carrier）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 配送業者コード | string | 40 | ○ | PK | 配送業者を一意に識別する |
| 2 | 名称 | string | 40 | ○ |  | 名称 |
| 3 | API接続 | boolean | - |  |  | はい／いいえ |

### 6.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| SHP-S01 | 出荷指示一覧 | 出荷指示を条件で検索し、一覧で表示する | 出荷担当 |
| SHP-S02 | 出荷指示詳細 | 出荷指示の登録・変更・削除を行う | 配送業者 |
| SHP-S03 | 出荷明細一覧 | 出荷明細を条件で検索し、一覧で表示する | 配送業者 |
| SHP-S04 | 出荷明細詳細 | 出荷明細の登録・変更・削除を行う。配送業者ごとの締め時刻を表示する | 顧客 |
| SHP-S05 | 梱包一覧 | 梱包を条件で検索し、一覧で表示する | 顧客 |
| SHP-S06 | 梱包詳細 | 梱包の登録・変更・削除を行う | 出荷担当 |
| SHP-S07 | 送り状一覧 | 送り状を条件で検索し、一覧で表示する | 出荷担当 |
| SHP-S08 | 送り状詳細 | 送り状の登録・変更・削除を行う | 配送業者 |

### 6.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/shipments | 出荷指示を検索する | shp:read | － |
| 2 | POST | /api/v1/shipments | 出荷指示を登録する | shp:write | ○ |
| 3 | GET | /api/v1/shipments/{id} | 出荷指示を取得する | shp:read | － |
| 4 | PUT | /api/v1/shipments/{id} | 出荷指示を変更する | shp:write | ○ |
| 5 | DELETE | /api/v1/shipments/{id} | 出荷指示を削除する（論理削除） | shp:write | ○ |
| 6 | POST | /api/v1/shipments/{id}/approve | 出荷指示を承認する | shp:approve | ○ |
| 7 | POST | /api/v1/shipments/{id}/cancel | 出荷指示を取り消す | shp:write | ○ |
| 8 | GET | /api/v1/shipments/{id}/history | 変更履歴を取得する | shp:read | － |
| 9 | GET | /api/v1/ship-lines | 出荷明細を検索する | shp:read | － |
| 10 | POST | /api/v1/ship-lines | 出荷明細を登録する | shp:write | ○ |

### 6.11 API 仕様（出荷指示の登録）

システムは、金額が 10 万円を超える場合は配送料を登録する。出荷担当は、監査の求めがあった場合は梱包を差し戻す。

要求の例：

```http
POST /api/v1/shipments HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "orderNo": "SHP-000100",
  "shippingPlannedDate": "2026-12-01",
  "destinationCode": "SHP-000100",
  "status": "指示待ち"
}
```

応答の例：

```json
{
  "shipOrderId": "SHP-2026-000123",
  "version": 1,
  "status": "指示待ち",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 6.12 テーブル定義（DDL）

```sql
-- 出荷指示
CREATE TABLE shp.ship_order (
  ship_order_no varchar(40) NOT NULL, -- 出荷指示番号
  order_no varchar(40), -- 受注番号
  shipping_planned_date date, -- 出荷予定日
  destination_code varchar(40), -- 配送先コード
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ship_order_no)
);

-- 出荷明細
CREATE TABLE shp.ship_line (
  ship_order_no varchar(40) NOT NULL, -- 出荷指示番号
  line_no integer NOT NULL, -- 行番号
  product_code varchar(40), -- 商品コード
  qty integer, -- 数量
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ship_order_no, line_no)
);

-- 梱包
CREATE TABLE shp.package (
  package_no varchar(40) NOT NULL, -- 梱包番号
  ship_order_no varchar(40), -- 出荷指示番号
  weight numeric(15,2), -- 重量
  size_type varchar(40), -- サイズ区分
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (package_no)
);

CREATE INDEX ix_ship_order_updated ON shp.ship_order (updated_at DESC);
```

### 6.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| SHP-E001 | 出荷指示が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| SHP-E002 | 出荷指示は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| SHP-E003 | この状態の出荷指示は変更できません | 状態が「出荷待ち」以降 | 取消してから登録し直す |
| SHP-E004 | 受注番号を入力してください | 必須項目が空 | 入力する |
| SHP-E005 | 受注番号の形式が正しくありません | 桁数・文字種の誤り（第 2.0 版で見直し） | 形式を確認する |
| SHP-E006 | 配送連携ゲートウェイに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| SHP-E007 | 権限がありません | shp:write の権限がない | 管理者に権限を依頼する |
| SHP-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| SHP-E009 | 送り状の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| SHP-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 6.14 設計上の注意

システムは、金額が 10 万円を超える場合は返品を検証する。出荷担当は、月末締めの前日までに配送料を集計する。処理は 1 トランザクションで行う。システムは、障害の発生時は出荷指示を差し戻す。同時に複数の利用者が操作しても整合性を保つ。

- 出荷指示の更新は楽観ロック（version 列）で競合を検出する
- 配送連携ゲートウェイへの接続はタイムアウトを 5 秒とする
- 出荷指示の削除は論理削除とし、送り状から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

システムは、毎営業日の 18 時までに送り状を検証する。結果は操作ログに記録する。配送業者は、年度末には配送料を照会する。

【第 2.0 版で追記】配送業者は、配送状況の変更履歴を 7 年間保管する。

## 7. 購買・調達サブシステム（PUR）

### 7.1 概要

購買担当は、受付から 3 営業日以内に見積回答を検証する。対象外のデータは一覧に表示しない。承認者は、必要に応じて検品結果を出力する。購買担当は、年度末には見積回答を連携する。同時に複数の利用者が操作しても整合性を保つ。

承認者は、年度末には購買依頼を登録する。処理は 1 トランザクションで行う。仕入先は、年度末には見積回答を登録する。処理結果は通知基盤から利用者へ知らせる。

- PUR-UC-01：購買依頼を登録する
- PUR-UC-02：発注を作成する
- PUR-UC-03：発注を承認する
- PUR-UC-04：入荷を照合する
- PUR-UC-05：仕入先を評価する
- PUR-UC-06：発注を取り消す
- PUR-UC-07：支払予定を確認する
- PUR-UC-08：発注を一括承認する

### 7.2 ユースケース図

承認者は、年度末には購買依頼を修正する。この処理は画面から行う。承認者は、年度末には購買依頼を確認する。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 購買担当" }
  A1@{ shape: stadium, label: "👤 仕入先" }
  A2@{ shape: stadium, label: "👤 承認者" }
  subgraph SYS["購買・調達サブシステム"]
    direction TB
    U0(["購買依頼を登録する"])
    U1(["発注を作成する"])
    U2(["発注を承認する"])
    U3(["入荷を照合する"])
    U4(["仕入先を評価する"])
    U5(["発注を取り消す"])
    U6(["支払予定を確認する"])
    U7(["発注を一括承認する"])
  end
  X0[["«system» 仕入先EDI"]]
  X1[["«system» 電子契約サービス"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 7.3 ドメインモデル（クラス図）

購買担当は、金額が 10 万円を超える場合は単価契約を出力する。入力内容に誤りがある場合はエラーを表示する。購買担当は、障害の発生時は発注書を通知する。

```mermaid
classDiagram
  direction LR
  namespace PurchaseDomain {
    class 仕入先 {
      <<Entity>>
      +String 仕入先コード
      -String 仕入先名
      -String 評価ランク
      -Date 取引開始日
      +検証() bool
      +集計() void
    }
    class 購買依頼 {
      <<Entity>>
      +String 依頼番号
      -String 依頼部門
      -Date 依頼日
      -String 状態
      +検証() bool
      +照合() void
    }
    class 発注 {
      <<AggregateRoot>>
      +String 発注番号
      -String 仕入先コード
      -String 依頼番号
      -Date 発注日
      -Date 納期
      -Decimal 合計金額
      -String 状態
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 PurchaseOrderStatus) void
    }
    class 発注明細 {
      <<Entity>>
      +String 発注番号
      +int 行番号
      -String 商品コード
      -int 数量
      -Decimal 単価
      +検証() bool
      +複製() void
    }
    class 入荷 {
      <<Entity>>
      +String 入荷番号
      -String 発注番号
      -Date 入荷日
      -String 検品結果
      +検証() bool
      +集計() void
    }
    class 仕入先評価 {
      <<Entity>>
      +String 評価ID
      -String 仕入先コード
      -Date 評価日
      -int 品質
      -int 納期遵守
      -int 価格
      +検証() bool
      +照合() void
    }
    class PurchaseOrderStatus {
      <<enumeration>>
      依頼中
      見積中
      発注準備
      承認待ち
      発注済み
      入荷済み
      取消
    }
  }
  namespace PurchaseApplication {
    class PurchaseController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class PurchaseService {
      <<service>>
      -PurchaseOrderRepository repo
      -EventPublisher publisher
      +register(cmd) PurchaseOrderId
      +approve(id) void
      +cancel(id, reason) void
    }
    class PurchaseOrderRepository {
      <<interface>>
      +findById(id) PurchaseOrder
      +save(e PurchaseOrder) void
      +search(cond) List
    }
    class PgPurchaseOrderRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  PurchaseController --> PurchaseService : 委譲
  PurchaseService --> PurchaseOrderRepository
  PurchaseService --> EventPublisher
  PurchaseOrderRepository <|.. PgPurchaseOrderRepository
  PurchaseService ..> 発注 : 生成・更新
  発注 --> PurchaseOrderStatus
  仕入先 "1" --> "0..*" 発注 : 受注
  購買依頼 "1" --> "0..*" 発注 : 発注化
  発注 "1" *-- "1..*" 発注明細 : 含む
  発注 "1" --> "0..*" 入荷 : 入荷
  仕入先 "1" --> "0..*" 仕入先評価 : 評価
  note for PurchaseService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 7.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["supplier1 : 仕入先"] {
    仕入先コード = PUR-000100
    仕入先名 = 仕入先名1
    評価ランク = 評価ランク1
    取引開始日 = 2026-12-01
  }
  class o1["requisition2 : 購買依頼"] {
    依頼番号 = PUR-000111
    依頼部門 = 依頼部門2
    依頼日 = 2026-12-02
    状態 = 見積中
  }
  class o2["purchaseorder3 : 発注"] {
    発注番号 = PUR-000122
    仕入先コード = PUR-000122
    依頼番号 = PUR-000122
    発注日 = 2026-12-03
    納期 = 2026-12-03
  }
  class o3["poline4 : 発注明細"] {
    発注番号 = PUR-000133
    行番号 = 5
    商品コード = PUR-000133
    数量 = 4
    単価 = 25,700.00
  }
  o0 --> o2 : 受注
  o1 --> o2 : 発注化
  o2 --> o3 : 含む
  note for o0 "購買・調達の典型的な 1 件（2026-12-07 時点）"
```

### 7.4 主要な処理の流れ（シーケンス図）

#### 7.4.1 発注を作成する

購買担当は、受付から 3 営業日以内に仕入先評価を集計する。システムは、監査の求めがあった場合は検品結果を承認する。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 購買担当
    participant W as 発注詳細画面
  end
  box rgb(245, 245, 245) 購買・調達
    participant C as PurchaseController
    participant S as PurchaseService
    participant R as PurchaseOrderRepository
  end
  participant D as 購買・調達DB
  participant Q as イベント基盤
  participant X as 仕入先EDI
  U->>W: 発注を作成する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/purchase-orders
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(発注番号)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 発注明細ごと
      S->>S: 金額・数量を計算
    end
    S->>X: 発注書を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: PurchaseOrderCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 発注番号
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 発注番号 を受け取り詳細画面へ移る
  Note right of Q: 購読先は 請求・入金
```

#### 7.4.2 承認・取消

システムは、金額が 10 万円を超える場合は仕入先評価を出力する。処理は 1 トランザクションで行う。システムは、必要に応じて購買依頼を通知する。結果は操作ログに記録する。

```mermaid
sequenceDiagram
  actor A as 承認者
  participant W as 承認画面
  participant S as PurchaseService
  participant WF as 承認ワークフロー
  participant D as 購買・調達DB
  participant N as 通知基盤
  A->>W: 承認待ちの発注を開く
  W->>S: GET PurchaseOrder
  S->>D: SELECT 発注
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「承認待ち」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「取消」に更新
    S-)N: PurchaseOrderCancelled
  end
  Note over A,N: 承認の履歴は購買・調達DB の監査ログに残す
```

#### 7.4.3 外部との連携

購買担当は、受付から 3 営業日以内に入荷予定を出力する。この処理は画面から行う。システムは、毎営業日の 18 時までに検品結果を確認する。処理結果は通知基盤から利用者へ知らせる。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as PurchaseService
  participant G as 外部接続ゲートウェイ
  participant X as 仕入先EDI
  participant Y0 as 電子契約サービス
  participant L as 監査ログ
  B->>S: 夜間の購買依頼連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 購買依頼を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（電子契約サービス）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは購買依頼の業務データだけ。認証情報はゲートウェイで付与する
```

#### 7.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：購買担当"))
  W["：発注詳細画面"]
  C["：PurchaseController"]
  S["：PurchaseService"]
  R["：PurchaseOrderRepository"]
  D[("：購買・調達DB")]
  X[["：仕入先EDI"]]
  Q>"：イベント基盤"]
  U -- "1: 発注を作成する" --> W
  W -- "2: POST /purchase-orders" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 7.5 状態遷移（状態マシン図）

システムは、前回の処理が完了してから検品結果を出力し、電子保存する。購買担当は、年度末には発注書を集計する。

```mermaid
stateDiagram-v2
  state "依頼中" as st0
  state "見積中" as st1
  state "発注準備" as st2
  state "入荷済み" as st5
  state "取消" as st6
  [*] --> st0
  st0 --> st1 : 受付
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "承認待ち" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 確定
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "発注済み" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    見積中の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 7.6 業務の流れ（アクティビティ図）

承認者は、必要に応じて購買依頼を出力する。結果は操作ログに記録する。承認者は、前回の処理が完了してから発注書を登録する。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["依頼部門"]
    direction TB
    a1["購買依頼を登録する"]
    a2{"購買依頼に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["購買部"]
    direction TB
    a4["発注を作成する"]
    f1@{ shape: fork }
    a5["発注を承認する"]
    a6["入荷を照合する"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["仕入先"]
    direction TB
    a8["仕入先を評価する"]
    a9["発注を取り消す"]
    a10[/"見積回答を記録"/]
  end
  note1>"10 件以上は一括承認できる"]
  a7 -.- note1
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 7.7 コンポーネント構成

```mermaid
C4Component
  title 購買・調達のコンポーネント構成
  Container(web, "発注画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "購買・調達 API") {
    Component(ctl, "PurchaseController", "axum", "HTTP を受け付ける")
    Component(svc, "PurchaseService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "仕入先・購買依頼・発注・発注明細・入荷・仕入先評価")
    Component(repo, "PurchaseOrderRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "購買・調達DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "仕入先EDI")
  System_Ext(x1, "電子契約サービス")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 7.8 データモデル（ER 図）

購買担当は、前回の処理が完了してから購買依頼を登録する。承認者は、承認ルートが確定した後に検品結果を確認する。

```mermaid
erDiagram
  仕入先 ||--o{ 発注 : 受注
  購買依頼 ||--o{ 発注 : 発注化
  発注 ||--|{ 発注明細 : 含む
  発注 ||--o{ 入荷 : 入荷
  仕入先 ||--o{ 仕入先評価 : 評価
  仕入先 {
    string 仕入先コード PK "主キー"
    string 仕入先名
    string 評価ランク
    date 取引開始日
  }
  購買依頼 {
    string 依頼番号 PK "主キー"
    string 依頼部門
    date 依頼日
    string 状態
  }
  発注 {
    string 発注番号 PK "主キー"
    string 仕入先コード FK
    string 依頼番号 FK
    date 発注日
    date 納期
    decimal 合計金額
    string 状態
  }
  発注明細 {
    string 発注番号 PK, FK "主キー"
    int 行番号 PK "主キー"
    string 商品コード FK
    int 数量
    decimal 単価
  }
  入荷 {
    string 入荷番号 PK "主キー"
    string 発注番号 FK
    date 入荷日
    string 検品結果
  }
  仕入先評価 {
    string 評価ID PK "主キー"
    string 仕入先コード FK
    date 評価日
    int 品質
    int 納期遵守
    int 価格
  }
```

#### 7.8.1 エンティティ定義

##### 仕入先（Supplier）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 仕入先コード | string | 40 | ○ | PK | 仕入先を一意に識別する |
| 2 | 仕入先名 | string | 40 | ○ |  | 仕入先名 |
| 3 | 評価ランク | string | 40 |  |  | 評価ランク |
| 4 | 取引開始日 | date | - |  |  | 日付（JST） |

##### 購買依頼（Requisition）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 依頼番号 | string | 40 | ○ | PK | 購買依頼を一意に識別する |
| 2 | 依頼部門 | string | 40 | ○ |  | 依頼部門 |
| 3 | 依頼日 | date | - |  |  | 日付（JST） |
| 4 | 状態 | string | 40 |  |  | 依頼中・見積中・発注準備・承認待ち など（第 2.0 版で見直し） |

##### 発注（PurchaseOrder）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 発注番号 | string | 40 | ○ | PK | 発注を一意に識別する |
| 2 | 仕入先コード | string | 40 | ○ | FK | 仕入先への参照 |
| 3 | 依頼番号 | string | 40 |  | FK | 依頼への参照 |
| 4 | 発注日 | date | - |  |  | 日付（JST） |
| 5 | 納期 | date | - |  |  | 日付（JST） |
| 6 | 合計金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 7 | 状態 | string | 40 |  |  | 依頼中・見積中・発注準備・承認待ち など |

##### 発注明細（PoLine）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 発注番号 | string | 40 | ○ | PK, FK | 発注への参照 |
| 2 | 行番号 | int | 9 | ○ | PK | 発注明細を一意に識別する |
| 3 | 商品コード | string | 40 |  | FK | 商品への参照 |
| 4 | 数量 | int | 9 |  |  | 0 以上の整数 |
| 5 | 単価 | decimal | 15,2 |  |  | 金額・数量（税抜） |

##### 入荷（Receipt）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 入荷番号 | string | 40 | ○ | PK | 入荷を一意に識別する |
| 2 | 発注番号 | string | 40 | ○ | FK | 発注への参照 |
| 3 | 入荷日 | date | - |  |  | 日付（JST） |
| 4 | 検品結果 | string | 40 |  |  | 検品結果 |

##### 仕入先評価（Rating）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 評価ID | string | 40 | ○ | PK | 仕入先評価を一意に識別する |
| 2 | 仕入先コード | string | 40 | ○ | FK | 仕入先への参照 |
| 3 | 評価日 | date | - |  |  | 日付（JST） |
| 4 | 品質 | int | 9 |  |  | 0 以上の整数 |
| 5 | 納期遵守 | int | 9 |  |  | 0 以上の整数 |
| 6 | 価格 | int | 9 |  |  | 0 以上の整数 |

### 7.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| PUR-S01 | 仕入先一覧（第 2.0 版で見直し） | 仕入先を条件で検索し、一覧で表示する | 購買担当 |
| PUR-S02 | 仕入先詳細 | 仕入先の登録・変更・削除を行う | 仕入先 |
| PUR-S03 | 購買依頼一覧 | 購買依頼を条件で検索し、一覧で表示する | 仕入先 |
| PUR-S04 | 購買依頼詳細 | 購買依頼の登録・変更・削除を行う | 承認者 |
| PUR-S05 | 発注一覧 | 発注を条件で検索し、一覧で表示する | 承認者 |
| PUR-S06 | 発注詳細 | 発注の登録・変更・削除を行う | 購買担当 |
| PUR-S07 | 発注明細一覧 | 発注明細を条件で検索し、一覧で表示する | 購買担当 |
| PUR-S08 | 発注明細詳細 | 発注明細の登録・変更・削除を行う | 仕入先 |

### 7.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/purchase-orders | 発注を検索する | pur:read | － |
| 2 | POST | /api/v1/purchase-orders | 発注を登録する | pur:write | ○ |
| 3 | GET | /api/v1/purchase-orders/{id} | 発注を取得する | pur:read | － |
| 4 | PUT | /api/v1/purchase-orders/{id} | 発注を変更する | pur:write | ○ |
| 5 | DELETE | /api/v1/purchase-orders/{id} | 発注を削除する（論理削除） | pur:write | ○ |
| 6 | POST | /api/v1/purchase-orders/{id}/approve | 発注を承認する | pur:approve | ○ |
| 7 | POST | /api/v1/purchase-orders/approve-bulk | 発注を一括承認する（最大 100 件） | pur:approve | ○ |
| 8 | POST | /api/v1/purchase-orders/{id}/cancel | 発注を取り消す | pur:write | ○ |
| 9 | GET | /api/v1/purchase-orders/{id}/history | 変更履歴を取得する | pur:read | － |
| 10 | GET | /api/v1/suppliers | 仕入先を検索する | pur:read | － |
| 11 | POST | /api/v1/suppliers | 仕入先を登録する | pur:write | ○ |

### 7.11 API 仕様（発注の登録）

システムは、金額が 10 万円を超える場合は検品結果を登録する。承認者は、年度末には発注書を集計する。処理は 1 トランザクションで行う。

要求の例：

```http
POST /api/v1/purchase-orders HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "supplierCode": "PUR-000100",
  "requestNo": "PUR-000100",
  "poDate": "2026-12-01",
  "dueDate": "2026-12-01",
  "totalAmount": 12800.00,
  "status": "依頼中"
}
```

応答の例：

```json
{
  "purchaseOrderId": "PUR-2026-000123",
  "version": 1,
  "status": "依頼中",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 7.12 テーブル定義（DDL）

```sql
-- 仕入先
CREATE TABLE pur.supplier (
  supplier_code varchar(40) NOT NULL, -- 仕入先コード
  supplier_name varchar(40), -- 仕入先名
  rating_rank varchar(40), -- 評価ランク
  trade_start_date date, -- 取引開始日
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (supplier_code)
);

-- 購買依頼
CREATE TABLE pur.requisition (
  request_no varchar(40) NOT NULL, -- 依頼番号
  request_dept varchar(40), -- 依頼部門
  request_date date, -- 依頼日
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_no)
);

-- 発注
CREATE TABLE pur.purchase_order (
  po_no varchar(40) NOT NULL, -- 発注番号
  supplier_code varchar(40), -- 仕入先コード
  request_no varchar(40), -- 依頼番号
  po_date date, -- 発注日
  due_date date, -- 納期
  total_amount numeric(15,2), -- 合計金額
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (po_no)
);

CREATE INDEX ix_purchase_order_updated ON pur.purchase_order (updated_at DESC);
```

### 7.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| PUR-E001 | 発注が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| PUR-E002 | 発注は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| PUR-E003 | この状態の発注は変更できません | 状態が「承認待ち」以降 | 取消してから登録し直す |
| PUR-E004 | 仕入先コードを入力してください | 必須項目が空 | 入力する |
| PUR-E005 | 仕入先コードの形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| PUR-E006 | 仕入先EDIに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| PUR-E007 | 権限がありません | pur:write の権限がない | 管理者に権限を依頼する |
| PUR-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| PUR-E009 | 発注書の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| PUR-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 7.14 設計上の注意

システムは、受付から 3 営業日以内に検品結果を検証する。仕入先は、監査の求めがあった場合は単価契約を照会する。仕入先は、毎営業日の 18 時までに単価契約を照会する。対象外のデータは一覧に表示しない。

- 発注の更新は楽観ロック（version 列）で競合を検出する
- 仕入先EDIへの接続はタイムアウトを 5 秒とする
- 発注の削除は論理削除とし、発注書から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

購買担当は、必要に応じて購買依頼を保管する。入力内容に誤りがある場合はエラーを表示する。購買担当は、月末締めの前日までに単価契約を検証する。

## 8. 請求・入金サブシステム（BIL）

### 8.1 概要

顧客は、監査の求めがあった場合は督促状を検証する。システムは、監査の求めがあった場合は締め処理を照会する。経理担当は、金額が 30 万円を超える場合は請求書を登録する。

営業担当は、前回の処理が完了してから売掛残高を確認する。経理担当は、前回の処理が完了してから適格請求書を出力する。

- BIL-UC-01：請求書を発行する
- BIL-UC-02：請求を締める
- BIL-UC-03：入金を登録する
- BIL-UC-04：入金を消し込む
- BIL-UC-05：督促を行う
- BIL-UC-06：請求を訂正する
- BIL-UC-07：売掛残高を照会する
- BIL-UC-08：適格請求書を保存する

### 8.2 ユースケース図

経理担当は、月末締めの前日までに入金を照会する。この処理は画面から行う。営業担当は、必要に応じて適格請求書を登録する。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 経理担当" }
  A1@{ shape: stadium, label: "👤 顧客" }
  A2@{ shape: stadium, label: "👤 営業担当" }
  subgraph SYS["請求・入金サブシステム"]
    direction TB
    U0(["請求書を発行する"])
    U1(["請求を締める"])
    U2(["入金を登録する"])
    U3(["入金を消し込む"])
    U4(["督促を行う"])
    U5(["請求を訂正する"])
    U6(["売掛残高を照会する"])
    U7(["適格請求書を保存する"])
  end
  X0[["«system» 銀行API"]]
  X1[["«system» 電子帳票サービス"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 8.3 ドメインモデル（クラス図）

経理担当は、監査の求めがあった場合は売掛残高を承認する。この処理は画面から行う。営業担当は、前回の処理が完了してから督促状を登録する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
classDiagram
  direction LR
  namespace BillingDomain {
    class 請求 {
      <<AggregateRoot>>
      +String 請求番号
      -String 顧客コード
      -String 登録番号
      -Date 締め日
      -Decimal 請求金額
      -Decimal 消費税額
      -String 状態
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 InvoiceStatus) void
    }
    class 請求明細 {
      <<Entity>>
      +String 請求番号
      +int 行番号
      -String 出荷指示番号
      -Decimal 金額
      -Decimal 税率
      +検証() bool
      +照合() void
    }
    class 入金 {
      <<Entity>>
      +String 入金番号
      -String 顧客コード
      -Date 入金日
      -Decimal 入金額
      -String 入金方法
      +検証() bool
      +照合() void
    }
    class 消込 {
      <<Entity>>
      +String 消込番号
      -String 請求番号
      -String 入金番号
      -Decimal 消込額
      -DateTime 消込日時
      +検証() bool
      +変更() void
    }
    class 督促 {
      <<Entity>>
      +String 督促番号
      -String 請求番号
      -Date 督促日
      -int 段階
      +検証() bool
      +変更() void
    }
    class 売掛残高 {
      <<Entity>>
      +String 顧客コード
      +String 年月
      -Decimal 残高
      -DateTime 更新日時
      +検証() bool
      +複製() void
    }
    class InvoiceStatus {
      <<enumeration>>
      未締め
      締め済み
      発行済み
      一部入金
      入金済み
      督促中
      貸倒れ
    }
  }
  namespace BillingApplication {
    class BillingController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class BillingService {
      <<service>>
      -InvoiceRepository repo
      -EventPublisher publisher
      +register(cmd) InvoiceId
      +approve(id) void
      +cancel(id, reason) void
    }
    class InvoiceRepository {
      <<interface>>
      +findById(id) Invoice
      +save(e Invoice) void
      +search(cond) List
    }
    class PgInvoiceRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  BillingController --> BillingService : 委譲
  BillingService --> InvoiceRepository
  BillingService --> EventPublisher
  InvoiceRepository <|.. PgInvoiceRepository
  BillingService ..> 請求 : 生成・更新
  請求 --> InvoiceStatus
  請求 "1" *-- "1..*" 請求明細 : 含む
  請求 "1" --> "0..*" 消込 : 消込
  入金 "1" --> "0..*" 消込 : 充当
  請求 "1" --> "0..*" 督促 : 督促
  売掛残高 "1" --> "0..*" 請求 : 集計
  note for BillingService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 8.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["invoice1 : 請求"] {
    請求番号 = BIL-000100
    顧客コード = BIL-000100
    登録番号 = 登録番号1
    締め日 = 2026-12-01
    請求金額 = 12,800.00
  }
  class o1["invoiceline2 : 請求明細"] {
    請求番号 = BIL-000111
    行番号 = 11
    出荷指示番号 = BIL-000111
    金額 = 17,100.00
    税率 = 17,100.00
  }
  class o2["payment3 : 入金"] {
    入金番号 = BIL-000122
    顧客コード = BIL-000122
    入金日 = 2026-12-03
    入金額 = 21,400.00
    入金方法 = 入金方法3
  }
  class o3["matching4 : 消込"] {
    消込番号 = BIL-000133
    請求番号 = BIL-000133
    入金番号 = BIL-000133
    消込額 = 25,700.00
    消込日時 = 2026-12-04T10:13
  }
  o0 --> o1 : 含む
  o0 --> o3 : 消込
  o2 --> o3 : 充当
  note for o0 "請求・入金の典型的な 1 件（2026-12-07 時点）"
```

### 8.4 主要な処理の流れ（シーケンス図）

#### 8.4.1 請求を締める

経理担当は、年度末には督促状を通知する。経理担当は、受付から 3 営業日以内に売掛残高を承認する。処理は 1 トランザクションで行う。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 経理担当
    participant W as 請求詳細画面
  end
  box rgb(245, 245, 245) 請求・入金
    participant C as BillingController
    participant S as BillingService
    participant R as InvoiceRepository
  end
  participant D as 請求・入金DB
  participant Q as イベント基盤
  participant X as 銀行API
  U->>W: 請求を締める
  W->>W: 入力チェック
  W->>+C: POST /api/v1/invoices
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(請求番号)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 請求明細ごと
      S->>S: 金額・数量を計算
    end
    S->>X: 入金を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: InvoiceCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 請求番号
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 請求番号 を受け取り詳細画面へ移る
  Note right of Q: 購読先は 会計・仕訳
```

#### 8.4.2 承認・取消

顧客は、毎営業日の 18 時までに消込を修正する。同時に複数の利用者が操作しても整合性を保つ。経理担当は、監査の求めがあった場合は消込を集計する。処理結果は通知基盤から利用者へ知らせる。

```mermaid
sequenceDiagram
  actor A as 営業担当
  participant W as 承認画面
  participant S as BillingService
  participant WF as 承認ワークフロー
  participant D as 請求・入金DB
  participant N as 通知基盤
  A->>W: 承認待ちの請求を開く
  W->>S: GET Invoice
  S->>D: SELECT 請求
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「一部入金」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「貸倒れ」に更新
    S-)N: InvoiceCancelled
  end
  Note over A,N: 承認の履歴は請求・入金DB の監査ログに残す
```

#### 8.4.3 外部との連携

営業担当は、金額が 10 万円を超える場合は適格請求書を登録する。システムは、受付から 3 営業日以内に締め処理を保管する。処理は 1 トランザクションで行う。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as BillingService
  participant G as 外部接続ゲートウェイ
  participant X as 銀行API
  participant Y0 as 電子帳票サービス
  participant L as 監査ログ
  B->>S: 夜間の請求書連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 請求書を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（電子帳票サービス）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは請求書の業務データだけ。認証情報はゲートウェイで付与する
```

#### 8.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：経理担当"))
  W["：請求詳細画面"]
  C["：BillingController"]
  S["：BillingService"]
  R["：InvoiceRepository"]
  D[("：請求・入金DB")]
  X[["：銀行API"]]
  Q>"：イベント基盤"]
  U -- "1: 請求を締める" --> W
  W -- "2: POST /invoices" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 8.5 状態遷移（状態マシン図）

顧客は、障害の発生時は売掛残高を出力する。対象外のデータは一覧に表示しない。経理担当は、必要に応じて請求書を集計する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
stateDiagram-v2
  state "未締め" as st0
  state "締め済み" as st1
  state "発行済み" as st2
  state "督促中" as st5
  state "貸倒れ" as st6
  [*] --> st0
  st0 --> st1 : 提出
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "一部入金" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 開始
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "入金済み" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    締め済みの間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 8.6 業務の流れ（アクティビティ図）

経理担当は、承認ルートが確定した後に請求書を出力する。顧客は、承認ルートが確定した後に消込を連携する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["営業部"]
    direction TB
    a1["請求書を発行する"]
    a2{"請求書に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["経理部"]
    direction TB
    a4["請求を締める"]
    f1@{ shape: fork }
    a5["入金を登録する"]
    a6["入金を消し込む"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["顧客"]
    direction TB
    a8["督促を行う"]
    a9["請求を訂正する"]
    a10[/"消込を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 8.7 コンポーネント構成

```mermaid
C4Component
  title 請求・入金のコンポーネント構成
  Container(web, "請求画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "請求・入金 API") {
    Component(ctl, "BillingController", "axum", "HTTP を受け付ける")
    Component(svc, "BillingService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "請求・請求明細・入金・消込・督促・売掛残高")
    Component(repo, "InvoiceRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "請求・入金DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "銀行API")
  System_Ext(x1, "電子帳票サービス")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 8.8 データモデル（ER 図）

顧客は、承認ルートが確定した後に入金を差し戻す。経理担当は、監査の求めがあった場合は消込を保管する。結果は操作ログに記録する。

```mermaid
erDiagram
  請求 ||--|{ 請求明細 : 含む
  請求 ||--o{ 消込 : 消込
  入金 ||--o{ 消込 : 充当
  請求 ||--o{ 督促 : 督促
  売掛残高 ||--o{ 請求 : 集計
  請求 {
    string 請求番号 PK "主キー"
    string 顧客コード FK
    string 登録番号
    date 締め日
    decimal 請求金額
    decimal 消費税額
    string 状態
  }
  請求明細 {
    string 請求番号 PK, FK "主キー"
    int 行番号 PK "主キー"
    string 出荷指示番号 FK
    decimal 金額
    decimal 税率
  }
  入金 {
    string 入金番号 PK "主キー"
    string 顧客コード FK
    date 入金日
    decimal 入金額
    string 入金方法
  }
  消込 {
    string 消込番号 PK "主キー"
    string 請求番号 FK
    string 入金番号 FK
    decimal 消込額
    datetime 消込日時
  }
  督促 {
    string 督促番号 PK "主キー"
    string 請求番号 FK
    date 督促日
    int 段階
  }
  売掛残高 {
    string 顧客コード PK, FK "主キー"
    string 年月 PK "主キー"
    decimal 残高
    datetime 更新日時
  }
```

#### 8.8.1 エンティティ定義

##### 請求（Invoice）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 請求番号 | string | 40 | ○ | PK | 請求を一意に識別する |
| 2 | 顧客コード | string | 40 | ○ | FK | 顧客への参照 |
| 3 | 登録番号 | string | 40 |  |  | 登録番号 |
| 4 | 締め日 | date | - |  |  | 日付（JST） |
| 5 | 請求金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 6 | 消費税額（第 2.0 版で見直し） | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 7 | 状態 | string | 40 |  |  | 未締め・締め済み・発行済み・一部入金 など |

##### 請求明細（InvoiceLine）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 請求番号 | string | 40 | ○ | PK, FK | 請求への参照 |
| 2 | 行番号 | int | 9 | ○ | PK | 請求明細を一意に識別する |
| 3 | 出荷指示番号 | string | 40 |  | FK | 出荷指示への参照 |
| 4 | 金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 5 | 税率 | decimal | 15,2 |  |  | 金額・数量（税抜） |

##### 入金（Payment）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 入金番号 | string | 40 | ○ | PK | 入金を一意に識別する |
| 2 | 顧客コード | string | 40 | ○ | FK | 顧客への参照 |
| 3 | 入金日 | date | - |  |  | 日付（JST） |
| 4 | 入金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 5 | 入金方法 | string | 40 |  |  | 入金方法 |

##### 消込（Matching）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 消込番号 | string | 40 | ○ | PK | 消込を一意に識別する |
| 2 | 請求番号 | string | 40 | ○ | FK | 請求への参照 |
| 3 | 入金番号 | string | 40 |  | FK | 入金への参照 |
| 4 | 消込額 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 5 | 消込日時 | datetime | - |  |  | 日時（JST、秒まで） |

##### 督促（Dunning）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 督促番号 | string | 40 | ○ | PK | 督促を一意に識別する |
| 2 | 請求番号 | string | 40 | ○ | FK | 請求への参照 |
| 3 | 督促日 | date | - |  |  | 日付（JST） |
| 4 | 段階 | int | 9 |  |  | 0 以上の整数 |

##### 売掛残高（Receivable）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 顧客コード | string | 40 | ○ | PK, FK | 顧客への参照 |
| 2 | 年月 | string | 40 | ○ | PK | 売掛残高を一意に識別する |
| 3 | 残高 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 4 | 更新日時 | datetime | - |  |  | 日時（JST、秒まで） |

### 8.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| BIL-S01 | 請求一覧 | 請求を条件で検索し、一覧で表示する | 経理担当 |
| BIL-S02 | 請求詳細 | 請求の登録・変更・削除を行う | 顧客 |
| BIL-S03 | 請求明細一覧 | 請求明細を条件で検索し、一覧で表示する | 顧客 |
| BIL-S04 | 請求明細詳細 | 請求明細の登録・変更・削除を行う | 営業担当 |
| BIL-S05 | 入金一覧 | 入金を条件で検索し、一覧で表示する | 営業担当 |
| BIL-S06 | 入金詳細 | 入金の登録・変更・削除を行う | 経理担当 |
| BIL-S07 | 消込一覧 | 消込を条件で検索し、一覧で表示する | 経理担当 |
| BIL-S08 | 消込詳細 | 消込の登録・変更・削除を行う | 顧客 |

### 8.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/invoices | 請求を検索する | bil:read | － |
| 2 | POST | /api/v1/invoices | 請求を登録する | bil:write | ○ |
| 3 | GET | /api/v1/invoices/{id} | 請求を取得する | bil:read | － |
| 4 | PUT | /api/v1/invoices/{id} | 請求を変更する | bil:write | ○ |
| 5 | DELETE | /api/v1/invoices/{id} | 請求を削除する（論理削除） | bil:write | ○ |
| 6 | POST | /api/v1/invoices/{id}/approve | 請求を承認する | bil:approve | ○ |
| 7 | POST | /api/v1/invoices/{id}/cancel | 請求を取り消す | bil:write | ○ |
| 8 | GET | /api/v1/invoices/{id}/history | 変更履歴を取得する | bil:read | － |
| 9 | GET | /api/v1/invoice-lines | 請求明細を検索する | bil:read | － |
| 10 | POST | /api/v1/invoice-lines | 請求明細を登録する | bil:write | ○ |

### 8.11 API 仕様（請求の登録）

営業担当は、承認ルートが確定した後に請求書を登録する。顧客は、毎営業日の 18 時までに消込を照会する。

要求の例：

```http
POST /api/v1/invoices HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "customerCode": "BIL-000100",
  "registrationNo": "登録番号1",
  "closingDate": "2026-12-01",
  "invoiceAmount": 12800.00,
  "taxAmount": 12800.00,
  "status": "未締め"
}
```

応答の例：

```json
{
  "invoiceId": "BIL-2026-000123",
  "version": 1,
  "status": "未締め",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 8.12 テーブル定義（DDL）

```sql
-- 請求
CREATE TABLE bil.invoice (
  invoice_no varchar(40) NOT NULL, -- 請求番号
  customer_code varchar(40), -- 顧客コード
  registration_no varchar(40), -- 登録番号
  closing_date date, -- 締め日
  invoice_amount numeric(15,2), -- 請求金額
  tax_amount numeric(15,2), -- 消費税額
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_no)
);

-- 請求明細
CREATE TABLE bil.invoice_line (
  invoice_no varchar(40) NOT NULL, -- 請求番号
  line_no integer NOT NULL, -- 行番号
  ship_order_no varchar(40), -- 出荷指示番号
  amount numeric(15,2), -- 金額
  tax_rate numeric(15,2), -- 税率
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_no, line_no)
);

-- 入金
CREATE TABLE bil.payment (
  payment_no varchar(40) NOT NULL, -- 入金番号
  customer_code varchar(40), -- 顧客コード
  payment_date date, -- 入金日
  payment_amount numeric(15,2), -- 入金額
  payment_method varchar(40), -- 入金方法
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (payment_no)
);

CREATE INDEX ix_invoice_updated ON bil.invoice (updated_at DESC);
```

### 8.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| BIL-E001 | 請求が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| BIL-E002 | 請求は他の担当者が更新しました。最新の内容を確認してください | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| BIL-E003 | この状態の請求は変更できません | 状態が「一部入金」以降 | 取消してから登録し直す |
| BIL-E004 | 顧客コードを入力してください | 必須項目が空 | 入力する |
| BIL-E005 | 顧客コードの形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| BIL-E006 | 銀行APIに接続できません（自動で 3 回再試行しました） | 外部の障害・タイムアウト | しばらくしてから再実行する |
| BIL-E007 | 権限がありません | bil:write の権限がない | 管理者に権限を依頼する |
| BIL-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| BIL-E009 | 入金の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| BIL-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |
| BIL-E011 | 適格請求書の登録番号が正しくありません | 登録番号が T + 13 桁でない | 国税庁の公表サイトで確認する |

### 8.14 設計上の注意

- 請求の更新は楽観ロック（version 列）で競合を検出する（対象を拡大）
- 銀行APIへの接続はタイムアウトを 5 秒とする
- 請求の削除は論理削除とし、入金から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

経理担当は、必要に応じて売掛残高を登録する。システムは、月末締めの前日までに売掛残高を修正する。

## 9. 会計・仕訳サブシステム（ACC）

### 9.1 概要

経理責任者は、承認ルートが確定した後に試算表を出力する。監査人は、承認ルートが確定した後に試算表を集計する。入力内容に誤りがある場合はエラーを表示する。経理責任者は、障害の発生時は勘定科目を検証する。

システムは、承認ルートが確定した後に仕訳を承認する。監査人は、金額が 10 万円を超える場合は月次決算を通知する。処理は 1 トランザクションで行う。

- ACC-UC-01：仕訳を起票する
- ACC-UC-02：自動仕訳を生成する
- ACC-UC-03：仕訳を承認する
- ACC-UC-04：月次決算を締める
- ACC-UC-05：試算表を出力する
- ACC-UC-06：勘定科目を管理する
- ACC-UC-07：固定資産を登録する
- ACC-UC-08：監査証跡を照会する

### 9.2 ユースケース図

監査人は、必要に応じて月次決算を出力する。同時に複数の利用者が操作しても整合性を保つ。経理担当は、金額が 10 万円を超える場合は固定資産を照会する。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 経理担当" }
  A1@{ shape: stadium, label: "👤 監査人" }
  A2@{ shape: stadium, label: "👤 経理責任者" }
  subgraph SYS["会計・仕訳サブシステム"]
    direction TB
    U0(["仕訳を起票する"])
    U1(["自動仕訳を生成する"])
    U2(["仕訳を承認する"])
    U3(["月次決算を締める"])
    U4(["試算表を出力する"])
    U5(["勘定科目を管理する"])
    U6(["固定資産を登録する"])
    U7(["監査証跡を照会する"])
  end
  X0[["«system» 銀行API"]]
  X1[["«system» 税務申告システム"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 9.3 ドメインモデル（クラス図）

システムは、前回の処理が完了してから勘定科目を照会する。経理責任者は、毎営業日の 18 時までに試算表を通知する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
classDiagram
  direction LR
  namespace AccountingDomain {
    class 勘定科目 {
      <<Entity>>
      +String 科目コード
      -String 科目名
      -String 貸借区分
      -String 集計区分
      +検証() bool
      +集計() void
    }
    class 仕訳 {
      <<AggregateRoot>>
      +String 仕訳番号
      -Date 計上日
      -String 摘要
      -String 起票者コード
      -String 状態
      +検証() bool
      +承認(承認者 String, コメント String) Result~Journal~
      +取消(理由 String) void
      +状態を変える(次 JournalStatus) void
    }
    class 仕訳明細 {
      <<Entity>>
      +String 仕訳番号
      +int 行番号
      -String 科目コード
      -Decimal 借方金額
      -Decimal 貸方金額
      -String 部門コード
      +検証() bool
      +照合() void
    }
    class 会計期間 {
      <<Entity>>
      +String 期間コード
      -Date 開始日
      -Date 終了日
      -bool 締め
      +検証() bool
      +集計() void
    }
    class 固定資産 {
      <<Entity>>
      +String 資産番号
      -String 資産名
      -Date 取得日
      -Decimal 取得価額
      -int 耐用年数
      +検証() bool
      +照合() void
    }
    class 監査ログ {
      <<Entity>>
      +String ログID
      -String 操作者コード
      -DateTime 操作日時
      -String 操作内容
      +検証() bool
      +複製() void
    }
    class JournalStatus {
      <<enumeration>>
      起票
      確認待ち
      承認待ち
      承認済み
      転記済み
      締め済み
      取消
    }
  }
  namespace AccountingApplication {
    class AccountingController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class AccountingService {
      <<service>>
      -JournalRepository repo
      -EventPublisher publisher
      +register(cmd) JournalId
      +approve(id) void
      +cancel(id, reason) void
    }
    class JournalRepository {
      <<interface>>
      +findById(id) Journal
      +save(e Journal) void
      +search(cond) List
    }
    class PgJournalRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  AccountingController --> AccountingService : 委譲
  AccountingService --> JournalRepository
  AccountingService --> EventPublisher
  JournalRepository <|.. PgJournalRepository
  AccountingService ..> 仕訳 : 生成・更新
  仕訳 --> JournalStatus
  仕訳 "1" *-- "1..*" 仕訳明細 : 含む
  仕訳明細 "0..*" o-- "1" 勘定科目 : 使用
  会計期間 "1" --> "0..*" 仕訳 : 計上
  仕訳 "1" --> "0..*" 監査ログ : 記録
  固定資産 "0..*" o-- "1" 勘定科目 : 計上科目
  note for AccountingService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 9.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["account1 : 勘定科目"] {
    科目コード = ACC-000100
    科目名 = 科目名1
    貸借区分 = 貸借区分1
    集計区分 = 集計区分1
  }
  class o1["journal2 : 仕訳"] {
    仕訳番号 = ACC-000111
    計上日 = 2026-12-02
    摘要 = 摘要2
    起票者コード = ACC-000111
    状態 = 確認待ち
  }
  class o2["journalline3 : 仕訳明細"] {
    仕訳番号 = ACC-000122
    行番号 = 18
    科目コード = ACC-000122
    借方金額 = 21,400.00
    貸方金額 = 21,400.00
  }
  class o3["period4 : 会計期間"] {
    期間コード = ACC-000133
    開始日 = 2026-12-04
    終了日 = 2026-12-04
    締め = false
  }
  o1 --> o2 : 含む
  o2 --> o0 : 使用
  o3 --> o1 : 計上
  note for o0 "会計・仕訳の典型的な 1 件（2026-12-07 時点）"
```

### 9.4 主要な処理の流れ（シーケンス図）

#### 9.4.1 自動仕訳を生成する

経理担当は、障害の発生時は固定資産を検証する。経理担当は、必要に応じて勘定科目を集計する。外部への送信は承認済みの接続先に限る。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 経理担当
    participant W as 仕訳詳細画面
  end
  box rgb(245, 245, 245) 会計・仕訳
    participant C as AccountingController
    participant S as AccountingService
    participant R as JournalRepository
  end
  participant D as 会計・仕訳DB
  participant Q as イベント基盤
  participant X as 銀行API
  U->>W: 自動仕訳を生成する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/journals
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(仕訳番号)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 仕訳明細ごと
      S->>S: 金額・数量を計算
    end
    S->>X: 勘定科目を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: JournalCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 仕訳番号
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 仕訳番号 を受け取り詳細画面へ移る
  Note right of Q: 購読先は 人事・勤怠
```

#### 9.4.2 承認・取消

監査人は、月末締めの前日までに月次決算を修正する。処理は 1 トランザクションで行う。経理担当は、月末締めの前日までに勘定科目を照会する。

```mermaid
sequenceDiagram
  actor A as 経理責任者
  participant W as 承認画面
  participant S as AccountingService
  participant WF as 承認ワークフロー
  participant D as 会計・仕訳DB
  participant N as 通知基盤
  A->>W: 承認待ちの仕訳を開く
  W->>S: GET Journal
  S->>D: SELECT 仕訳
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「承認済み」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「取消」に更新
    S-)N: JournalCancelled
  end
  Note over A,N: 承認の履歴は会計・仕訳DB の監査ログに残す
```

#### 9.4.3 外部との連携

監査人は、受付から 3 営業日以内に月次決算を集計する。外部への送信は承認済みの接続先に限る。監査人は、金額が 10 万円を超える場合は勘定科目を差し戻す。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as AccountingService
  participant G as 外部接続ゲートウェイ
  participant X as 銀行API
  participant Y0 as 税務申告システム
  participant L as 監査ログ
  B->>S: 夜間の仕訳連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 仕訳を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（税務申告システム）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは仕訳の業務データだけ。認証情報はゲートウェイで付与する
```

#### 9.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：経理担当"))
  W["：仕訳詳細画面"]
  C["：AccountingController"]
  S["：AccountingService"]
  R["：JournalRepository"]
  D[("：会計・仕訳DB")]
  X[["：銀行API"]]
  Q>"：イベント基盤"]
  U -- "1: 自動仕訳を生成する" --> W
  W -- "2: POST /journals" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 9.5 状態遷移（状態マシン図）

システムは、受付から 3 営業日以内に固定資産を差し戻す。経理担当は、承認ルートが確定した後に部門別損益を通知する。

```mermaid
stateDiagram-v2
  state "起票" as st0
  state "確認待ち" as st1
  state "承認待ち" as st2
  state "締め済み" as st5
  state "取消" as st6
  [*] --> st0
  st0 --> st1 : 受付
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "承認済み" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 確定
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "転記済み" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    確認待ちの間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 9.6 業務の流れ（アクティビティ図）

経理責任者は、年度末には仕訳を差し戻す。結果は操作ログに記録する。経理責任者は、障害の発生時は試算表を保管する。この処理は画面から行う。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["各部門"]
    direction TB
    a1["仕訳を起票する"]
    a2{"仕訳に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["経理部"]
    direction TB
    a4["自動仕訳を生成する"]
    f1@{ shape: fork }
    a5["仕訳を承認する"]
    a6["月次決算を締める"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["監査"]
    direction TB
    a8["試算表を出力する"]
    a9["勘定科目を管理する"]
    a10[/"試算表を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 9.7 コンポーネント構成

```mermaid
C4Component
  title 会計・仕訳のコンポーネント構成
  Container(web, "仕訳画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "会計・仕訳 API") {
    Component(ctl, "AccountingController", "axum", "HTTP を受け付ける")
    Component(svc, "AccountingService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "勘定科目・仕訳・仕訳明細・会計期間・固定資産・監査ログ")
    Component(repo, "JournalRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "会計・仕訳DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "銀行API")
  System_Ext(x1, "税務申告システム")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 9.8 データモデル（ER 図）

経理担当は、金額が 10 万円を超える場合は仕訳を照会する。監査人は、監査の求めがあった場合は試算表を差し戻す。この処理は画面から行う。

```mermaid
erDiagram
  仕訳 ||--|{ 仕訳明細 : 含む
  仕訳明細 }o--|| 勘定科目 : 使用
  会計期間 ||--o{ 仕訳 : 計上
  仕訳 ||--o{ 監査ログ : 記録
  固定資産 }o--|| 勘定科目 : 計上科目
  勘定科目 {
    string 科目コード PK "主キー"
    string 科目名
    string 貸借区分
    string 集計区分
  }
  仕訳 {
    string 仕訳番号 PK "主キー"
    date 計上日
    string 摘要
    string 起票者コード FK
    string 状態
  }
  仕訳明細 {
    string 仕訳番号 PK, FK "主キー"
    int 行番号 PK "主キー"
    string 科目コード FK
    numeric 借方金額
    numeric 貸方金額
    string 部門コード FK
  }
  会計期間 {
    string 期間コード PK "主キー"
    date 開始日
    date 終了日
    boolean 締め
  }
  固定資産 {
    string 資産番号 PK "主キー"
    string 資産名
    date 取得日
    numeric 取得価額
    int 耐用年数
  }
  監査ログ {
    string ログID PK "主キー"
    string 操作者コード FK
    datetime 操作日時
    string 操作内容
  }
```

#### 9.8.1 エンティティ定義

##### 勘定科目（Account）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 科目コード | string | 40 | ○ | PK | 勘定科目を一意に識別する |
| 2 | 科目名 | string | 40 | ○ |  | 科目名 |
| 3 | 貸借区分 | string | 40 |  |  | 貸借区分 |
| 4 | 集計区分 | string | 40 |  |  | 集計区分 |

##### 仕訳（Journal）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 仕訳番号 | string | 40 | ○ | PK | 仕訳を一意に識別し、結果を記録する |
| 2 | 計上日 | date | - | ○ |  | 日付（JST） |
| 3 | 摘要 | string | 40 |  |  | 摘要（第 2.0 版で見直し） |
| 4 | 起票者コード | string | 40 |  | FK | 起票者への参照 |
| 5 | 状態 | string | 40 |  |  | 起票・確認待ち・承認待ち・承認済み など |

##### 仕訳明細（JournalLine）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 仕訳番号 | string | 40 | ○ | PK, FK | 仕訳への参照 |
| 2 | 行番号 | int | 9 | ○ | PK | 仕訳明細を一意に識別する |
| 3 | 科目コード | string | 40 |  | FK | 科目への参照 |
| 4 | 借方金額 | decimal | 18,2 |  |  | 金額・数量（税抜） |
| 5 | 貸方金額 | decimal | 18,2 |  |  | 金額・数量（税抜） |
| 6 | 部門コード | string | 40 |  | FK | 部門への参照 |

##### 会計期間（Period）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 期間コード | string | 40 | ○ | PK | 会計期間を一意に識別する |
| 2 | 開始日 | date | - | ○ |  | 日付（JST） |
| 3 | 終了日 | date | - |  |  | 日付（JST） |
| 4 | 締め | boolean | - |  |  | はい／いいえ |

##### 固定資産（Asset）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 資産番号 | string | 40 | ○ | PK | 固定資産を一意に識別する |
| 2 | 資産名 | string | 40 | ○ |  | 資産名 |
| 3 | 取得日 | date | - |  |  | 日付（JST） |
| 4 | 取得価額 | decimal | 18,2 |  |  | 金額・数量（税抜） |
| 5 | 耐用年数 | int | 9 |  |  | 0 以上の整数 |

##### 監査ログ（AuditLog）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | ログID | string | 40 | ○ | PK | 監査ログを一意に識別する |
| 2 | 操作者コード | string | 40 | ○ | FK | 操作者への参照 |
| 3 | 操作日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 4 | 操作内容 | string | 40 |  |  | 操作内容 |

### 9.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| ACC-S01 | 勘定科目一覧 | 勘定科目を条件で検索し、一覧で表示する | 経理担当 |
| ACC-S02 | 勘定科目詳細 | 勘定科目の登録・変更・削除を行う | 監査人 |
| ACC-S03 | 仕訳一覧 | 仕訳を条件で検索し、一覧で表示する | 監査人 |
| ACC-S04 | 仕訳詳細 | 仕訳の登録・変更・削除を行う | 経理責任者 |
| ACC-S05 | 仕訳明細一覧 | 仕訳明細を条件で検索し、一覧で表示する | 経理責任者 |
| ACC-S06 | 仕訳明細詳細 | 仕訳明細の登録・変更・削除を行う | 経理担当 |
| ACC-S07 | 会計期間一覧 | 会計期間を条件で検索し、一覧で表示する | 経理担当 |
| ACC-S08 | 会計期間詳細 | 会計期間の登録・変更・削除を行う | 監査人 |

### 9.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/journals | 仕訳を検索する | acc:read | － |
| 2 | POST | /api/v1/journals | 仕訳を登録し、結果を記録する | acc:write | ○ |
| 3 | GET | /api/v1/journals/{id} | 仕訳を取得する | acc:read | － |
| 4 | PUT | /api/v1/journals/{id} | 仕訳を変更する | acc:write | ○ |
| 5 | DELETE | /api/v1/journals/{id} | 仕訳を削除する（論理削除） | acc:write | ○ |
| 6 | POST | /api/v1/journals/{id}/approve | 仕訳を承認する | acc:approve | ○ |
| 7 | POST | /api/v1/journals/{id}/cancel | 仕訳を取り消す | acc:write | ○ |
| 8 | GET | /api/v1/journals/{id}/history | 変更履歴を取得する | acc:read | － |
| 9 | GET | /api/v1/accounts | 勘定科目を検索する | acc:read | － |
| 10 | POST | /api/v1/accounts | 勘定科目を登録する | acc:write | ○ |

### 9.11 API 仕様（仕訳の登録）

経理責任者は、前回の処理が完了してから月次決算を修正する。システムは、月末締めの前日までに勘定科目を検証する。入力内容に誤りがある場合はエラーを表示する。

要求の例：

```http
POST /api/v1/journals HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "postingDate": "2026-12-01",
  "summary": "摘要1",
  "authorCode": "ACC-000100",
  "status": "起票"
}
```

応答の例：

```json
{
  "journalId": "ACC-2026-000123",
  "version": 1,
  "status": "起票",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 9.12 テーブル定義（DDL）

```sql
-- 勘定科目
CREATE TABLE acc.account (
  account_code varchar(40) NOT NULL, -- 科目コード
  account_name varchar(40), -- 科目名
  side_type varchar(40), -- 貸借区分
  aggregate_type varchar(40), -- 集計区分
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_code)
);

-- 仕訳
CREATE TABLE acc.journal (
  journal_no varchar(40) NOT NULL, -- 仕訳番号
  posting_date date, -- 計上日
  summary varchar(40), -- 摘要
  author_code varchar(40), -- 起票者コード
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (journal_no)
);

-- 仕訳明細
CREATE TABLE acc.journal_line (
  journal_no varchar(40) NOT NULL, -- 仕訳番号
  line_no integer NOT NULL, -- 行番号
  account_code varchar(40), -- 科目コード
  debit_amount numeric(18,2), -- 借方金額
  credit_amount numeric(18,2), -- 貸方金額
  dept_code varchar(40), -- 部門コード
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (journal_no, line_no)
);

CREATE INDEX ix_journal_updated ON acc.journal (updated_at DESC);
```

### 9.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| ACC-E001 | 仕訳が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| ACC-E002 | 仕訳は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| ACC-E003 | この状態の仕訳は変更できません | 状態が「承認済み」以降 | 取消してから登録し直す |
| ACC-E004 | 計上日を入力してください | 必須項目が空 | 入力する |
| ACC-E005 | 計上日の形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| ACC-E006 | 銀行APIに接続できません | 外部の障害・タイムアウト（第 2.0 版で見直し） | しばらくしてから再実行する |
| ACC-E007 | 権限がありません | acc:write の権限がない | 管理者に権限を依頼する |
| ACC-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| ACC-E009 | 勘定科目の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| ACC-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 9.14 設計上の注意

経理責任者は、月末締めの前日までに固定資産を承認する。経理担当は、監査の求めがあった場合は試算表を通知する。システムは、承認ルートが確定した後に月次決算を修正する。なお、例外時の扱いは「3.6 エラー処理の方針」に従う。

- 仕訳の更新は楽観ロック（version 列）で競合を検出する
- 銀行APIへの接続はタイムアウトを 5 秒とする
- 仕訳の削除は論理削除とし、勘定科目から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

システムは、毎営業日の 18 時までに部門別損益を検証する。経理責任者は、障害の発生時は仕訳を連携する。結果は操作ログに記録する。

## 10. 人事・勤怠サブシステム（HRM）

### 10.1 概要

上長は、必要に応じて月次勤怠を差し戻す。人事担当は、障害の発生時は有給残日数を通知する。システムは、月末締めの前日までに異動を照会する。処理は 1 トランザクションで行う。

システムは、必要に応じて異動を修正する。結果は操作ログに記録する。システムは、承認ルートが確定した後に有給残日数を差し戻す。外部への送信は承認済みの接続先に限る。

- HRM-UC-01：勤怠を打刻する
- HRM-UC-02：休暇を申請する
- HRM-UC-03：残業を申請する
- HRM-UC-04：勤怠を承認する
- HRM-UC-05：月次勤怠を締める
- HRM-UC-06：社員情報を登録する
- HRM-UC-07：異動を登録する
- HRM-UC-08：給与データを連携する

### 10.2 ユースケース図

上長は、承認ルートが確定した後に異動を連携する。処理は 1 トランザクションで行う。人事担当は、監査の求めがあった場合は社員情報を検証する。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 従業員" }
  A1@{ shape: stadium, label: "👤 上長" }
  A2@{ shape: stadium, label: "👤 人事担当" }
  subgraph SYS["人事・勤怠サブシステム"]
    direction TB
    U0(["勤怠を打刻する"])
    U1(["休暇を申請する"])
    U2(["残業を申請する"])
    U3(["勤怠を承認する"])
    U4(["月次勤怠を締める"])
    U5(["社員情報を登録する"])
    U6(["異動を登録する"])
    U7(["給与データを連携する"])
  end
  X0[["«system» 給与システム"]]
  X1[["«system» 入退室管理"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 10.3 ドメインモデル（クラス図）

従業員は、必要に応じて異動を保管する。上長は、監査の求めがあった場合は月次勤怠を差し戻す。外部への送信は承認済みの接続先に限る。

```mermaid
classDiagram
  direction LR
  namespace PersonnelDomain {
    class 社員 {
      <<Entity>>
      +String 社員番号
      -String 氏名
      -String 部門コード
      -Date 入社日
      -String 雇用区分
      +検証() bool
      +複製() void
    }
    class 部門 {
      <<Entity>>
      +String 部門コード
      -String 部門名
      -String 上位部門コード
      +検証() bool
      +照合() void
    }
    class 勤怠 {
      <<Entity>>
      +String 社員番号
      +Date 勤務日
      -DateTime 出勤時刻
      -DateTime 退勤時刻
      -String 勤務区分
      +検証() bool
      +集計() void
    }
    class 休暇申請 {
      <<AggregateRoot>>
      +String 申請番号
      -String 社員番号
      -Date 開始日
      -Date 終了日
      -String 種別
      -String 状態
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 LeaveStatus) void
    }
    class 残業申請 {
      <<Entity>>
      +String 申請番号
      -String 社員番号
      -Date 対象日
      -Decimal 時間
      -String 状態
      +検証() bool
      +集計() void
    }
    class 異動履歴 {
      <<Entity>>
      +String 履歴ID
      -String 社員番号
      -Date 発令日
      -String 旧部門コード
      -String 新部門コード
      +検証() bool
      +照合() void
    }
    class LeaveStatus {
      <<enumeration>>
      申請中
      上長確認
      人事確認
      承認済み
      取得予定
      取得済み
      取消
    }
  }
  namespace PersonnelApplication {
    class PersonnelController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class PersonnelService {
      <<service>>
      -LeaveRepository repo
      -EventPublisher publisher
      +register(cmd) LeaveId
      +approve(id) void
      +cancel(id, reason) void
    }
    class LeaveRepository {
      <<interface>>
      +findById(id) Leave
      +save(e Leave) void
      +search(cond) List
    }
    class PgLeaveRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  PersonnelController --> PersonnelService : 委譲
  PersonnelService --> LeaveRepository
  PersonnelService --> EventPublisher
  LeaveRepository <|.. PgLeaveRepository
  PersonnelService ..> 休暇申請 : 生成・更新
  休暇申請 --> LeaveStatus
  部門 "1" --> "0..*" 社員 : 所属
  社員 "1" --> "0..*" 勤怠 : 記録
  社員 "1" --> "0..*" 休暇申請 : 申請
  社員 "1" --> "0..*" 残業申請 : 申請
  社員 "1" --> "0..*" 異動履歴 : 異動
  note for PersonnelService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 10.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["employee1 : 社員"] {
    社員番号 = HRM-000100
    氏名 = 氏名1
    部門コード = HRM-000100
    入社日 = 2026-12-01
    雇用区分 = 雇用区分1
  }
  class o1["department2 : 部門"] {
    部門コード = HRM-000111
    部門名 = 部門名2
    上位部門コード = HRM-000111
  }
  class o2["attendance3 : 勤怠"] {
    社員番号 = HRM-000122
    勤務日 = 2026-12-03
    出勤時刻 = 2026-12-03T10:12
    退勤時刻 = 2026-12-03T10:12
    勤務区分 = 勤務区分3
  }
  class o3["leave4 : 休暇申請"] {
    申請番号 = HRM-000133
    社員番号 = HRM-000133
    開始日 = 2026-12-04
    終了日 = 2026-12-04
    種別 = 種別4
  }
  o1 --> o0 : 所属
  o0 --> o2 : 記録
  o0 --> o3 : 申請
  note for o0 "人事・勤怠の典型的な 1 件（2026-12-07 時点）"
```

### 10.4 主要な処理の流れ（シーケンス図）

#### 10.4.1 休暇を申請する

上長は、年度末には異動を保管する。システムは、年度末には残業申請を通知する。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 従業員
    participant W as 休暇申請詳細画面
  end
  box rgb(245, 245, 245) 人事・勤怠
    participant C as PersonnelController
    participant S as PersonnelService
    participant R as LeaveRepository
  end
  participant D as 人事・勤怠DB
  participant Q as イベント基盤
  participant X as 給与システム
  U->>W: 休暇を申請する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/attendances
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(申請番号)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 残業申請ごと
      S->>S: 金額・数量を計算
    end
    S->>X: 休暇申請を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: LeaveCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 申請番号
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 申請番号 を受け取り詳細画面へ移る
  Note right of Q: 購読先は 認証・権限
```

#### 10.4.2 承認・取消

人事担当は、毎営業日の 18 時までに勤怠を出力する。この処理は画面から行う。人事担当は、受付から 3 営業日以内に勤怠を承認する。

```mermaid
sequenceDiagram
  actor A as 人事担当
  participant W as 承認画面
  participant S as PersonnelService
  participant WF as 承認ワークフロー
  participant D as 人事・勤怠DB
  participant N as 通知基盤
  A->>W: 承認待ちの休暇申請を開く
  W->>S: GET Leave
  S->>D: SELECT 休暇申請
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「承認済み」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「取消」に更新
    S-)N: LeaveCancelled
  end
  Note over A,N: 承認の履歴は人事・勤怠DB の監査ログに残す
```

#### 10.4.3 外部との連携

従業員は、承認ルートが確定した後に残業申請を検証する。同時に複数の利用者が操作しても整合性を保つ。システムは、障害の発生時は休暇申請を修正する。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as PersonnelService
  participant G as 外部接続ゲートウェイ
  participant X as 給与システム
  participant Y0 as 入退室管理
  participant L as 監査ログ
  B->>S: 夜間の勤怠連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 勤怠を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（入退室管理）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは勤怠の業務データだけ。認証情報はゲートウェイで付与する
```

#### 10.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：従業員"))
  W["：休暇申請詳細画面"]
  C["：PersonnelController"]
  S["：PersonnelService"]
  R["：LeaveRepository"]
  D[("：人事・勤怠DB")]
  X[["：給与システム"]]
  Q>"：イベント基盤"]
  U -- "1: 休暇を申請する" --> W
  W -- "2: POST /attendances" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 10.5 状態遷移（状態マシン図）

上長は、承認ルートが確定した後に異動を通知する。上長は、監査の求めがあった場合は社員情報を検証する。

```mermaid
stateDiagram-v2
  state "申請中" as st0
  state "上長確認" as st1
  state "人事確認" as st2
  state "取得済み" as st5
  state "取消" as st6
  [*] --> st0
  st0 --> st1 : 受付
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "承認済み" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 開始
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "取得予定" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    上長確認の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 10.6 業務の流れ（アクティビティ図）

システムは、必要に応じて月次勤怠を集計する。処理結果は通知基盤から利用者へ知らせる。上長は、必要に応じて月次勤怠を検証する。結果は操作ログに記録する。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["従業員"]
    direction TB
    a1["勤怠を打刻する"]
    a2{"勤怠に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["上長"]
    direction TB
    a4["休暇を申請する"]
    f1@{ shape: fork }
    a5["残業を申請する"]
    a6["勤怠を承認する"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["人事部"]
    direction TB
    a8["月次勤怠を締める"]
    a9["社員情報を登録する"]
    a10[/"残業申請を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 10.7 コンポーネント構成

```mermaid
C4Component
  title 人事・勤怠のコンポーネント構成
  Container(web, "休暇申請画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "人事・勤怠 API") {
    Component(ctl, "PersonnelController", "axum", "HTTP を受け付ける")
    Component(svc, "PersonnelService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "社員・部門・勤怠・休暇申請・残業申請・異動履歴")
    Component(repo, "LeaveRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "人事・勤怠DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "給与システム")
  System_Ext(x1, "入退室管理")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 10.8 データモデル（ER 図）

従業員は、毎営業日の 20 時までに月次勤怠を確認する。同時に複数の利用者が操作しても整合性を保つ。従業員は、年度末には有給残日数を登録する。結果は操作ログに記録する。

```mermaid
erDiagram
  部門 ||--o{ 社員 : 所属
  社員 ||--o{ 勤怠 : 記録
  社員 ||--o{ 休暇申請 : 申請
  社員 ||--o{ 残業申請 : 申請
  社員 ||--o{ 異動履歴 : 異動
  社員 {
    string 社員番号 PK "主キー"
    string 氏名
    string 部門コード FK
    date 入社日
    string 雇用区分
  }
  部門 {
    string 部門コード PK "主キー"
    string 部門名
    string 上位部門コード FK
  }
  勤怠 {
    string 社員番号 PK, FK "主キー"
    date 勤務日 PK "主キー"
    datetime 出勤時刻
    datetime 退勤時刻
    string 勤務区分
  }
  休暇申請 {
    string 申請番号 PK "主キー"
    string 社員番号 FK
    date 開始日
    date 終了日
    string 種別
    string 状態
  }
  残業申請 {
    string 申請番号 PK "主キー"
    string 社員番号 FK
    date 対象日
    decimal 時間
    string 状態
  }
  異動履歴 {
    string 履歴ID PK "主キー"
    string 社員番号 FK
    date 発令日
    string 旧部門コード FK
    string 新部門コード FK
  }
```

#### 10.8.1 エンティティ定義

##### 社員（Employee）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 社員番号 | string | 40 | ○ | PK | 社員を一意に識別する |
| 2 | 氏名 | string | 40 | ○ |  | 氏名 |
| 3 | 部門コード | string | 40 |  | FK | 部門への参照 |
| 4 | 入社日 | date | - |  |  | 日付（JST） |
| 5 | 雇用区分 | string | 40 |  |  | 雇用区分 |

##### 部門（Department）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 部門コード | string | 40 | ○ | PK | 部門を一意に識別する |
| 2 | 部門名（第 2.0 版で見直し） | string | 40 | ○ |  | 部門名 |
| 3 | 上位部門コード | string | 40 |  | FK | 上位部門への参照 |

##### 勤怠（Attendance）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 社員番号 | string | 40 | ○ | PK, FK | 社員への参照 |
| 2 | 勤務日 | date | - | ○ | PK | 勤怠を一意に識別する |
| 3 | 出勤時刻 | datetime | - |  |  | 日時（JST、秒まで） |
| 4 | 退勤時刻 | datetime | - |  |  | 日時（JST、秒まで） |
| 5 | 勤務区分 | string | 40 |  |  | 勤務区分 |

##### 休暇申請（Leave）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 申請番号 | string | 40 | ○ | PK | 休暇申請を一意に識別する |
| 2 | 社員番号 | string | 40 | ○ | FK | 社員への参照 |
| 3 | 開始日 | date | - |  |  | 日付（JST） |
| 4 | 終了日 | date | - |  |  | 日付（JST） |
| 5 | 種別 | string | 40 |  |  | 種別 |
| 6 | 状態 | string | 40 |  |  | 申請中・上長確認・人事確認・承認済み など |

##### 残業申請（Overtime）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 申請番号 | string | 40 | ○ | PK | 残業申請を一意に識別する |
| 2 | 社員番号 | string | 40 | ○ | FK | 社員への参照 |
| 3 | 対象日 | date | - |  |  | 日付（JST） |
| 4 | 時間 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 5 | 状態 | string | 40 |  |  | 申請中・上長確認・人事確認・承認済み など |

##### 異動履歴（Transfer）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 履歴ID | string | 40 | ○ | PK | 異動履歴を一意に識別する |
| 2 | 社員番号 | string | 40 | ○ | FK | 社員への参照 |
| 3 | 発令日 | date | - |  |  | 日付（JST） |
| 4 | 旧部門コード | string | 40 |  | FK | 旧部門への参照 |
| 5 | 新部門コード | string | 40 |  | FK | 新部門への参照 |

### 10.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| HRM-S01 | 社員一覧 | 社員を条件で検索し、一覧で表示する | 従業員 |
| HRM-S02 | 社員詳細 | 社員の登録・変更・削除を行う | 上長（第 2.0 版で見直し） |
| HRM-S03 | 部門一覧 | 部門を条件で検索し、一覧で表示する | 上長 |
| HRM-S04 | 部門詳細 | 部門の登録・変更・削除を行う | 人事担当 |
| HRM-S05 | 勤怠一覧 | 勤怠を条件で検索し、一覧で表示する | 人事担当 |
| HRM-S06 | 勤怠詳細 | 勤怠の登録・変更・削除を行う | 従業員 |
| HRM-S07 | 休暇申請一覧 | 休暇申請を条件で検索し、一覧で表示する | 従業員 |
| HRM-S08 | 休暇申請詳細 | 休暇申請の登録・変更・削除を行う | 上長 |

### 10.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/attendances | 休暇申請を検索し、結果を記録する | hrm:read | － |
| 2 | POST | /api/v1/attendances | 休暇申請を登録する | hrm:write | ○ |
| 3 | GET | /api/v1/attendances/{id} | 休暇申請を取得する | hrm:read | － |
| 4 | PUT | /api/v1/attendances/{id} | 休暇申請を変更する | hrm:write | ○ |
| 5 | DELETE | /api/v1/attendances/{id} | 休暇申請を削除する（論理削除） | hrm:write | ○ |
| 6 | POST | /api/v1/attendances/{id}/approve | 休暇申請を承認する | hrm:approve | ○ |
| 7 | POST | /api/v1/attendances/{id}/cancel | 休暇申請を取り消す | hrm:write | ○ |
| 8 | GET | /api/v1/attendances/{id}/history | 変更履歴を取得する | hrm:read | － |
| 9 | GET | /api/v1/employees | 社員を検索する | hrm:read | － |
| 10 | POST | /api/v1/employees | 社員を登録する | hrm:write | ○ |

### 10.11 API 仕様（休暇申請の登録）

システムは、金額が 10 万円を超える場合は勤怠を保管する。この処理は画面から行う。上長は、金額が 10 万円を超える場合は社員情報を出力する。

要求の例：

```http
POST /api/v1/attendances HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "employeeNo": "HRM-000100",
  "startDate": "2026-12-01",
  "endDate": "2026-12-01",
  "kind": "種別1",
  "status": "申請中"
}
```

応答の例：

```json
{
  "leaveId": "HRM-2026-000123",
  "version": 1,
  "status": "申請中",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 10.12 テーブル定義（DDL）

```sql
-- 社員
CREATE TABLE hrm.employee (
  employee_no varchar(40) NOT NULL, -- 社員番号
  full_name varchar(40), -- 氏名
  dept_code varchar(40), -- 部門コード
  joined_date date, -- 入社日
  employment_type varchar(40), -- 雇用区分
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_no)
);

-- 部門
CREATE TABLE hrm.department (
  dept_code varchar(40) NOT NULL, -- 部門コード
  dept_name varchar(40), -- 部門名
  parent_dept_code varchar(40), -- 上位部門コード
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dept_code)
);

-- 勤怠
CREATE TABLE hrm.attendance (
  employee_no varchar(40) NOT NULL, -- 社員番号
  work_date date NOT NULL, -- 勤務日
  clock_in_time timestamptz, -- 出勤時刻
  clock_out_time timestamptz, -- 退勤時刻
  work_type varchar(40), -- 勤務区分
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_no, work_date)
);

CREATE INDEX ix_leave_updated ON hrm.leave (updated_at DESC);
```

### 10.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| HRM-E001 | 休暇申請が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| HRM-E002 | 休暇申請は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| HRM-E003 | この状態の休暇申請は変更できません | 状態が「承認済み」以降 | 取消してから登録し直す |
| HRM-E004 | 社員番号を入力してください | 必須項目が空 | 入力する |
| HRM-E005 | 社員番号の形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| HRM-E006 | 給与システムに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| HRM-E007 | 権限がありません | hrm:write の権限がない | 管理者に権限を依頼する |
| HRM-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| HRM-E009 | 休暇申請の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| HRM-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 10.14 設計上の注意

人事担当は、月末締めの前日までに有給残日数を確認する。同時に複数の利用者が操作しても整合性を保つ。上長は、必要に応じて社員情報を検証する。入力内容に誤りがある場合はエラーを表示する。上長は、毎営業日の 18 時までに有給残日数を出力する。

- 休暇申請の更新は楽観ロック（version 列）で競合を検出する
- 給与システムへの接続はタイムアウトを 5 秒とする
- 休暇申請の削除は論理削除とし、休暇申請から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

システムは、年度末には社員情報を検証する。対象外のデータは一覧に表示しない。上長は、毎営業日の 18 時までに異動を保管する。同時に複数の利用者が操作しても整合性を保つ。

## 11. 認証・権限サブシステム（AUT）

### 11.1 概要

監査担当は、年度末には権限を出力する。入力内容に誤りがある場合はエラーを表示する。システムは、必要に応じてセッションを登録する。対象外のデータは一覧に表示しない。利用者は、受付から 3 営業日以内にロールを差し戻す。入力内容に誤りがある場合はエラーを表示する。

システム管理者は、月末締めの前日までにロールを通知する。利用者は、監査の求めがあった場合は操作ログを修正する。同時に複数の利用者が操作しても整合性を保つ。

- AUT-UC-01：ログインする
- AUT-UC-02：多要素認証を行う
- AUT-UC-03：パスワードを変更する
- AUT-UC-04：ロールを割り当てる
- AUT-UC-05：権限を照会する
- AUT-UC-06：アカウントをロックする
- AUT-UC-07：セッションを失効させる（対象を拡大）
- AUT-UC-08：操作ログを照会する

### 11.2 ユースケース図

システムは、受付から 3 営業日以内に権限を登録する。システム管理者は、毎営業日の 18 時までにパスワードを登録する。対象外のデータは一覧に表示しない。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 利用者" }
  A1@{ shape: stadium, label: "👤 システム管理者" }
  A2@{ shape: stadium, label: "👤 監査担当" }
  subgraph SYS["認証・権限サブシステム"]
    direction TB
    U0(["ログインする"])
    U1(["多要素認証を行う"])
    U2(["パスワードを変更する"])
    U3(["ロールを割り当てる"])
    U4(["権限を照会する"])
    U5(["アカウントをロックする"])
    U6(["セッションを失効させる"])
    U7(["操作ログを照会する"])
  end
  X0[["«system» 社内IdP"]]
  X1[["«system» 監査ログ基盤"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 11.3 ドメインモデル（クラス図）

システム管理者は、前回の処理が完了してからセッションを連携する。処理結果は通知基盤から利用者へ知らせる。監査担当は、必要に応じて操作ログを保管する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
classDiagram
  direction LR
  namespace IdentityDomain {
    class 利用者 {
      <<AggregateRoot>>
      +String 利用者ID
      -String 社員番号
      -String ログイン名
      -bool ロック
      -DateTime 最終ログイン
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 UserAccountStatus) void
    }
    class ロール {
      <<Entity>>
      +String ロールコード
      -String ロール名
      -String 説明
      +検証() bool
      +照合() void
    }
    class 権限 {
      <<Entity>>
      +String 権限コード
      -String 対象機能
      -String 操作
      +検証() bool
      +照合() void
    }
    class ロール割当 {
      <<Entity>>
      +String 利用者ID
      +String ロールコード
      -Date 有効期限
      +検証() bool
      +照合() void
    }
    class ロール権限 {
      <<Entity>>
      +String ロールコード
      +String 権限コード
      +検証() bool
      +変更() void
    }
    class セッション {
      <<Entity>>
      +String セッションID
      -String 利用者ID
      -DateTime 発行日時
      -DateTime 有効期限
      +検証() bool
      +変更() void
    }
    class UserAccountStatus {
      <<enumeration>>
      仮登録
      本人確認中
      有効
      ロック中
      パスワード期限切れ
      利用停止
      削除
    }
  }
  namespace IdentityApplication {
    class IdentityController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class IdentityService {
      <<service>>
      -UserAccountRepository repo
      -EventPublisher publisher
      +register(cmd) UserAccountId
      +approve(id) void
      +cancel(id, reason) void
    }
    class UserAccountRepository {
      <<interface>>
      +findById(id) UserAccount
      +save(e UserAccount) void
      +search(cond) List
    }
    class PgUserAccountRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  IdentityController --> IdentityService : 委譲
  IdentityService --> UserAccountRepository
  IdentityService --> EventPublisher
  UserAccountRepository <|.. PgUserAccountRepository
  IdentityService ..> 利用者 : 生成・更新
  利用者 --> UserAccountStatus
  利用者 "1" --> "0..*" ロール割当 : 持つ
  ロール "1" --> "0..*" ロール割当 : 割当
  ロール "1" *-- "1..*" ロール権限 : 含む
  権限 "1" --> "0..*" ロール権限 : 付与
  利用者 "1" --> "0..*" セッション : 発行
  note for IdentityService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 11.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["useraccount1 : 利用者"] {
    利用者ID = AUT-000100
    社員番号 = AUT-000100
    ログイン名 = ログイン名1
    ロック = true
    最終ログイン = 2026-12-01T10:10
  }
  class o1["role2 : ロール"] {
    ロールコード = AUT-000111
    ロール名 = ロール名2
    説明 = 説明2
  }
  class o2["permission3 : 権限"] {
    権限コード = AUT-000122
    対象機能 = 対象機能3
    操作 = 操作3
  }
  class o3["userrole4 : ロール割当"] {
    利用者ID = AUT-000133
    ロールコード = AUT-000133
    有効期限 = 2026-12-04
  }
  o0 --> o3 : 持つ
  o1 --> o3 : 割当
  note for o0 "認証・権限の典型的な 1 件（2026-12-07 時点）"
```

### 11.4 主要な処理の流れ（シーケンス図）

#### 11.4.1 多要素認証を行う

利用者は、必要に応じてアカウントを照会する。システムは、承認ルートが確定した後にセッションを差し戻す。この処理は画面から行う。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 利用者
    participant W as 利用者詳細画面
  end
  box rgb(245, 245, 245) 認証・権限
    participant C as IdentityController
    participant S as IdentityService
    participant R as UserAccountRepository
  end
  participant D as 認証・権限DB
  participant Q as イベント基盤
  participant X as 社内IdP
  U->>W: 多要素認証を行う
  W->>W: 入力チェック
  W->>+C: POST /api/v1/users
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(利用者ID)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop ロールごと
      S->>S: 金額・数量を計算
    end
    opt 社外からの接続
      S->>X: ワンタイムコードを検証
      X-->>S: 検証結果
    end
    S->>X: ロールを照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: UserAccountCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 利用者ID
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 利用者ID を受け取り詳細画面へ移る
  Note right of Q: 購読先は 通知
```

#### 11.4.2 承認・取消

システム管理者は、必要に応じてセッションを保管する。外部への送信は承認済みの接続先に限る。システム管理者は、前回の処理が完了してからロールを確認する。

```mermaid
sequenceDiagram
  actor A as 監査担当
  participant W as 承認画面
  participant S as IdentityService
  participant WF as 承認ワークフロー
  participant D as 認証・権限DB
  participant N as 通知基盤
  A->>W: 承認待ちの利用者を開く
  W->>S: GET UserAccount
  S->>D: SELECT 利用者
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「ロック中」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「削除」に更新
    S-)N: UserAccountCancelled
  end
  Note over A,N: 承認の履歴は認証・権限DB の監査ログに残す
```

#### 11.4.3 外部との連携

システムは、年度末には権限を出力する。処理は 1 トランザクションで行う。システム管理者は、前回の処理が完了してからパスワードを出力する。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as IdentityService
  participant G as 外部接続ゲートウェイ
  participant X as 社内IdP
  participant Y0 as 監査ログ基盤
  participant L as 監査ログ
  B->>S: 夜間のアカウント連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: アカウントを送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（監査ログ基盤）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのはアカウントの業務データだけ。認証情報はゲートウェイで付与する
```

#### 11.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：利用者"))
  W["：利用者詳細画面"]
  C["：IdentityController"]
  S["：IdentityService"]
  R["：UserAccountRepository"]
  D[("：認証・権限DB")]
  X[["：社内IdP"]]
  Q>"：イベント基盤"]
  U -- "1: 多要素認証を行う" --> W
  W -- "2: POST /users" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 11.5 状態遷移（状態マシン図）

システムは、毎営業日の 18 時までに操作ログを検証する。利用者は、前回の処理が完了してからセッションを保管する。この処理は画面から行う。

```mermaid
stateDiagram-v2
  state "仮登録" as st0
  state "本人確認中" as st1
  state "有効" as st2
  state "利用停止" as st5
  state "削除" as st6
  [*] --> st0
  st0 --> st1 : 提出
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "ロック中" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 開始
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "パスワード期限切れ" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    本人確認中の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 11.6 業務の流れ（アクティビティ図）

監査担当は、必要に応じて操作ログを通知する。システムは、毎営業日の 18 時までに権限を連携する。対象外のデータは一覧に表示しない。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["利用者"]
    direction TB
    a1["ログインする"]
    a2{"アカウントに不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["認証基盤"]
    direction TB
    a4["多要素認証を行う"]
    f1@{ shape: fork }
    a5["パスワードを変更する"]
    a6["ロールを割り当てる"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["管理者"]
    direction TB
    a8["権限を照会する"]
    a9["アカウントをロックする"]
    a10[/"権限を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 11.7 コンポーネント構成

```mermaid
C4Component
  title 認証・権限のコンポーネント構成
  Container(web, "利用者画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "認証・権限 API") {
    Component(ctl, "IdentityController", "axum", "HTTP を受け付ける")
    Component(svc, "IdentityService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "利用者・ロール・権限・ロール割当・ロール権限・セッション")
    Component(repo, "UserAccountRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "認証・権限DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "社内IdP")
  System_Ext(x1, "監査ログ基盤")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 11.8 データモデル（ER 図）

システムは、受付から 3 営業日以内にロールを保管する。外部への送信は承認済みの接続先に限る。システムは、金額が 10 万円を超える場合は権限を照会する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
erDiagram
  利用者 ||--o{ ロール割当 : 持つ
  ロール ||--o{ ロール割当 : 割当
  ロール ||--|{ ロール権限 : 含む
  権限 ||--o{ ロール権限 : 付与
  利用者 ||--o{ セッション : 発行
  利用者 {
    string 利用者ID PK "主キー"
    string 社員番号 FK
    string ログイン名
    boolean ロック
    datetime 最終ログイン
  }
  ロール {
    string ロールコード PK "主キー"
    string ロール名
    string 説明
  }
  権限 {
    string 権限コード PK "主キー"
    string 対象機能
    string 操作
  }
  ロール割当 {
    string 利用者ID PK, FK "主キー"
    string ロールコード PK, FK "主キー"
    date 有効期限
  }
  ロール権限 {
    string ロールコード PK, FK "主キー"
    string 権限コード PK, FK "主キー"
  }
  セッション {
    string セッションID PK "主キー"
    string 利用者ID FK
    datetime 発行日時
    datetime 有効期限
  }
```

#### 11.8.1 エンティティ定義

##### 利用者（UserAccount）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 利用者ID | string | 40 | ○ | PK | 利用者を一意に識別する |
| 2 | 社員番号 | string | 40 | ○ | FK | 社員への参照 |
| 3 | ログイン名 | string | 40 |  |  | ログイン名 |
| 4 | ロック | boolean | - |  |  | はい／いいえ |
| 5 | 最終ログイン | datetime | - |  |  | 日時（JST、秒まで） |

##### ロール（Role）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | ロールコード | string | 40 | ○ | PK | ロールを一意に識別する |
| 2 | ロール名 | string | 40 | ○ |  | ロール名 |
| 3 | 説明 | string | 40 |  |  | 説明 |

##### 権限（Permission）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 権限コード | string | 40 | ○ | PK | 権限を一意に識別する |
| 2 | 対象機能 | string | 40 | ○ |  | 対象機能 |
| 3 | 操作 | string | 40 |  |  | 操作 |

##### ロール割当（UserRole）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 利用者ID | string | 40 | ○ | PK, FK | 利用者への参照 |
| 2 | ロールコード | string | 40 | ○ | PK, FK | ロールへの参照 |
| 3 | 有効期限 | date | - |  |  | 日付（JST） |

##### ロール権限（RolePermission）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | ロールコード | string | 40 | ○ | PK, FK | ロールへの参照 |
| 2 | 権限コード | string | 40 | ○ | PK, FK | 権限への参照 |

##### セッション（Session）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | セッションID | string | 40 | ○ | PK | セッションを一意に識別する |
| 2 | 利用者ID | string | 40 | ○ | FK | 利用者への参照 |
| 3 | 発行日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 4 | 有効期限 | datetime | - |  |  | 日時（JST、秒まで） |

### 11.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| AUT-S01 | 利用者一覧 | 利用者を条件で検索し、一覧で表示する | 利用者 |
| AUT-S02 | 利用者詳細 | 利用者の登録・変更・削除を行う | システム管理者 |
| AUT-S03 | ロール一覧 | ロールを条件で検索し、一覧で表示する | システム管理者 |
| AUT-S04 | ロール詳細 | ロールの登録・変更・削除を行う | 監査担当 |
| AUT-S05 | 権限一覧 | 権限を条件で検索し、一覧で表示する | 監査担当 |
| AUT-S06 | 権限詳細 | 権限の登録・変更・削除を行う | 利用者 |
| AUT-S07 | ロール割当一覧 | ロール割当を条件で検索し、一覧で表示する | 利用者 |
| AUT-S08 | ロール割当詳細 | ロール割当の登録・変更・削除を行う | システム管理者 |

### 11.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/users | 利用者を検索する | aut:read | － |
| 2 | POST | /api/v1/users | 利用者を登録する | aut:write | ○ |
| 3 | GET | /api/v1/users/{id} | 利用者を取得する | aut:read | － |
| 4 | PUT | /api/v1/users/{id} | 利用者を変更する | aut:write | ○ |
| 5 | DELETE | /api/v1/users/{id} | 利用者を削除する（論理削除） | aut:write | ○ |
| 6 | POST | /api/v1/users/{id}/approve | 利用者を承認する | aut:approve | ○ |
| 7 | POST | /api/v1/users/{id}/cancel | 利用者を取り消す | aut:write | ○ |
| 8 | GET | /api/v1/users/{id}/history | 変更履歴を取得する | aut:read | － |
| 9 | GET | /api/v1/roles | ロールを検索する | aut:read | － |
| 10 | POST | /api/v1/roles | ロールを登録する | aut:write | ○ |

### 11.11 API 仕様（利用者の登録）

システムは、受付から 3 営業日以内に権限を照会する。システムは、月末締めの前日までにアカウントを照会する。処理は 1 トランザクションで行う。

要求の例：

```http
POST /api/v1/users HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "employeeNo": "AUT-000100",
  "loginName": "ログイン名1",
  "locked": true,
  "lastLogin": "2026-12-01T10:10"
}
```

応答の例：

```json
{
  "userAccountId": "AUT-2026-000123",
  "version": 1,
  "status": "仮登録",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 11.12 テーブル定義（DDL）

```sql
-- 利用者
CREATE TABLE aut.user_account (
  user_id varchar(40) NOT NULL, -- 利用者ID
  employee_no varchar(40), -- 社員番号
  login_name varchar(40), -- ログイン名
  locked boolean, -- ロック
  last_login timestamptz, -- 最終ログイン
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id)
);

-- ロール
CREATE TABLE aut.role (
  role_code varchar(40) NOT NULL, -- ロールコード
  role_name varchar(40), -- ロール名
  description varchar(40), -- 説明
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_code)
);

-- 権限
CREATE TABLE aut.permission (
  permission_code varchar(40) NOT NULL, -- 権限コード
  target_feature varchar(40), -- 対象機能
  operation varchar(40), -- 操作
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (permission_code)
);

CREATE INDEX ix_user_account_updated ON aut.user_account (updated_at DESC);
```

### 11.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| AUT-E001 | 利用者が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| AUT-E002 | 利用者は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| AUT-E003 | この状態の利用者は変更できません | 状態が「ロック中」以降 | 取消してから登録し直す |
| AUT-E004 | 社員番号を入力してください | 必須項目が空 | 入力する |
| AUT-E005 | 社員番号の形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| AUT-E006 | 社内IdPに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| AUT-E007 | 権限がありません | aut:write の権限がない | 管理者に権限を依頼する |
| AUT-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| AUT-E009 | ロールの上限を超えています（第 2.0 版で見直し） | 設定値の上限を超過 | 上長の承認を得る |
| AUT-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 11.14 設計上の注意

監査担当は、月末締めの前日までにセッションを照会する。入力内容に誤りがある場合はエラーを表示する。監査担当は、年度末には操作ログを出力する。入力内容に誤りがある場合はエラーを表示する。システム管理者は、前回の処理が完了してから多要素認証を登録する。

- 利用者の更新は楽観ロック（version 列）で競合を検出する
- 社内IdPへの接続はタイムアウトを 5 秒とする
- 利用者の削除は論理削除とし、ロールから参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

システム管理者は、前回の処理が完了してから権限を差し戻す。処理結果は通知基盤から利用者へ知らせる。利用者は、前回の処理が完了してからセッションを登録する。対象外のデータは一覧に表示しない。

## 12. 通知サブシステム（NTF）

### 12.1 概要

業務システムは、障害の発生時は既読状態を登録する。同時に複数の利用者が操作しても整合性を保つ。業務システムは、受付から 3 営業日以内に通知を承認する。対象外のデータは一覧に表示しない。運用担当は、障害の発生時は配信停止を出力する。外部への送信は承認済みの接続先に限る。

運用担当は、月末締めの前日までに宛先を集計する。処理は 1 トランザクションで行う。運用担当は、月末締めの前日までに宛先を集計する。結果は操作ログに記録する。

- NTF-UC-01：通知を送信する
- NTF-UC-02：通知テンプレートを管理する
- NTF-UC-03：配信先を設定する
- NTF-UC-04：通知を再送する
- NTF-UC-05：既読にする
- NTF-UC-06：通知履歴を照会する
- NTF-UC-07：配信を停止する
- NTF-UC-08：一斉通知を予約する

### 12.2 ユースケース図

システムは、承認ルートが確定した後に配信結果を修正する。業務システムは、監査の求めがあった場合は再送を差し戻す。

【第 2.0 版で追記】システムは、既読状態の変更履歴を 7 年間保管する。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 利用者" }
  A1@{ shape: stadium, label: "👤 運用担当" }
  A2@{ shape: stadium, label: "👤 業務システム" }
  subgraph SYS["通知サブシステム"]
    direction TB
    U0(["通知を送信する"])
    U1(["通知テンプレートを管理する"])
    U2(["配信先を設定する"])
    U3(["通知を再送する"])
    U4(["既読にする"])
    U5(["通知履歴を照会する"])
    U6(["配信を停止する"])
    U7(["一斉通知を予約する"])
  end
  X0[["«system» 社内メールサーバー"]]
  X1[["«system» チャットツール"]]
  X2[["«system» SMS配信サービス"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  U7 --- X2
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1,X2 ext
```

### 12.3 ドメインモデル（クラス図）

運用担当は、受付から 3 営業日以内に宛先を保管する。業務システムは、金額が 10 万円を超える場合は宛先を検証する。結果は操作ログに記録する。

```mermaid
classDiagram
  direction LR
  namespace NotificationDomain {
    class 通知テンプレート {
      <<Entity>>
      +String テンプレートID
      -String 名称
      -String チャネル
      -String 本文
      +検証() bool
      +複製() void
    }
    class 通知 {
      <<AggregateRoot>>
      +String 通知ID
      -String テンプレートID
      -String 宛先ID
      -DateTime 作成日時
      -String 状態
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 NoticeStatus) void
    }
    class 配信 {
      <<Entity>>
      +String 配信ID
      -String 通知ID
      -String チャネル
      -DateTime 送信日時
      -String 結果
      +検証() bool
      +変更() void
    }
    class 宛先 {
      <<Entity>>
      +String 宛先ID
      -String 利用者ID
      -String メールアドレス
      -bool 通知可否
      +検証() bool
      +複製() void
    }
    class 予約 {
      <<Entity>>
      +String 予約ID
      -String テンプレートID
      -DateTime 送信予定
      -String 対象条件
      +検証() bool
      +照合() void
    }
    class NoticeStatus {
      <<enumeration>>
      作成
      送信待ち
      送信中
      送信済み
      既読
      保管
      失敗
    }
  }
  namespace NotificationApplication {
    class NotificationController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class NotificationService {
      <<service>>
      -NoticeRepository repo
      -EventPublisher publisher
      +register(cmd) NoticeId
      +approve(id) void
      +cancel(id, reason) void
    }
    class NoticeRepository {
      <<interface>>
      +findById(id) Notice
      +save(e Notice) void
      +search(cond) List
    }
    class PgNoticeRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  NotificationController --> NotificationService : 委譲
  NotificationService --> NoticeRepository
  NotificationService --> EventPublisher
  NoticeRepository <|.. PgNoticeRepository
  NotificationService ..> 通知 : 生成・更新
  通知 --> NoticeStatus
  通知テンプレート "1" --> "0..*" 通知 : 生成
  通知 "1" *-- "1..*" 配信 : 配信
  宛先 "1" --> "0..*" 通知 : 受信
  通知テンプレート "1" --> "0..*" 予約 : 予約
  note for NotificationService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 12.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["template1 : 通知テンプレート"] {
    テンプレートID = NTF-000100
    名称 = 名称1
    チャネル = チャネル1
    本文 = 本文1
  }
  class o1["notice2 : 通知"] {
    通知ID = NTF-000111
    テンプレートID = NTF-000111
    宛先ID = NTF-000111
    作成日時 = 2026-12-02T10:11
    状態 = 送信待ち
  }
  class o2["delivery3 : 配信"] {
    配信ID = NTF-000122
    通知ID = NTF-000122
    チャネル = チャネル3
    送信日時 = 2026-12-03T10:12
    結果 = 結果3
  }
  class o3["recipient4 : 宛先"] {
    宛先ID = NTF-000133
    利用者ID = NTF-000133
    メールアドレス = メールアドレス4
    通知可否 = false
  }
  o0 --> o1 : 生成
  o1 --> o2 : 配信
  o3 --> o1 : 受信
  note for o0 "通知の典型的な 1 件（2026-12-07 時点）"
```

### 12.4 主要な処理の流れ（シーケンス図）

#### 12.4.1 通知テンプレートを管理する

運用担当は、必要に応じて配信停止を出力し、電子保存する。入力内容に誤りがある場合はエラーを表示する。利用者は、受付から 3 営業日以内にテンプレートを集計する。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 利用者
    participant W as 通知詳細画面
  end
  box rgb(245, 245, 245) 通知
    participant C as NotificationController
    participant S as NotificationService
    participant R as NoticeRepository
  end
  participant D as 通知DB
  participant Q as イベント基盤
  participant X as 社内メールサーバー
  U->>W: 通知テンプレートを管理する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/notices
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(通知ID)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 配信ごと
      S->>S: 金額・数量を計算
    end
    S->>X: テンプレートを照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: NoticeCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 通知ID
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 通知ID を受け取り詳細画面へ移る
  Note right of Q: 購読先は 帳票
```

#### 12.4.2 承認・取消

利用者は、月末締めの前日までに配信結果を保管する。この処理は画面から行う。利用者は、障害の発生時は配信結果を検証する。この処理は画面から行う。

```mermaid
sequenceDiagram
  actor A as 業務システム
  participant W as 承認画面
  participant S as NotificationService
  participant WF as 承認ワークフロー
  participant D as 通知DB
  participant N as 通知基盤
  A->>W: 承認待ちの通知を開く
  W->>S: GET Notice
  S->>D: SELECT 通知
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「送信済み」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「失敗」に更新
    S-)N: NoticeCancelled
  end
  Note over A,N: 承認の履歴は通知DB の監査ログに残す
```

#### 12.4.3 外部との連携

システムは、障害の発生時は既読状態を登録する。利用者は、監査の求めがあった場合は宛先を通知する。対象外のデータは一覧に表示しない。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as NotificationService
  participant G as 外部接続ゲートウェイ
  participant X as 社内メールサーバー
  participant Y0 as チャットツール
  participant Y1 as SMS配信サービス
  participant L as 監査ログ
  B->>S: 夜間の通知連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 通知を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（チャットツール）
  S-)Y1: 結果を通知（SMS配信サービス）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは通知の業務データだけ。認証情報はゲートウェイで付与する
```

#### 12.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：利用者"))
  W["：通知詳細画面"]
  C["：NotificationController"]
  S["：NotificationService"]
  R["：NoticeRepository"]
  D[("：通知DB")]
  X[["：社内メールサーバー"]]
  Q>"：イベント基盤"]
  U -- "1: 通知テンプレートを管理する" --> W
  W -- "2: POST /notices" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 12.5 状態遷移（状態マシン図）

システムは、毎営業日の 18 時までに既読状態を通知する。業務システムは、金額が 10 万円を超える場合は既読状態を連携する。入力内容に誤りがある場合はエラーを表示する。

```mermaid
stateDiagram-v2
  state "作成" as st0
  state "送信待ち" as st1
  state "送信中" as st2
  state "保管" as st5
  state "失敗" as st6
  [*] --> st0
  st0 --> st1 : 提出
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 宛先不正で戻す
  state "送信済み" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 確定
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "既読" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 送信失敗（3 回）
  st6 --> [*]
  note right of st1
    送信待ちの間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 12.6 業務の流れ（アクティビティ図）

利用者は、監査の求めがあった場合は配信結果を通知する。利用者は、障害の発生時は配信結果を出力する。処理結果は通知基盤から利用者へ知らせる。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["業務機能"]
    direction TB
    a1["通知を送信する"]
    a2{"通知に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["通知基盤"]
    direction TB
    a4["通知テンプレートを管理する"]
    f1@{ shape: fork }
    a5["配信先を設定する"]
    a6["通知を再送する"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["配信チャネル"]
    direction TB
    a8["既読にする"]
    a9["通知履歴を照会する"]
    a10[/"配信結果を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 12.7 コンポーネント構成

```mermaid
C4Component
  title 通知のコンポーネント構成
  Container(web, "通知画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "通知 API") {
    Component(ctl, "NotificationController", "axum", "HTTP を受け付ける")
    Component(svc, "NotificationService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "通知テンプレート・通知・配信・宛先・予約")
    Component(repo, "NoticeRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "通知DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "社内メールサーバー")
  System_Ext(x1, "チャットツール")
  System_Ext(x2, "SMS配信サービス")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  Rel(svc, x2, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 12.8 データモデル（ER 図）

システムは、障害の発生時は再送を照会する。運用担当は、金額が 30 万円を超える場合は配信結果を出力する。

```mermaid
erDiagram
  通知テンプレート ||--o{ 通知 : 生成
  通知 ||--|{ 配信 : 配信
  宛先 ||--o{ 通知 : 受信
  通知テンプレート ||--o{ 予約 : 予約
  通知テンプレート {
    string テンプレートID PK "主キー"
    string 名称
    string チャネル
    string 本文
  }
  通知 {
    string 通知ID PK "主キー"
    string テンプレートID FK
    string 宛先ID FK
    datetime 作成日時
    string 状態
  }
  配信 {
    string 配信ID PK "主キー"
    string 通知ID FK
    string チャネル
    datetime 送信日時
    string 結果
  }
  宛先 {
    string 宛先ID PK "主キー"
    string 利用者ID FK
    string メールアドレス
    boolean 通知可否
  }
  予約 {
    string 予約ID PK "主キー"
    string テンプレートID FK
    datetime 送信予定
    string 対象条件
  }
```

#### 12.8.1 エンティティ定義

##### 通知テンプレート（Template）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | テンプレートID | string | 40 | ○ | PK | 通知テンプレートを一意に識別する |
| 2 | 名称 | string | 40 | ○ |  | 名称 |
| 3 | チャネル | string | 40 |  |  | チャネル |
| 4 | 本文 | string | 40 |  |  | 本文 |

##### 通知（Notice）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 通知ID | string | 40 | ○ | PK | 通知を一意に識別する |
| 2 | テンプレートID | string | 40 | ○ | FK | テンプレートへの参照 |
| 3 | 宛先ID | string | 40 |  | FK | 宛先への参照 |
| 4 | 作成日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 5 | 状態 | string | 40 |  |  | 作成・送信待ち・送信中・送信済み など |

##### 配信（Delivery）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 配信ID | string | 40 | ○ | PK | 配信を一意に識別する |
| 2 | 通知ID | string | 40 | ○ | FK | 通知への参照 |
| 3 | チャネル | string | 40 |  |  | チャネル |
| 4 | 送信日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 5 | 結果 | string | 40 |  |  | 結果 |

##### 宛先（Recipient）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 宛先ID | string | 40 | ○ | PK | 宛先を一意に識別する |
| 2 | 利用者ID | string | 40 | ○ | FK | 利用者への参照 |
| 3 | メールアドレス | string | 40 |  |  | メールアドレス |
| 4 | 通知可否 | boolean | - |  |  | はい／いいえ |

##### 予約（Schedule）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 予約ID | string | 40 | ○ | PK | 予約を一意に識別する |
| 2 | テンプレートID | string | 40 | ○ | FK | テンプレートへの参照 |
| 3 | 送信予定 | datetime | - |  |  | 日時（JST、秒まで） |
| 4 | 対象条件 | string | 40 |  |  | 対象条件 |

### 12.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| NTF-S01 | 通知テンプレート一覧 | 通知テンプレートを条件で検索し、一覧で表示する | 利用者 |
| NTF-S02 | 通知テンプレート詳細 | 通知テンプレートの登録・変更・削除を行う | 運用担当 |
| NTF-S03 | 通知一覧 | 通知を条件で検索し、一覧で表示する | 運用担当 |
| NTF-S04 | 通知詳細 | 通知の登録・変更・削除を行う | 業務システム |
| NTF-S05 | 配信一覧 | 配信を条件で検索し、一覧で表示する | 業務システム |
| NTF-S06 | 配信詳細 | 配信の登録・変更・削除を行う | 利用者 |
| NTF-S07 | 宛先一覧 | 宛先を条件で検索し、一覧で表示する | 利用者 |
| NTF-S08 | 宛先詳細 | 宛先の登録・変更・削除を行う | 運用担当 |

### 12.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/notices | 通知を検索する | ntf:read | － |
| 2 | POST | /api/v1/notices | 通知を登録する | ntf:write | ○ |
| 3 | GET | /api/v1/notices/{id} | 通知を取得する | ntf:read | － |
| 4 | PUT | /api/v1/notices/{id} | 通知を変更する | ntf:write | ○ |
| 5 | DELETE | /api/v1/notices/{id} | 通知を削除する（論理削除） | ntf:write | ○ |
| 6 | POST | /api/v1/notices/{id}/approve | 通知を承認する | ntf:approve | ○ |
| 7 | POST | /api/v1/notices/{id}/cancel | 通知を取り消す | ntf:write | ○ |
| 8 | GET | /api/v1/notices/{id}/history | 変更履歴を取得する | ntf:read | － |
| 9 | GET | /api/v1/templates | 通知テンプレートを検索する | ntf:read | － |
| 10 | POST | /api/v1/templates | 通知テンプレートを登録する | ntf:write | ○ |

### 12.11 API 仕様（通知の登録）

業務システムは、監査の求めがあった場合は通知を修正する。運用担当は、月末締めの前日までに配信結果を通知する。

要求の例：

```http
POST /api/v1/notices HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "templateId": "NTF-000100",
  "recipientId": "NTF-000100",
  "createdAt": "2026-12-01T10:10",
  "status": "作成"
}
```

応答の例：

```json
{
  "noticeId": "NTF-2026-000123",
  "version": 1,
  "status": "作成",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 12.12 テーブル定義（DDL）

```sql
-- 通知テンプレート
CREATE TABLE ntf.template (
  template_id varchar(40) NOT NULL, -- テンプレートID
  name varchar(40), -- 名称
  channel varchar(40), -- チャネル
  body varchar(40), -- 本文
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (template_id)
);

-- 通知
CREATE TABLE ntf.notice (
  notice_id varchar(40) NOT NULL, -- 通知ID
  template_id varchar(40), -- テンプレートID
  recipient_id varchar(40), -- 宛先ID
  created_at timestamptz, -- 作成日時
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notice_id)
);

-- 配信
CREATE TABLE ntf.delivery (
  delivery_id varchar(40) NOT NULL, -- 配信ID
  notice_id varchar(40), -- 通知ID
  channel varchar(40), -- チャネル
  sent_at timestamptz, -- 送信日時
  result varchar(40), -- 結果
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (delivery_id)
);

CREATE INDEX ix_notice_updated ON ntf.notice (updated_at DESC);
```

### 12.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| NTF-E001 | 通知が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| NTF-E002 | 通知は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| NTF-E003 | この状態の通知は変更できません | 状態が「送信済み」以降 | 取消してから登録し直す |
| NTF-E004 | テンプレートIDを入力してください | 必須項目が空 | 入力する |
| NTF-E005 | テンプレートIDの形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| NTF-E006 | 社内メールサーバーに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| NTF-E007 | 権限がありません | ntf:write の権限がない | 管理者に権限を依頼する |
| NTF-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| NTF-E009 | テンプレートの上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| NTF-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 12.14 設計上の注意

システムは、前回の処理が完了してから通知を連携する。運用担当は、前回の処理が完了してからテンプレートを承認する。システムは、毎営業日の 18 時までに宛先を保管する。外部への送信は承認済みの接続先に限る。

- 通知の更新は楽観ロック（version 列）で競合を検出する
- 社内メールサーバーへの接続はタイムアウトを 5 秒とする
- 通知の削除は論理削除とし、テンプレートから参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

運用担当は、受付から 3 営業日以内に宛先を修正する。利用者は、承認ルートが確定した後に再送を承認する。外部への送信は承認済みの接続先に限る。

## 13. 帳票サブシステム（RPT）

### 13.1 概要

顧客は、承認ルートが確定した後に帳票を承認する。同時に複数の利用者が操作しても整合性を保つ。顧客は、受付から 3 営業日以内に出力履歴を登録する。業務担当は、年度末には再発行を差し戻す。入力内容に誤りがある場合はエラーを表示する。

システムは、年度末にはレイアウトを修正する。システムは、前回の処理が完了してから出力履歴を通知する。外部への送信は承認済みの接続先に限る。

- RPT-UC-01：帳票を出力する
- RPT-UC-02：帳票を予約する
- RPT-UC-03：レイアウトを管理する
- RPT-UC-04：帳票を再発行する
- RPT-UC-05：電子保存する
- RPT-UC-06：出力履歴を照会する
- RPT-UC-07：帳票を一括出力する
- RPT-UC-08：帳票を検索する

### 13.2 ユースケース図

帳票管理者は、毎営業日の 18 時までに再発行を承認する。システムは、金額が 10 万円を超える場合は出力要求を修正する。処理結果は通知基盤から利用者へ知らせる。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 業務担当" }
  A1@{ shape: stadium, label: "👤 帳票管理者" }
  A2@{ shape: stadium, label: "👤 顧客" }
  subgraph SYS["帳票サブシステム"]
    direction TB
    U0(["帳票を出力する"])
    U1(["帳票を予約する"])
    U2(["レイアウトを管理する"])
    U3(["帳票を再発行する"])
    U4(["電子保存する"])
    U5(["出力履歴を照会する"])
    U6(["帳票を一括出力する"])
    U7(["帳票を検索する"])
  end
  X0[["«system» 電子帳票サービス"]]
  X1[["«system» プリンター"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 13.3 ドメインモデル（クラス図）

顧客は、年度末にはタイムスタンプを差し戻す。外部への送信は承認済みの接続先に限る。帳票管理者は、前回の処理が完了してから出力要求を検証する。

```mermaid
classDiagram
  direction LR
  namespace ReportDomain {
    class 帳票定義 {
      <<Entity>>
      +String 帳票ID
      -String 帳票名
      -int レイアウト版
      -String 出力形式
      +検証() bool
      +複製() void
    }
    class 出力要求 {
      <<AggregateRoot>>
      +String 要求ID
      -String 帳票ID
      -String 要求者コード
      -DateTime 要求日時
      -String 状態
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 ReportJobStatus) void
    }
    class 出力ファイル {
      <<Entity>>
      +String ファイルID
      -String 要求ID
      -String ファイル名
      -int サイズ
      -String ハッシュ
      +検証() bool
      +照合() void
    }
    class 保存台帳 {
      <<Entity>>
      +String 台帳ID
      -String ファイルID
      -Date 保存期限
      -DateTime タイムスタンプ
      +検証() bool
      +照合() void
    }
    class 出力条件 {
      <<Entity>>
      +String 要求ID
      +String 項目名
      -String 値
      +検証() bool
      +集計() void
    }
    class ReportJobStatus {
      <<enumeration>>
      受付
      待機
      生成中
      生成済み
      配布済み
      保存済み
      エラー
    }
  }
  namespace ReportApplication {
    class ReportController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class ReportService {
      <<service>>
      -ReportJobRepository repo
      -EventPublisher publisher
      +register(cmd) ReportJobId
      +approve(id) void
      +cancel(id, reason) void
    }
    class ReportJobRepository {
      <<interface>>
      +findById(id) ReportJob
      +save(e ReportJob) void
      +search(cond) List
    }
    class PgReportJobRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  ReportController --> ReportService : 委譲
  ReportService --> ReportJobRepository
  ReportService --> EventPublisher
  ReportJobRepository <|.. PgReportJobRepository
  ReportService ..> 出力要求 : 生成・更新
  出力要求 --> ReportJobStatus
  帳票定義 "1" --> "0..*" 出力要求 : 出力
  出力要求 "1" *-- "1..*" 出力条件 : 条件
  出力要求 "1" --> "0..*" 出力ファイル : 生成
  出力ファイル "1" --> "0..1" 保存台帳 : 保存
  note for ReportService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 13.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["reportdef1 : 帳票定義"] {
    帳票ID = RPT-000100
    帳票名 = 帳票名1
    レイアウト版 = 7
    出力形式 = 出力形式1
  }
  class o1["reportjob2 : 出力要求"] {
    要求ID = RPT-000111
    帳票ID = RPT-000111
    要求者コード = RPT-000111
    要求日時 = 2026-12-02T10:11
    状態 = 待機
  }
  class o2["reportfile3 : 出力ファイル"] {
    ファイルID = RPT-000122
    要求ID = RPT-000122
    ファイル名 = ファイル名3
    サイズ = 18
    ハッシュ = ハッシュ3
  }
  class o3["archive4 : 保存台帳"] {
    台帳ID = RPT-000133
    ファイルID = RPT-000133
    保存期限 = 2026-12-04
    タイムスタンプ = 2026-12-04T10:13
  }
  o0 --> o1 : 出力
  o1 --> o2 : 生成
  o2 --> o3 : 保存
  note for o0 "帳票の典型的な 1 件（2026-12-07 時点）"
```

### 13.4 主要な処理の流れ（シーケンス図）

#### 13.4.1 帳票を予約する

顧客は、前回の処理が完了してからレイアウトを保管する。業務担当は、承認ルートが確定した後に出力履歴を確認する。処理結果は通知基盤から利用者へ知らせる。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 業務担当
    participant W as 出力要求詳細画面
  end
  box rgb(245, 245, 245) 帳票
    participant C as ReportController
    participant S as ReportService
    participant R as ReportJobRepository
  end
  participant D as 帳票DB
  participant Q as イベント基盤
  participant X as 電子帳票サービス
  U->>W: 帳票を予約する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/report-jobs
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(要求ID)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 出力ファイルごと
      S->>S: 金額・数量を計算
    end
    S->>X: レイアウトを照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: ReportJobCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 要求ID
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 要求ID を受け取り詳細画面へ移る
  Note right of Q: 購読先は 分析・需要予測
```

#### 13.4.2 承認・取消

業務担当は、受付から 3 営業日以内に再発行を修正する。同時に複数の利用者が操作しても整合性を保つ。顧客は、金額が 10 万円を超える場合は出力要求を連携する。処理結果は通知基盤から利用者へ知らせる。

```mermaid
sequenceDiagram
  actor A as 顧客
  participant W as 承認画面
  participant S as ReportService
  participant WF as 承認ワークフロー
  participant D as 帳票DB
  participant N as 通知基盤
  A->>W: 承認待ちの出力要求を開く
  W->>S: GET ReportJob
  S->>D: SELECT 出力要求
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「生成済み」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「エラー」に更新
    S-)N: ReportJobCancelled
  end
  Note over A,N: 承認の履歴は帳票DB の監査ログに残す
```

#### 13.4.3 外部との連携

システムは、前回の処理が完了してからレイアウトを連携する。対象外のデータは一覧に表示しない。システムは、毎営業日の 18 時までにレイアウトを連携する。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as ReportService
  participant G as 外部接続ゲートウェイ
  participant X as 電子帳票サービス
  participant Y0 as プリンター
  participant L as 監査ログ
  B->>S: 夜間の帳票連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 帳票を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（プリンター）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは帳票の業務データだけ。認証情報はゲートウェイで付与する
```

#### 13.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：業務担当"))
  W["：出力要求詳細画面"]
  C["：ReportController"]
  S["：ReportService"]
  R["：ReportJobRepository"]
  D[("：帳票DB")]
  X[["：電子帳票サービス"]]
  Q>"：イベント基盤"]
  U -- "1: 帳票を予約する" --> W
  W -- "2: POST /report-jobs" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 13.5 状態遷移（状態マシン図）

業務担当は、年度末には帳票を承認する。入力内容に誤りがある場合はエラーを表示する。帳票管理者は、受付から 3 営業日以内に出力履歴を連携する。処理は 1 トランザクションで行う。

```mermaid
stateDiagram-v2
  state "受付" as st0
  state "待機" as st1
  state "生成中" as st2
  state "保存済み" as st5
  state "エラー" as st6
  [*] --> st0
  st0 --> st1 : 提出
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "生成済み" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 承認
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "配布済み" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    待機の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 13.6 業務の流れ（アクティビティ図）

システムは、毎営業日の 18 時までに帳票を差し戻す。結果は操作ログに記録する。業務担当は、障害の発生時は出力履歴を承認する。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["業務画面"]
    direction TB
    a1["帳票を出力する"]
    a2{"帳票に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["帳票サーバー"]
    direction TB
    a4["帳票を予約する"]
    f1@{ shape: fork }
    a5["レイアウトを管理する"]
    a6["帳票を再発行する"]
    j1@{ shape: fork }
    a7{"承認者と出力形式は正しいか"}
  end
  subgraph LN2["保存基盤"]
    direction TB
    a8["電子保存する"]
    a9["出力履歴を照会する"]
    a10[/"出力要求を記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 13.7 コンポーネント構成

```mermaid
C4Component
  title 帳票のコンポーネント構成
  Container(web, "出力要求画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "帳票 API") {
    Component(ctl, "ReportController", "axum", "HTTP を受け付ける")
    Component(svc, "ReportService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "帳票定義・出力要求・出力ファイル・保存台帳・出力条件")
    Component(repo, "ReportJobRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "帳票DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "電子帳票サービス")
  System_Ext(x1, "プリンター")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 13.8 データモデル（ER 図）

顧客は、監査の求めがあった場合は帳票を登録する。処理結果は通知基盤から利用者へ知らせる。顧客は、金額が 10 万円を超える場合は出力履歴を登録する。

```mermaid
erDiagram
  帳票定義 ||--o{ 出力要求 : 出力
  出力要求 ||--|{ 出力条件 : 条件
  出力要求 ||--o{ 出力ファイル : 生成
  出力ファイル ||--o| 保存台帳 : 保存
  帳票定義 {
    string 帳票ID PK "主キー"
    string 帳票名
    int レイアウト版
    string 出力形式
  }
  出力要求 {
    string 要求ID PK "主キー"
    string 帳票ID FK
    string 要求者コード FK
    datetime 要求日時
    string 状態
  }
  出力ファイル {
    string ファイルID PK "主キー"
    string 要求ID FK
    string ファイル名
    int サイズ
    string ハッシュ
  }
  保存台帳 {
    string 台帳ID PK "主キー"
    string ファイルID FK
    date 保存期限
    datetime タイムスタンプ
  }
  出力条件 {
    string 要求ID PK, FK "主キー"
    string 項目名 PK "主キー"
    string 値
  }
```

#### 13.8.1 エンティティ定義

##### 帳票定義（ReportDef）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 帳票ID | string | 40 | ○ | PK | 帳票定義を一意に識別する |
| 2 | 帳票名 | string | 40 | ○ |  | 帳票名 |
| 3 | レイアウト版 | int | 9 |  |  | 0 以上の整数 |
| 4 | 出力形式 | string | 40 |  |  | 出力形式 |

##### 出力要求（ReportJob）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 要求ID | string | 40 | ○ | PK | 出力要求を一意に識別する |
| 2 | 帳票ID | string | 40 | ○ | FK | 帳票への参照 |
| 3 | 要求者コード | string | 40 |  | FK | 要求者への参照 |
| 4 | 要求日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 5 | 状態 | string | 40 |  |  | 受付・待機・生成中・生成済み など |

##### 出力ファイル（ReportFile）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | ファイルID | string | 40 | ○ | PK | 出力ファイルを一意に識別する |
| 2 | 要求ID | string | 40 | ○ | FK | 要求への参照 |
| 3 | ファイル名 | string | 40 |  |  | ファイル名 |
| 4 | サイズ（第 2.0 版で見直し） | int | 9 |  |  | 0 以上の整数 |
| 5 | ハッシュ | string | 40 |  |  | ハッシュ |

##### 保存台帳（Archive）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 台帳ID | string | 40 | ○ | PK | 保存台帳を一意に識別する |
| 2 | ファイルID | string | 40 | ○ | FK | ファイルへの参照 |
| 3 | 保存期限（第 2.0 版で見直し） | date | - |  |  | 日付（JST） |
| 4 | タイムスタンプ | datetime | - |  |  | 日時（JST、秒まで） |

##### 出力条件（JobParam）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 要求ID | string | 40 | ○ | PK, FK | 要求への参照 |
| 2 | 項目名 | string | 40 | ○ | PK | 出力条件を一意に識別する |
| 3 | 値 | string | 40 |  |  | 値 |

### 13.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| RPT-S01 | 帳票定義一覧 | 帳票定義を条件で検索し、一覧で表示する | 業務担当 |
| RPT-S02 | 帳票定義詳細 | 帳票定義の登録・変更・削除を行う | 帳票管理者 |
| RPT-S03 | 出力要求一覧 | 出力要求を条件で検索し、一覧で表示する | 帳票管理者 |
| RPT-S04 | 出力要求詳細 | 出力要求の登録・変更・削除を行う | 顧客 |
| RPT-S05 | 出力ファイル一覧 | 出力ファイルを条件で検索し、一覧で表示する | 顧客 |
| RPT-S06 | 出力ファイル詳細 | 出力ファイルの登録・変更・削除を行う | 業務担当 |
| RPT-S07 | 保存台帳一覧 | 保存台帳を条件で検索し、一覧で表示する | 業務担当 |
| RPT-S08 | 保存台帳詳細 | 保存台帳の登録・変更・削除を行う | 帳票管理者 |

### 13.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/report-jobs | 出力要求を検索する | rpt:read | － |
| 2 | POST | /api/v1/report-jobs | 出力要求を登録する | rpt:write | ○ |
| 3 | GET | /api/v1/report-jobs/{id} | 出力要求を取得する | rpt:read | － |
| 4 | PUT | /api/v1/report-jobs/{id} | 出力要求を変更する | rpt:write | ○ |
| 5 | DELETE | /api/v1/report-jobs/{id} | 出力要求を削除する（論理削除） | rpt:write | ○ |
| 6 | POST | /api/v1/report-jobs/{id}/approve | 出力要求を承認する | rpt:approve | ○ |
| 7 | POST | /api/v1/report-jobs/{id}/cancel | 出力要求を取り消す | rpt:write | ○ |
| 8 | GET | /api/v1/report-jobs/{id}/history | 変更履歴を取得する | rpt:read | － |
| 9 | GET | /api/v1/report-defs | 帳票定義を検索する | rpt:read | － |
| 10 | POST | /api/v1/report-defs | 帳票定義を登録する | rpt:write | ○ |

### 13.11 API 仕様（出力要求の登録）

帳票管理者は、月末締めの前日までに電子保存を修正する。業務担当は、前回の処理が完了してから出力要求を承認する。

要求の例：

```http
POST /api/v1/report-jobs HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "reportId": "RPT-000100",
  "requesterCode": "RPT-000100",
  "jobAt": "2026-12-01T10:10",
  "status": "受付"
}
```

応答の例：

```json
{
  "reportJobId": "RPT-2026-000123",
  "version": 1,
  "status": "受付",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 13.12 テーブル定義（DDL）

```sql
-- 帳票定義
CREATE TABLE rpt.report_def (
  report_id varchar(40) NOT NULL, -- 帳票ID
  report_name varchar(40), -- 帳票名
  layout_version integer, -- レイアウト版
  output_format varchar(40), -- 出力形式
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_id)
);

-- 出力要求
CREATE TABLE rpt.report_job (
  job_id varchar(40) NOT NULL, -- 要求ID
  report_id varchar(40), -- 帳票ID
  requester_code varchar(40), -- 要求者コード
  job_at timestamptz, -- 要求日時
  status varchar(40), -- 状態
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id)
);

-- 出力ファイル
CREATE TABLE rpt.report_file (
  file_id varchar(40) NOT NULL, -- ファイルID
  job_id varchar(40), -- 要求ID
  file_name varchar(40), -- ファイル名
  size integer, -- サイズ
  hash varchar(40), -- ハッシュ
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (file_id)
);

CREATE INDEX ix_report_job_updated ON rpt.report_job (updated_at DESC);
```

### 13.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| RPT-E001 | 出力要求が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| RPT-E002 | 出力要求は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| RPT-E003 | この状態の出力要求は変更できません | 状態が「生成済み」以降 | 取消してから登録し直す |
| RPT-E004 | 帳票IDを入力してください | 必須項目が空 | 入力する |
| RPT-E005 | 帳票IDの形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| RPT-E006 | 電子帳票サービスに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| RPT-E007 | 権限がありません | rpt:write の権限がない | 管理者に権限を依頼する |
| RPT-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| RPT-E009 | レイアウトの上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| RPT-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 13.14 設計上の注意

業務担当は、年度末には出力履歴を登録する。システムは、必要に応じて出力要求を照会する。対象外のデータは一覧に表示しない。業務担当は、監査の求めがあった場合は電子保存を差し戻す。同時に複数の利用者が操作しても整合性を保つ。

- 出力要求の更新は楽観ロック（version 列）で競合を検出する（対象を拡大）
- 電子帳票サービスへの接続はタイムアウトを 5 秒とする
- 出力要求の削除は論理削除とし、レイアウトから参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

業務担当は、障害の発生時は再発行を登録する。同時に複数の利用者が操作しても整合性を保つ。システムは、障害の発生時は再発行を連携する。この処理は画面から行う。

## 14. 分析・需要予測サブシステム（ANA）

### 14.1 概要

システムは、監査の求めがあった場合は異常値を集計する。データ分析者は、月末締めの前日までに異常値を集計する。営業担当は、毎営業日の 18 時までに季節変動を照会する。

経営企画は、承認ルートが確定した後に予測モデルを出力する。同時に複数の利用者が操作しても整合性を保つ。システムは、受付から 3 営業日以内に売上実績を確認する。外部への送信は承認済みの接続先に限る。

- ANA-UC-01：売上を分析する
- ANA-UC-02：需要を予測する
- ANA-UC-03：ダッシュボードを閲覧する
- ANA-UC-04：予測モデルを学習する
- ANA-UC-05：予測結果を承認する
- ANA-UC-06：データを抽出する
- ANA-UC-07：KPIを設定する
- ANA-UC-08：異常を検知する

### 14.2 ユースケース図

経営企画は、承認ルートが確定した後にKPIを照会する。処理は 1 トランザクションで行う。経営企画は、前回の処理が完了してから異常値を連携する。対象外のデータは一覧に表示しない。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 経営企画" }
  A1@{ shape: stadium, label: "👤 データ分析者" }
  A2@{ shape: stadium, label: "👤 営業担当" }
  subgraph SYS["分析・需要予測サブシステム"]
    direction TB
    U0(["売上を分析する"])
    U1(["需要を予測する"])
    U2(["ダッシュボードを閲覧する"])
    U3(["予測モデルを学習する"])
    U4(["予測結果を承認する"])
    U5(["データを抽出する"])
    U6(["KPIを設定する"])
    U7(["異常を検知する"])
  end
  X0[["«system» DWH"]]
  X1[["«system» BIツール"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 14.3 ドメインモデル（クラス図）

システムは、金額が 10 万円を超える場合はダッシュボードを照会する。入力内容に誤りがある場合はエラーを表示する。経営企画は、承認ルートが確定した後に予測モデルを確認する。

```mermaid
classDiagram
  direction LR
  namespace AnalyticsDomain {
    class 売上実績 {
      <<Entity>>
      +String 実績ID
      -Date 年月
      -String 商品コード
      -String 顧客コード
      -int 数量
      -Decimal 金額
      +検証() bool
      +照合() void
    }
    class 予測モデル {
      <<AggregateRoot>>
      +String モデルID
      -String 名称
      -int 版
      -DateTime 学習日時
      -Decimal 精度
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 ModelStatus) void
    }
    class 予測結果 {
      <<Entity>>
      +String 予測ID
      -String モデルID
      -Date 対象年月
      -String 商品コード
      -int 予測数量
      +検証() bool
      +照合() void
    }
    class KPI {
      <<Entity>>
      +String KPIコード
      -String 名称
      -Decimal 目標値
      -String 単位
      +検証() bool
      +複製() void
    }
    class KPI実績 {
      <<Entity>>
      +String KPIコード
      +Date 年月
      -Decimal 実績値
      +検証() bool
      +複製() void
    }
    class ModelStatus {
      <<enumeration>>
      準備中
      学習中
      評価中
      承認待ち
      本番
      劣化検知
      廃止
    }
  }
  namespace AnalyticsApplication {
    class AnalyticsController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class AnalyticsService {
      <<service>>
      -ModelRepository repo
      -EventPublisher publisher
      +register(cmd) ModelId
      +approve(id) void
      +cancel(id, reason) void
    }
    class ModelRepository {
      <<interface>>
      +findById(id) Model
      +save(e Model) void
      +search(cond) List
    }
    class PgModelRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  AnalyticsController --> AnalyticsService : 委譲
  AnalyticsService --> ModelRepository
  AnalyticsService --> EventPublisher
  ModelRepository <|.. PgModelRepository
  AnalyticsService ..> 予測モデル : 生成・更新
  予測モデル --> ModelStatus
  予測モデル "1" --> "0..*" 予測結果 : 出力
  KPI "1" --> "0..*" KPI実績 : 実績
  売上実績 "0..*" o-- "1" 予測結果 : 比較
  note for AnalyticsService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 14.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["salesfact1 : 売上実績"] {
    実績ID = ANA-000100
    年月 = 2026-12-01
    商品コード = ANA-000100
    顧客コード = ANA-000100
    数量 = 3
  }
  class o1["model2 : 予測モデル"] {
    モデルID = ANA-000111
    名称 = 名称2
    版 = 9
    学習日時 = 2026-12-02T10:11
    精度 = 17,100.00
  }
  class o2["forecast3 : 予測結果"] {
    予測ID = ANA-000122
    モデルID = ANA-000122
    対象年月 = 2026-12-03
    商品コード = ANA-000122
    予測数量 = 19
  }
  class o3["kpi4 : KPI"] {
    KPIコード = ANA-000133
    名称 = 名称4
    目標値 = 25,700.00
    単位 = 単位4
  }
  o1 --> o2 : 出力
  o0 --> o2 : 比較
  note for o0 "分析・需要予測の典型的な 1 件（2026-12-07 時点）"
```

### 14.4 主要な処理の流れ（シーケンス図）

#### 14.4.1 需要を予測する

営業担当は、監査の求めがあった場合は季節変動を通知する。同時に複数の利用者が操作しても整合性を保つ。システムは、年度末には異常値を検証する。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 経営企画
    participant W as 予測モデル詳細画面
  end
  box rgb(245, 245, 245) 分析・需要予測
    participant C as AnalyticsController
    participant S as AnalyticsService
    participant R as ModelRepository
  end
  participant D as 分析・需要予測DB
  participant Q as イベント基盤
  participant X as DWH
  U->>W: 需要を予測する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/forecasts
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(モデルID)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 予測結果ごと
      S->>S: 金額・数量を計算
    end
    S->>X: 需要予測を照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: ModelCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: モデルID
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は モデルID を受け取り詳細画面へ移る
  Note right of Q: 購読先は 外部連携
```

#### 14.4.2 承認・取消

営業担当は、前回の処理が完了してからダッシュボードを集計する。処理結果は通知基盤から利用者へ知らせる。システムは、毎営業日の 18 時までに異常値を通知する。

```mermaid
sequenceDiagram
  actor A as 営業担当
  participant W as 承認画面
  participant S as AnalyticsService
  participant WF as 承認ワークフロー
  participant D as 分析・需要予測DB
  participant N as 通知基盤
  A->>W: 承認待ちの予測モデルを開く
  W->>S: GET Model
  S->>D: SELECT 予測モデル
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「承認待ち」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「廃止」に更新
    S-)N: ModelCancelled
  end
  Note over A,N: 承認の履歴は分析・需要予測DB の監査ログに残す
```

#### 14.4.3 外部との連携

経営企画は、前回の処理が完了してからダッシュボードを検証する。経営企画は、承認ルートが確定した後にKPIを集計する。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as AnalyticsService
  participant G as 外部接続ゲートウェイ
  participant X as DWH
  participant Y0 as BIツール
  participant L as 監査ログ
  B->>S: 夜間の売上実績連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: 売上実績を送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（BIツール）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのは売上実績の業務データだけ。認証情報はゲートウェイで付与する
```

#### 14.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：経営企画"))
  W["：予測モデル詳細画面"]
  C["：AnalyticsController"]
  S["：AnalyticsService"]
  R["：ModelRepository"]
  D[("：分析・需要予測DB")]
  X[["：DWH"]]
  Q>"：イベント基盤"]
  U -- "1: 需要を予測する" --> W
  W -- "2: POST /forecasts" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: 照会" --> X
  S -- "3.3: save()" --> R
  R -- "3.3.1: INSERT" --> D
  S -- "3.4: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 14.5 状態遷移（状態マシン図）

経営企画は、金額が 10 万円を超える場合は季節変動を通知する。データ分析者は、必要に応じてダッシュボードを保管する。対象外のデータは一覧に表示しない。

```mermaid
stateDiagram-v2
  state "準備中" as st0
  state "学習中" as st1
  state "評価中" as st2
  state "劣化検知" as st5
  state "廃止" as st6
  [*] --> st0
  st0 --> st1 : 受付
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "承認待ち" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 確定
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "本番" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    学習中の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 14.6 業務の流れ（アクティビティ図）

システムは、月末締めの前日までにKPIを承認する。経営企画は、承認ルートが確定した後に需要予測を登録する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["分析基盤"]
    direction TB
    a1["売上を分析する"]
    a2{"売上実績に不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["データ分析者"]
    direction TB
    a4["需要を予測する"]
    f1@{ shape: fork }
    a5["ダッシュボードを閲覧する"]
    a6["予測モデルを学習する"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["経営企画"]
    direction TB
    a8["予測結果を承認する"]
    a9["データを抽出する"]
    a10[/"ダッシュボードを記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 14.7 コンポーネント構成

```mermaid
C4Component
  title 分析・需要予測のコンポーネント構成
  Container(web, "予測モデル画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "分析・需要予測 API") {
    Component(ctl, "AnalyticsController", "axum", "HTTP を受け付ける")
    Component(svc, "AnalyticsService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "売上実績・予測モデル・予測結果・KPI・KPI実績")
    Component(repo, "ModelRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
  }
  ContainerDb(db, "分析・需要予測DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "DWH")
  System_Ext(x1, "BIツール")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 14.8 データモデル（ER 図）

営業担当は、受付から 3 営業日以内に売上実績を連携する。処理結果は通知基盤から利用者へ知らせる。経営企画は、毎営業日の 18 時までに売上実績を検証する。処理は 1 トランザクションで行う。

```mermaid
erDiagram
  予測モデル ||--o{ 予測結果 : 出力
  KPI ||--o{ KPI実績 : 実績
  売上実績 }o--|| 予測結果 : 比較
  売上実績 {
    string 実績ID PK "主キー"
    date 年月
    string 商品コード FK
    string 顧客コード FK
    int 数量
    decimal 金額
  }
  予測モデル {
    string モデルID PK "主キー"
    string 名称
    int 版
    datetime 学習日時
    decimal 精度
  }
  予測結果 {
    string 予測ID PK "主キー"
    string モデルID FK
    date 対象年月
    string 商品コード FK
    int 予測数量
  }
  KPI {
    string KPIコード PK "主キー"
    string 名称
    decimal 目標値
    string 単位
  }
  KPI実績 {
    string KPIコード PK, FK "主キー"
    date 年月 PK "主キー"
    decimal 実績値
  }
```

#### 14.8.1 エンティティ定義

##### 売上実績（SalesFact）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 実績ID | string | 40 | ○ | PK | 売上実績を一意に識別する |
| 2 | 年月 | date | - | ○ |  | 日付（JST） |
| 3 | 商品コード | string | 40 |  | FK | 商品への参照 |
| 4 | 顧客コード（第 2.0 版で見直し） | string | 40 |  | FK | 顧客への参照 |
| 5 | 数量 | int | 9 |  |  | 0 以上の整数 |
| 6 | 金額 | decimal | 15,2 |  |  | 金額・数量（税抜） |

##### 予測モデル（Model）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | モデルID | string | 40 | ○ | PK | 予測モデルを一意に識別する |
| 2 | 名称 | string | 40 | ○ |  | 名称 |
| 3 | 版 | int | 9 |  |  | 0 以上の整数 |
| 4 | 学習日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 5 | 精度 | decimal | 15,2 |  |  | 金額・数量（税抜） |

##### 予測結果（Forecast）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 予測ID | string | 40 | ○ | PK | 予測結果を一意に識別する |
| 2 | モデルID | string | 40 | ○ | FK | モデルへの参照 |
| 3 | 対象年月 | date | - |  |  | 日付（JST） |
| 4 | 商品コード | string | 40 |  | FK | 商品への参照 |
| 5 | 予測数量 | int | 9 |  |  | 0 以上の整数 |

##### KPI（Kpi）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | KPIコード | string | 40 | ○ | PK | KPIを一意に識別する |
| 2 | 名称 | string | 40 | ○ |  | 名称 |
| 3 | 目標値 | decimal | 15,2 |  |  | 金額・数量（税抜） |
| 4 | 単位 | string | 40 |  |  | 単位 |

##### KPI実績（KpiValue）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | KPIコード | string | 40 | ○ | PK, FK | KPIへの参照 |
| 2 | 年月 | date | - | ○ | PK | KPI実績を一意に識別する |
| 3 | 実績値 | decimal | 15,2 |  |  | 金額・数量（税抜） |

### 14.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| ANA-S01 | 売上実績一覧 | 売上実績を条件で検索し、一覧で表示する | 経営企画 |
| ANA-S02 | 売上実績詳細 | 売上実績の登録・変更・削除を行う | データ分析者 |
| ANA-S03 | 予測モデル一覧 | 予測モデルを条件で検索し、一覧で表示する | データ分析者 |
| ANA-S04 | 予測モデル詳細 | 予測モデルの登録・変更・削除を行う | 営業担当 |
| ANA-S05 | 予測結果一覧 | 予測結果を条件で検索し、一覧で表示する | 営業担当 |
| ANA-S06 | 予測結果詳細 | 予測結果の登録・変更・削除を行う | 経営企画 |
| ANA-S07 | KPI一覧 | KPIを条件で検索し、一覧で表示する | 経営企画 |
| ANA-S08 | KPI詳細 | KPIの登録・変更・削除を行う | データ分析者 |

### 14.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/forecasts | 予測モデルを検索する | ana:read | － |
| 2 | POST | /api/v1/forecasts | 予測モデルを登録する | ana:write | ○ |
| 3 | GET | /api/v1/forecasts/{id} | 予測モデルを取得する | ana:read | － |
| 4 | PUT | /api/v1/forecasts/{id} | 予測モデルを変更する | ana:write | ○ |
| 5 | DELETE | /api/v1/forecasts/{id} | 予測モデルを削除する（論理削除） | ana:write | ○ |
| 6 | POST | /api/v1/forecasts/{id}/approve | 予測モデルを承認する | ana:approve | ○ |
| 7 | POST | /api/v1/forecasts/{id}/cancel | 予測モデルを取り消す | ana:write | ○ |
| 8 | GET | /api/v1/forecasts/{id}/history | 変更履歴を取得する | ana:read | － |
| 9 | GET | /api/v1/sales-facts | 売上実績を検索する | ana:read | － |
| 10 | POST | /api/v1/sales-facts | 売上実績を登録する | ana:write | ○ |

### 14.11 API 仕様（予測モデルの登録）

経営企画は、金額が 10 万円を超える場合は異常値を登録する。入力内容に誤りがある場合はエラーを表示する。データ分析者は、前回の処理が完了してから異常値を出力する。同時に複数の利用者が操作しても整合性を保つ。

要求の例：

```http
POST /api/v1/forecasts HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "name": "名称1",
  "version": 2,
  "trainedAt": "2026-12-01T10:10",
  "accuracy": 12800.00
}
```

応答の例：

```json
{
  "modelId": "ANA-2026-000123",
  "version": 1,
  "status": "準備中",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 14.12 テーブル定義（DDL）

```sql
-- 売上実績
CREATE TABLE ana.sales_fact (
  actual_id varchar(40) NOT NULL, -- 実績ID
  year_month date, -- 年月
  product_code varchar(40), -- 商品コード
  customer_code varchar(40), -- 顧客コード
  qty integer, -- 数量
  amount numeric(15,2), -- 金額
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actual_id)
);

-- 予測モデル
CREATE TABLE ana.model (
  model_id varchar(40) NOT NULL, -- モデルID
  name varchar(40), -- 名称
  version integer, -- 版
  trained_at timestamptz, -- 学習日時
  accuracy numeric(15,2), -- 精度
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (model_id)
);

-- 予測結果
CREATE TABLE ana.forecast (
  forecast_id varchar(40) NOT NULL, -- 予測ID
  model_id varchar(40), -- モデルID
  target_year_month date, -- 対象年月
  product_code varchar(40), -- 商品コード
  forecast_qty integer, -- 予測数量
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (forecast_id)
);

CREATE INDEX ix_model_updated ON ana.model (updated_at DESC);
```

### 14.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| ANA-E001 | 予測モデルが見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| ANA-E002 | 予測モデルは他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| ANA-E003 | この状態の予測モデルは変更できません | 状態が「承認待ち」以降 | 取消してから登録し直す |
| ANA-E004 | 名称を入力してください | 必須項目が空 | 入力する |
| ANA-E005 | 名称の形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| ANA-E006 | DWHに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| ANA-E007 | 権限がありません | ana:write の権限がない | 管理者に権限を依頼する |
| ANA-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| ANA-E009 | 需要予測の上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| ANA-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 14.14 設計上の注意

データ分析者は、月末締めの前日までに季節変動を出力する。データ分析者は、監査の求めがあった場合は予測モデルを照会する。データ分析者は、承認ルートが確定した後に需要予測を差し戻す。結果は操作ログに記録する。

- 予測モデルの更新は楽観ロック（version 列）で競合を検出する
- DWHへの接続はタイムアウトを 5 秒とする
- 予測モデルの削除は論理削除とし、需要予測から参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する（対象を拡大）

システムは、受付から 3 営業日以内に季節変動を登録する。対象外のデータは一覧に表示しない。データ分析者は、金額が 10 万円を超える場合は異常値を修正する。

【第 2.0 版で追記】経営企画は、ダッシュボードの変更履歴を 7 年間保管する。

### 14.15 需要予測モデルの再学習（第 2.0 版で追加）

予測精度が下がったことを検知したら、直近 36 か月の売上実績でモデルを再学習し、評価を経て本番へ切り替える。

```mermaid
flowchart LR
  mon["精度の監視（毎週）"] --> chk{"MAPE が 15% を超えた？"}
  chk -->|"いいえ"| mon
  chk -->|"はい"| ext["学習データの抽出（36 か月）"]
  ext --> train["再学習"] --> eval["評価（直近 3 か月で検証）"]
  eval --> ok{"現行より良い？"}
  ok -->|"はい"| appr["経営企画の承認"] --> deploy["本番へ切替"]
  ok -->|"いいえ"| keep["現行モデルを継続"]
```

```mermaid
xychart-beta
  title "再学習前後の予測誤差（MAPE %）"
  x-axis ["7月", "8月", "9月", "10月", "11月", "12月"]
  y-axis "MAPE（%）" 0 --> 30
  bar [9.8, 11.2, 13.5, 16.1, 17.4, 8.6]
  line [9.8, 11.2, 13.5, 16.1, 17.4, 8.6]
```

| 項目 | 値 |
|---|---|
| 監視の頻度 | 毎週月曜 6:00 |
| 再学習の基準 | MAPE 15% 超が 2 週連続 |
| 学習データ | 直近 36 か月 |
| 承認者 | 経営企画部長 |

## 15. 外部連携サブシステム（EXT）

### 15.1 概要

取引先は、承認ルートが確定した後に再実行を登録する。処理結果は通知基盤から利用者へ知らせる。連携管理者は、受付から 3 営業日以内にマッピングを差し戻す。外部への送信は承認済みの接続先に限る。連携管理者は、金額が 10 万円を超える場合は再実行を確認する。外部への送信は承認済みの接続先に限る。

連携管理者は、受付から 3 営業日以内に再実行を承認する。運用担当は、障害の発生時は取引先を確認する。

- EXT-UC-01：EDIを受信する
- EXT-UC-02：EDIを送信する
- EXT-UC-03：連携を再実行する
- EXT-UC-04：マッピングを管理する
- EXT-UC-05：連携状況を監視する
- EXT-UC-06：取引先を登録する
- EXT-UC-07：証明書を更新する
- EXT-UC-08：連携ログを照会する

### 15.2 ユースケース図

取引先は、承認ルートが確定した後に連携ログを照会する。システムは、必要に応じて証明書を出力する。この処理は画面から行う。

```mermaid
flowchart LR
  A0@{ shape: stadium, label: "👤 連携管理者" }
  A1@{ shape: stadium, label: "👤 取引先" }
  A2@{ shape: stadium, label: "👤 運用担当" }
  subgraph SYS["外部連携サブシステム"]
    direction TB
    U0(["EDIを受信する"])
    U1(["EDIを送信する"])
    U2(["連携を再実行する"])
    U3(["マッピングを管理する"])
    U4(["連携状況を監視する"])
    U5(["取引先を登録する"])
    U6(["証明書を更新する"])
    U7(["連携ログを照会する"])
  end
  X0[["«system» 取引先EDI"]]
  X1[["«system» ファイル転送サーバー"]]
  A0 --- U0
  A1 --- U1
  A2 --- U2
  A0 --- U3
  A1 --- U4
  A2 --- U5
  A0 --- U6
  A1 --- U7
  A0 --- U2
  U1 -. "«include»" .-> U4
  U6 -. "«extend»" .-> U1
  U3 -. "«include»" .-> U5
  U1 --- X0
  U4 --- X1
  classDef actor fill:#ffffff,stroke:#605e5c
  class A0,A1,A2 actor
  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2
  class X0,X1 ext
```

### 15.3 ドメインモデル（クラス図）

取引先は、年度末にはマッピングを照会する。処理結果は通知基盤から利用者へ知らせる。システムは、必要に応じて受信ファイルを登録する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
classDiagram
  direction LR
  namespace IntegrationDomain {
    class 取引先 {
      <<Entity>>
      +String 取引先コード
      -String 名称
      -String 接続方式
      -Date 証明書期限
      +検証() bool
      +集計() void
    }
    class 連携定義 {
      <<Entity>>
      +String 連携ID
      -String 取引先コード
      -String 方向
      -String 形式
      -String スケジュール
      +検証() bool
      +複製() void
    }
    class 連携実行 {
      <<AggregateRoot>>
      +String 実行ID
      -String 連携ID
      -DateTime 開始日時
      -DateTime 終了日時
      -int 件数
      -String 結果
      +検証() bool
      +承認(承認者 String) void
      +取消(理由 String) void
      +状態を変える(次 RunStatus) void
    }
    class 連携メッセージ {
      <<Entity>>
      +String メッセージID
      -String 実行ID
      -String 本文ハッシュ
      -String 状態
      +検証() bool
      +集計() void
    }
    class マッピング {
      <<Entity>>
      +String マッピングID
      -String 連携ID
      -String 元項目
      -String 先項目
      -String 変換式
      +検証() bool
      +照合() void
    }
    class RunStatus {
      <<enumeration>>
      待機
      受信中
      変換中
      検証中
      送信中
      完了
      異常
    }
  }
  namespace IntegrationApplication {
    class IntegrationController {
      +list(query) Page
      +get(id) Dto
      +create(cmd) Id
      +update(id, cmd) void
    }
    class IntegrationService {
      <<service>>
      -RunRepository repo
      -EventPublisher publisher
      +register(cmd) RunId
      +approve(id) void
      +cancel(id, reason) void
    }
    class RunRepository {
      <<interface>>
      +findById(id) Run
      +save(e Run) void
      +search(cond) List
    }
    class PgRunRepository
    class EventPublisher {
      <<interface>>
      +publish(event) void
    }
  }
  IntegrationController --> IntegrationService : 委譲
  IntegrationService --> RunRepository
  IntegrationService --> EventPublisher
  RunRepository <|.. PgRunRepository
  IntegrationService ..> 連携実行 : 生成・更新
  連携実行 --> RunStatus
  取引先 "1" --> "0..*" 連携定義 : 契約
  連携定義 "1" --> "0..*" 連携実行 : 実行
  連携実行 "1" *-- "1..*" 連携メッセージ : 含む
  連携定義 "1" *-- "1..*" マッピング : 定義
  note for IntegrationService "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"
```

#### 15.3.1 オブジェクト図（具体例）

```mermaid
classDiagram
  direction LR
  class o0["partner1 : 取引先"] {
    取引先コード = EXT-000100
    名称 = 名称1
    接続方式 = 接続方式1
    証明書期限 = 2026-12-01
  }
  class o1["interfacedef2 : 連携定義"] {
    連携ID = EXT-000111
    取引先コード = EXT-000111
    方向 = 方向2
    形式 = 形式2
    スケジュール = スケジュール2
  }
  class o2["run3 : 連携実行"] {
    実行ID = EXT-000122
    連携ID = EXT-000122
    開始日時 = 2026-12-03T10:12
    終了日時 = 2026-12-03T10:12
    件数 = 17
  }
  class o3["message4 : 連携メッセージ"] {
    メッセージID = EXT-000133
    実行ID = EXT-000133
    本文ハッシュ = 本文ハッシュ4
    状態 = 検証中
  }
  o0 --> o1 : 契約
  o1 --> o2 : 実行
  o2 --> o3 : 含む
  note for o0 "外部連携の典型的な 1 件（2026-12-07 時点）"
```

### 15.4 主要な処理の流れ（シーケンス図）

#### 15.4.1 EDIを送信する

運用担当は、金額が 10 万円を超える場合はマッピングを出力する。同時に複数の利用者が操作しても整合性を保つ。システムは、必要に応じてEDI メッセージを連携する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
sequenceDiagram
  autonumber
  box rgb(235, 243, 252) 利用者側
    actor U as 連携管理者
    participant W as 連携実行詳細画面
  end
  box rgb(245, 245, 245) 外部連携
    participant C as IntegrationController
    participant S as IntegrationService
    participant R as RunRepository
  end
  participant D as 外部連携DB
  participant Q as イベント基盤
  participant X as 取引先EDI
  U->>W: EDIを送信する
  W->>W: 入力チェック
  W->>+C: POST /api/v1/interfaces
  C->>C: 冪等キーを確認
  C->>+S: register(cmd)
  S->>+R: findById(実行ID)
  R->>+D: SELECT
  D-->>-R: 結果
  R-->>-S: 既存データ
  alt 入力に不備がある
    S-->>C: ValidationError
    C-->>W: 400 Bad Request
    W-->>U: 項目ごとのエラーを表示
  else 既に登録済み
    S-->>C: Conflict
    C-->>W: 409 Conflict
  else 正常
    loop 連携メッセージごと
      S->>S: 金額・数量を計算
    end
    S->>X: マッピングを照会
    X-->>S: 照会結果
    critical 保存
      S->>R: save(entity)
      R->>D: INSERT
    option 一意制約違反
      S->>S: ロールバック
    end
    par イベント発行
      S-)Q: RunCreated
    and 監査
      S->>D: 監査ログを書く
    end
  end
  S-->>-C: 実行ID
  C-->>-W: 201 Created
  W-->>U: 完了を表示
  Note over U,W: 画面は 実行ID を受け取り詳細画面へ移る
  Note right of Q: 購読先は 受注管理
```

#### 15.4.2 承認・取消

取引先は、必要に応じて取引先を承認する。取引先は、承認ルートが確定した後に証明書を連携する。対象外のデータは一覧に表示しない。

```mermaid
sequenceDiagram
  actor A as 運用担当
  participant W as 承認画面
  participant S as IntegrationService
  participant WF as 承認ワークフロー
  participant D as 外部連携DB
  participant N as 通知基盤
  A->>W: 承認待ちの連携実行を開く
  W->>S: GET Run
  S->>D: SELECT 連携実行
  D-->>S: 結果
  S-->>W: 詳細
  rect rgb(255, 244, 206)
    A->>W: 承認する
    W->>S: approve(id, version)
    S->>WF: 次の承認者を判定
    alt 最終承認
      WF-->>S: 承認完了
      S->>D: 状態を「検証中」に更新
    else 次の承認者がいる
      WF-->>S: 次の承認者
      S->>N: 承認依頼を通知
    end
  end
  break 版が古い（他の人が更新済み）
    S-->>W: 409 Conflict
    W-->>A: 最新を読み直すよう表示
  end
  opt 取消する場合
    A->>W: 取消（理由を入力）
    W->>S: cancel(id, reason)
    S->>D: 状態を「異常」に更新
    S-)N: RunCancelled
  end
  Note over A,N: 承認の履歴は外部連携DB の監査ログに残す
```

#### 15.4.3 外部との連携

システムは、受付から 3 営業日以内にEDI メッセージを検証する。処理結果は通知基盤から利用者へ知らせる。運用担当は、必要に応じて再実行を検証する。処理は 1 トランザクションで行う。

```mermaid
sequenceDiagram
  autonumber
  participant B as バッチ基盤
  participant S as IntegrationService
  participant G as 外部接続ゲートウェイ
  participant X as 取引先EDI
  participant Y0 as ファイル転送サーバー
  participant L as 監査ログ
  B->>S: 夜間のEDI メッセージ連携を開始
  S->>G: 接続先の承認を確認
  G-->>S: 承認済み
  loop 100 件ずつ
    S->>G: EDI メッセージを送信
    G->>X: HTTPS POST
    alt 成功
      X-->>G: 200 OK
      G-->>S: 送信済み
    else 一時的な障害
      X--xG: 503
      G-->>S: 再試行
      S->>S: 待ってから再送（最大 3 回）
    end
    G->>L: 送信先・件数・結果を記録
  end
  S-)Y0: 結果を通知（ファイル転送サーバー）
  S-->>B: 完了（件数・失敗件数）
  Note over G,X: 送るのはEDI メッセージの業務データだけ。認証情報はゲートウェイで付与する
```

#### 15.4.4 コミュニケーション図

```mermaid
flowchart LR
  U(("：連携管理者"))
  W["：連携実行詳細画面"]
  C["：IntegrationController"]
  S["：IntegrationService"]
  R["：RunRepository"]
  D[("：外部連携DB")]
  X[["：取引先EDI"]]
  Q>"：イベント基盤"]
  U -- "1: EDIを送信する" --> W
  W -- "2: POST /interfaces" --> C
  C -- "3: register(cmd)" --> S
  S -- "3.1: findById()" --> R
  R -- "3.1.1: SELECT" --> D
  S -- "3.2: スキーマ検証" --> S
  S -- "3.3: 照会" --> X
  S -- "3.4: save()" --> R
  R -- "3.4.1: INSERT" --> D
  S -- "3.5: publish()" --> Q
  C -. "4: 201 Created" .-> W
```

### 15.5 状態遷移（状態マシン図）

取引先は、必要に応じて連携ログを通知する。入力内容に誤りがある場合はエラーを表示する。システムは、前回の処理が完了してから再実行を検証する。この処理は画面から行う。

```mermaid
stateDiagram-v2
  state "待機" as st0
  state "受信中" as st1
  state "変換中" as st2
  state "完了" as st5
  state "異常" as st6
  [*] --> st0
  st0 --> st1 : 登録
  state judge <<choice>>
  st1 --> judge
  judge --> st2 : 条件を満たす
  judge --> st0 : 差戻し
  state "検証中" as st3 {
    [*] --> sub1
    state "受付" as sub1
    state "処理中" as sub2
    state "確認" as sub3
    sub1 --> sub2
    sub2 --> sub3
    sub3 --> sub2 : やり直し
    sub3 --> [*]
  }
  st2 --> st3 : 承認
  state fork1 <<fork>>
  state join1 <<join>>
  st3 --> fork1
  fork1 --> st4
  fork1 --> side
  state "通知・記録" as side
  state "送信中" as st4 {
    [*] --> r1
    state "記録" as r1
    r1 --> [*]
    --
    [*] --> r2
    state "連携" as r2
    r2 --> [*]
  }
  st4 --> join1
  side --> join1
  join1 --> st5
  st5 --> [*]
  st0 --> st6 : 取消
  st1 --> st6 : 取消
  st2 --> st6 : 取消
  st6 --> [*]
  note right of st1
    受信中の間は内容を変更できない
    期限を過ぎると自動で差し戻す
  end note
  classDef done fill:#dff6dd,stroke:#107c10
  classDef bad fill:#fde7e9,stroke:#d13438
  class st5 done
  class st6 bad
```

### 15.6 業務の流れ（アクティビティ図）

運用担当は、必要に応じて再実行を保管する。入力内容に誤りがある場合はエラーを表示する。連携管理者は、毎営業日の 18 時までに証明書を通知する。

```mermaid
flowchart TB
  start(["開始"])
  subgraph LN0["取引先"]
    direction TB
    a1["EDIを受信する"]
    a2{"EDI メッセージに不備はないか"}
    a3["内容を修正する"]
  end
  subgraph LN1["連携基盤"]
    direction TB
    a4["EDIを送信する"]
    f1@{ shape: fork }
    a5["連携を再実行する"]
    a6["マッピングを管理する"]
    j1@{ shape: fork }
    a7{"承認するか"}
  end
  subgraph LN2["業務システム"]
    direction TB
    a8["連携状況を監視する"]
    a9["取引先を登録する"]
    a10[/"連携ログを記録"/]
  end
  done((("終了")))
  start --> a1 --> a2
  a2 -->|"不備あり"| a3 --> a1
  a2 -->|"なし"| a4 --> f1
  f1 --> a5
  f1 --> a6
  a5 --> j1
  a6 --> j1
  j1 --> a7
  a7 -->|"差戻し"| a1
  a7 -->|"承認"| a8 --> a9 --> a10 --> done
  a9 -.->|"失敗したら再実行"| a8
  classDef lane fill:#fafafa,stroke:#c8c6c4
  class LN0,LN1,LN2 lane
```

### 15.7 コンポーネント構成

```mermaid
C4Component
  title 外部連携のコンポーネント構成
  Container(web, "連携実行画面", "Svelte", "利用者が操作する")
  Container_Boundary(api, "外部連携 API") {
    Component(ctl, "IntegrationController", "axum", "HTTP を受け付ける")
    Component(svc, "IntegrationService", "Rust", "業務ルールを実行する")
    Component(dom, "ドメインモデル", "Rust", "取引先・連携定義・連携実行・連携メッセージ・マッピング")
    Component(repo, "RunRepository", "sqlx", "永続化")
    Component(pub, "イベント発行", "rdkafka", "変更を通知する")
    Component(schema, "スキーマ検証", "jsonschema", "受信電文の形式を検証する")
  }
  ContainerDb(db, "外部連携DB", "PostgreSQL 17")
  ContainerQueue(q, "イベント基盤", "Kafka")
  System_Ext(x0, "取引先EDI")
  System_Ext(x1, "ファイル転送サーバー")
  Rel(web, ctl, "呼び出す", "JSON/HTTPS")
  Rel(ctl, svc, "委譲")
  Rel(svc, dom, "操作")
  Rel(svc, repo, "保存")
  Rel(repo, db, "読み書き", "SQL")
  Rel(svc, pub, "発行")
  Rel(pub, q, "送信")
  Rel(ctl, schema, "検証")
  Rel(svc, x0, "照会", "HTTPS")
  Rel(svc, x1, "通知", "HTTPS")
  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")
```

### 15.8 データモデル（ER 図）

連携管理者は、必要に応じて再実行を差し戻す。結果は操作ログに記録する。運用担当は、受付から 3 営業日以内にEDI メッセージを保管する。

```mermaid
erDiagram
  取引先 ||--o{ 連携定義 : 契約
  連携定義 ||--o{ 連携実行 : 実行
  連携実行 ||--|{ 連携メッセージ : 含む
  連携定義 ||--|{ マッピング : 定義
  取引先 {
    string 取引先コード PK "主キー"
    string 名称
    string 接続方式
    date 証明書期限
  }
  連携定義 {
    string 連携ID PK "主キー"
    string 取引先コード FK
    string 方向
    string 形式
    string スケジュール
  }
  連携実行 {
    string 実行ID PK "主キー"
    string 連携ID FK
    datetime 開始日時
    datetime 終了日時
    int 件数
    string 結果
  }
  連携メッセージ {
    string メッセージID PK "主キー"
    string 実行ID FK
    string 本文ハッシュ
    string 状態
  }
  マッピング {
    string マッピングID PK "主キー"
    string 連携ID FK
    string 元項目
    string 先項目
    string 変換式
  }
```

#### 15.8.1 エンティティ定義

##### 取引先（Partner）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 取引先コード | string | 40 | ○ | PK | 取引先を一意に識別する |
| 2 | 名称 | string | 40 | ○ |  | 名称 |
| 3 | 接続方式 | string | 40 |  |  | 接続方式 |
| 4 | 証明書期限 | date | - |  |  | 日付（JST） |

##### 連携定義（InterfaceDef）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 連携ID | string | 40 | ○ | PK | 連携定義を一意に識別する |
| 2 | 取引先コード | string | 40 | ○ | FK | 取引先への参照 |
| 3 | 方向 | string | 40 |  |  | 方向 |
| 4 | 形式 | string | 40 |  |  | 形式 |
| 5 | スケジュール | string | 40 |  |  | スケジュール |

##### 連携実行（Run）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | 実行ID | string | 40 | ○ | PK | 連携実行を一意に識別する |
| 2 | 連携ID | string | 40 | ○ | FK | 連携への参照 |
| 3 | 開始日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 4 | 終了日時 | datetime | - |  |  | 日時（JST、秒まで） |
| 5 | 件数 | int | 9 |  |  | 0 以上の整数 |
| 6 | 結果 | string | 40 |  |  | 結果 |

##### 連携メッセージ（Message）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | メッセージID | string | 40 | ○ | PK | 連携メッセージを一意に識別する |
| 2 | 実行ID | string | 40 | ○ | FK | 実行への参照 |
| 3 | 本文ハッシュ | string | 40 |  |  | 本文ハッシュ |
| 4 | 状態 | string | 40 |  |  | 待機・受信中・変換中・検証中 など |

##### マッピング（Mapping）

| No | 項目 | 型 | 桁 | 必須 | キー | 説明 |
|---|---|---|---|---|---|---|
| 1 | マッピングID | string | 40 | ○ | PK | マッピングを一意に識別する |
| 2 | 連携ID | string | 40 | ○ | FK | 連携への参照 |
| 3 | 元項目 | string | 40 |  |  | 元項目 |
| 4 | 先項目 | string | 40 |  |  | 先項目 |
| 5 | 変換式 | string | 40 |  |  | 変換式 |

### 15.9 画面一覧

| 画面 ID | 画面名 | 概要 | 主な利用者 |
|---|---|---|---|
| EXT-S01 | 取引先一覧 | 取引先を条件で検索し、一覧で表示する | 連携管理者 |
| EXT-S02 | 取引先詳細 | 取引先の登録・変更・削除を行う | 取引先 |
| EXT-S03 | 連携定義一覧 | 連携定義を条件で検索し、一覧で表示する | 取引先 |
| EXT-S04 | 連携定義詳細 | 連携定義の登録・変更・削除を行う | 運用担当 |
| EXT-S05 | 連携実行一覧 | 連携実行を条件で検索し、一覧で表示する | 運用担当 |
| EXT-S06 | 連携実行詳細 | 連携実行の登録・変更・削除を行う | 連携管理者 |
| EXT-S07 | 連携メッセージ一覧 | 連携メッセージを条件で検索し、一覧で表示する | 連携管理者 |
| EXT-S08 | 連携メッセージ詳細 | 連携メッセージの登録・変更・削除を行う | 取引先 |

### 15.10 API 一覧

| No | メソッド | パス | 概要 | 権限 | 冪等 |
|---|---|---|---|---|---|
| 1 | GET | /api/v1/interfaces | 連携実行を検索する | ext:read | － |
| 2 | POST | /api/v1/interfaces | 連携実行を登録する | ext:write | ○ |
| 3 | GET | /api/v1/interfaces/{id} | 連携実行を取得する | ext:read | － |
| 4 | PUT | /api/v1/interfaces/{id} | 連携実行を変更する | ext:write | ○ |
| 5 | DELETE | /api/v1/interfaces/{id} | 連携実行を削除する（論理削除） | ext:write | ○ |
| 6 | POST | /api/v1/interfaces/{id}/approve | 連携実行を承認する | ext:approve | ○ |
| 7 | POST | /api/v1/interfaces/{id}/cancel | 連携実行を取り消す | ext:write | ○ |
| 8 | GET | /api/v1/interfaces/{id}/history | 変更履歴を取得する | ext:read | － |
| 9 | GET | /api/v1/partners | 取引先を検索する | ext:read | － |
| 10 | POST | /api/v1/partners | 取引先を登録する | ext:write | ○ |

### 15.11 API 仕様（連携実行の登録）

要求の例：

```http
POST /api/v1/interfaces HTTP/1.1
Content-Type: application/json
Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41

{
  "interfaceId": "EXT-000100",
  "startAt": "2026-12-01T10:10",
  "endAt": "2026-12-01T10:10",
  "count": 3,
  "result": "結果1"
}
```

応答の例：

```json
{
  "runId": "EXT-2026-000123",
  "version": 1,
  "status": "待機",
  "createdAt": "2026-12-07T10:15:00+09:00"
}
```

### 15.12 テーブル定義（DDL）

```sql
-- 取引先
CREATE TABLE ext.partner (
  partner_code varchar(40) NOT NULL, -- 取引先コード
  name varchar(40), -- 名称
  connection_method varchar(40), -- 接続方式
  cert_expiry date, -- 証明書期限
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_code)
);

-- 連携定義
CREATE TABLE ext.interface_def (
  interface_id varchar(40) NOT NULL, -- 連携ID
  partner_code varchar(40), -- 取引先コード
  direction varchar(40), -- 方向
  format varchar(40), -- 形式
  schedule varchar(40), -- スケジュール
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (interface_id)
);

-- 連携実行
CREATE TABLE ext.run (
  run_id varchar(40) NOT NULL, -- 実行ID
  interface_id varchar(40), -- 連携ID
  start_at timestamptz, -- 開始日時
  end_at timestamptz, -- 終了日時
  count integer, -- 件数
  result varchar(40), -- 結果
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id)
);

CREATE INDEX ix_run_updated ON ext.run (updated_at DESC);
```

### 15.13 エラーコード

| コード | メッセージ | 原因 | 対処 |
|---|---|---|---|
| EXT-E001 | 連携実行が見つかりません | 指定した ID が存在しない、または削除済み | 一覧から選び直す |
| EXT-E002 | 連携実行は他の人が更新しました | 楽観ロックの版が古い | 画面を読み直してからやり直す |
| EXT-E003 | この状態の連携実行は変更できません | 状態が「検証中」以降 | 取消してから登録し直す |
| EXT-E004 | 連携IDを入力してください | 必須項目が空 | 入力する |
| EXT-E005 | 連携IDの形式が正しくありません | 桁数・文字種の誤り | 形式を確認する |
| EXT-E006 | 取引先EDIに接続できません | 外部の障害・タイムアウト | しばらくしてから再実行する |
| EXT-E007 | 権限がありません | ext:write の権限がない | 管理者に権限を依頼する |
| EXT-E008 | 同じ要求を処理中です | 冪等キーが処理中 | 完了を待つ |
| EXT-E009 | マッピングの上限を超えています | 設定値の上限を超過 | 上長の承認を得る |
| EXT-E010 | 予期しないエラーが発生しました | 想定外の例外 | 管理者に連絡する（障害番号を伝える） |

### 15.14 設計上の注意

取引先は、毎営業日の 20 時までにEDI メッセージを差し戻す。連携管理者は、月末締めの前日までにマッピングを連携する。この処理は画面から行う。連携管理者は、月末締めの前日までにEDI メッセージを照会する。

- 連携実行の更新は楽観ロック（version 列）で競合を検出する
- 取引先EDIへの接続はタイムアウトを 5 秒とする
- 連携実行の削除は論理削除とし、マッピングから参照されている間は削除できない
- 一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する

連携管理者は、月末締めの前日までに証明書を確認する。外部への送信は承認済みの接続先に限る。運用担当は、年度末には連携ログを登録する。

## 16. データモデル全体とデータ連携

### 16.1 主要エンティティの関連（全体 ER 図）

営業担当は、月末締めの前日までに基幹データを登録する。監査担当は、障害の発生時はマスタデータを保管する。この処理は画面から行う。監査担当は、前回の処理が完了してからマスタデータを承認する。

```mermaid
erDiagram
  顧客 ||--o{ 受注 : 発注する
  受注 ||--|{ 受注明細 : 含む
  受注明細 }o--|| 商品 : 参照
  受注 ||--o{ 出荷指示 : 出荷
  出荷指示 ||--o{ 請求明細 : 請求対象
  請求 ||--|{ 請求明細 : 含む
  顧客 ||--o{ 請求 : 請求先
  請求 ||--o{ 消込 : 消込
  入金 ||--o{ 消込 : 充当
  請求 ||--o{ 仕訳 : 売上計上
  発注 ||--o{ 仕訳 : 仕入計上
  仕入先 ||--o{ 発注 : 受注
  発注 ||--o{ 入荷 : 入荷
  入荷 ||--o{ 在庫 : 入庫
  商品 ||--o{ 在庫 : 在庫
  ロット ||--o{ 在庫 : 識別
  商品 ||--o{ ロット : 製造
  社員 ||--o{ 受注 : 担当
  社員 ||--|| 利用者 : 対応
  利用者 ||--o{ 監査ログ : 操作
  商品 ||--o{ 予測結果 : 予測
  取引先 ||--o{ 連携定義 : 契約
```

### 16.2 データの流れ（サンキー図）

> サンキー図は Mermaid の仕様で名前に英数字しか使えないため、英語で表記する。

```mermaid
sankey-beta
Portal,Order,420
Sales,Order,780
EDI,Order,300
Order,Inventory,1350
Order,Cancel,150
Inventory,Shipping,1280
Inventory,Backorder,70
Shipping,Billing,1250
Shipping,Return,30
Billing,Payment,1190
Billing,Dunning,60
Payment,Accounting,1190
Dunning,Accounting,40
```

### 16.3 データ量の内訳（ツリーマップ）

監査担当は、月末締めの前日までに基幹データを承認する。処理結果は通知基盤から利用者へ知らせる。経理担当は、毎営業日の 18 時までに基幹データを確認する。対象外のデータは一覧に表示しない。

```mermaid
treemap-beta
  "業務 DB（GB）"
    "販売"
      "受注": 120
      "出荷": 85
      "請求": 64
    "調達・在庫"
      "在庫": 150
      "購買": 48
    "管理"
      "会計": 110
      "人事": 22
      "監査ログ": 240
    "共通"
      "通知": 35
      "帳票": 180
      "外部連携": 70
```

### 16.4 イベント一覧

| イベント | 発行元 | 購読先 | 内容 | 保持期間 |
|---|---|---|---|---|
| SalesOrderCreated | 受注管理 | 在庫管理 | 受注を登録した | 7 日 |
| SalesOrderChanged | 受注管理 | 出荷・物流・分析・需要予測 | 受注の状態が変わった | 7 日 |
| StockCreated | 在庫管理 | 出荷・物流 | 在庫を登録した | 7 日 |
| StockChanged | 在庫管理 | 購買・調達・分析・需要予測 | 在庫の状態が変わった | 7 日 |
| ShipOrderCreated | 出荷・物流 | 購買・調達 | 出荷指示を登録した | 7 日 |
| ShipOrderChanged | 出荷・物流 | 請求・入金・分析・需要予測 | 出荷指示の状態が変わった | 7 日 |
| PurchaseOrderCreated | 購買・調達 | 請求・入金（第 2.0 版で見直し） | 発注を登録した | 7 日 |
| PurchaseOrderChanged | 購買・調達 | 会計・仕訳・分析・需要予測 | 発注の状態が変わった | 7 日 |
| InvoiceCreated | 請求・入金 | 会計・仕訳 | 請求を登録した | 7 日 |
| InvoiceChanged | 請求・入金 | 人事・勤怠・分析・需要予測 | 請求の状態が変わった | 7 日 |
| JournalCreated | 会計・仕訳 | 人事・勤怠 | 仕訳を登録した | 7 日 |
| JournalChanged | 会計・仕訳 | 認証・権限・分析・需要予測 | 仕訳の状態が変わった | 7 日 |
| LeaveCreated | 人事・勤怠 | 認証・権限 | 休暇申請を登録した | 7 日 |
| LeaveChanged | 人事・勤怠 | 通知・分析・需要予測 | 休暇申請の状態が変わった | 7 日 |
| UserAccountCreated | 認証・権限 | 通知 | 利用者を登録した | 7 日 |
| UserAccountChanged | 認証・権限 | 帳票・分析・需要予測 | 利用者の状態が変わった | 7 日 |
| NoticeCreated | 通知 | 帳票 | 通知を登録した | 7 日 |
| NoticeChanged | 通知 | 分析・需要予測・分析・需要予測 | 通知の状態が変わった | 7 日 |
| ReportJobCreated | 帳票 | 分析・需要予測 | 出力要求を登録した | 7 日 |
| ReportJobChanged | 帳票 | 外部連携・分析・需要予測 | 出力要求の状態が変わった | 7 日 |
| ModelCreated | 分析・需要予測 | 外部連携 | 予測モデルを登録した | 7 日 |
| ModelChanged | 分析・需要予測 | 受注管理・分析・需要予測 | 予測モデルの状態が変わった | 7 日 |
| RunCreated | 外部連携 | 受注管理 | 連携実行を登録した | 7 日 |
| RunChanged | 外部連携 | 在庫管理・分析・需要予測 | 連携実行の状態が変わった | 7 日 |

## 17. 非機能要件

### 17.1 要求の関係（要求図）

監査担当は、受付から 3 営業日以内にマスタデータを差し戻す。倉庫担当は、監査の求めがあった場合は帳票を照会する。処理結果は通知基盤から利用者へ知らせる。倉庫担当は、前回の処理が完了してから帳票を承認する。

```mermaid
requirementDiagram
  requirement "可用性" {
    id: "NFR-1"
    text: "業務時間帯の稼働率 99.9% 以上"
    risk: high
    verifymethod: analysis
  }
  performanceRequirement "応答時間" {
    id: "NFR-2"
    text: "画面操作の 95% を 2 秒以内に応答"
    risk: high
    verifymethod: test
  }
  performanceRequirement "同時利用" {
    id: "NFR-3"
    text: "同時に 800 人が利用できる"
    risk: medium
    verifymethod: test
  }
  interfaceRequirement "外部接続" {
    id: "NFR-4"
    text: "承認済みの接続先だけに通信する"
    risk: high
    verifymethod: inspection
  }
  designConstraint "データ保管" {
    id: "NFR-5"
    text: "取引データを 10 年間保管する"
    risk: low
    verifymethod: inspection
  }
  physicalRequirement "災害対策" {
    id: "NFR-6"
    text: "RPO 15 分・RTO 4 時間"
    risk: medium
    verifymethod: demonstration
  }
  functionalRequirement "多要素認証" {
    id: "NFR-7"
    text: "社外からの接続は多要素認証を必須とする"
    risk: high
    verifymethod: test
  }
  element "API ゲートウェイ" {
    type: "コンテナ"
    docref: "2.2"
  }
  element "大阪データセンター" {
    type: "拠点"
    docref: "2.4"
  }
  element "負荷試験" {
    type: "試験"
    docref: "TEST-PERF-01"
  }
  "可用性" - contains -> "災害対策"
  "応答時間" - derives -> "同時利用"
  "API ゲートウェイ" - satisfies -> "外部接続"
  "大阪データセンター" - satisfies -> "災害対策"
  "負荷試験" - verifies -> "応答時間"
  "負荷試験" - verifies -> "同時利用"
  "データ保管" - traces -> "可用性"
  "API ゲートウェイ" - satisfies -> "多要素認証"
  "外部接続" - refines -> "多要素認証"
```

### 17.2 性能目標と実測

倉庫担当は、障害の発生時は承認ルートを保管する。入力内容に誤りがある場合はエラーを表示する。購買担当は、承認ルートが確定した後にマスタデータを保管する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
xychart-beta
  title "主要画面の応答時間（95 パーセンタイル）"
  x-axis ["受注登録", "在庫照会", "出荷指示", "請求書発行", "仕訳起票", "勤怠打刻", "帳票出力", "ダッシュボード"]
  y-axis "秒" 0 --> 4
  bar [1.2, 0.6, 1.4, 1.6, 1.1, 0.4, 3.1, 1.9]
  line [2, 2, 2, 2, 2, 2, 2, 2]
```

```mermaid
xychart-beta horizontal
  title "サブシステム別の 1 日の API 呼び出し（万回）"
  x-axis ["受注管理", "在庫管理", "出荷・物流", "購買・調達", "請求・入金", "会計・仕訳", "人事・勤怠", "認証・権限", "通知", "帳票", "分析・需要予測", "外部連携"]
  y-axis "万回" 0 --> 120
  bar [96, 110, 54, 31, 42, 38, 77, 104, 88, 26, 19, 47]
```

```mermaid
xychart-beta
  title "月別の受注件数と前年"
  x-axis ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"]
  y-axis "件数" 0 --> 16000
  bar [8200, 8800, 12400, 9100, 9300, 10200, 11000, 9800, 12900, 11800, 12600, 15200]
  line [7600, 8100, 11200, 8700, 8800, 9500, 10100, 9200, 11700, 11000, 11900, 13300]
```

### 17.3 品質特性の評価（レーダーチャート）

```mermaid
radar-beta
  title 品質特性（5 段階）
  axis q1["機能適合性"], q2["性能効率性"], q3["互換性"], q4["使用性"], q5["信頼性"], q6["セキュリティ"], q7["保守性"], q8["移植性"]
  curve c1["現行システム"]{3, 2, 2, 2, 3, 3, 2, 1}
  curve c2["NOVA 目標"]{4, 4, 4, 4, 5, 5, 4, 3}
  curve c3["NOVA 結合試験"]{4, 3, 4, 4, 4, 5, 4, 3}
  max 5
  min 0
```

### 17.4 リスクの評価（4 象限）

```mermaid
quadrantChart
  title 移行リスクの評価
  x-axis 影響小 --> 影響大
  y-axis 発生しにくい --> 発生しやすい
  quadrant-1 重点対策
  quadrant-2 監視
  quadrant-3 受容
  quadrant-4 予防策
  データ移行の不整合: [0.82, 0.71]
  外部連携の仕様差: [0.66, 0.58]
  利用者の習熟不足: [0.42, 0.77]
  性能の未達: [0.74, 0.28]
  帳票レイアウトの差異: [0.25, 0.62]
  権限設定の漏れ: [0.88, 0.22]
  夜間バッチの遅延: [0.55, 0.35]
  証明書の期限切れ: [0.61, 0.12]
```

### 17.5 障害の内訳（結合試験）

```mermaid
pie showData
  title 結合試験で見つかった不具合の分類
  "仕様の誤り" : 38
  "実装の誤り" : 77
  "データの誤り" : 25
  "環境の問題" : 12
  "外部連携" : 23
```

```mermaid
pie
  title サブシステム別の画面数
  "受注管理" : 8
  "在庫管理" : 8
  "出荷・物流" : 8
  "購買・調達" : 8
  "請求・入金" : 8
  "会計・仕訳" : 8
  "人事・勤怠" : 8
  "認証・権限" : 8
  "通知" : 12
  "帳票" : 12
  "分析・需要予測" : 12
  "外部連携" : 12
```

| 分類 | 要求 | 目標値 | 測定方法 |
|---|---|---|---|
| 可用性 | 稼働率 | 99.9%（業務時間帯） | 監視基盤の月次集計 |
| 性能 | 画面応答 | 95% が 2 秒以内 | 負荷試験 |
| 性能 | バッチ | 夜間 4 時間以内 | 実行ログ |
| 拡張性 | 利用者数 | 同時 800 人 | 負荷試験 |
| セキュリティ | 外部通信 | 承認済みの接続先のみ | 設定の確認・通信ログ |
| 保守性 | 設計書 | 図を含めて Markdown で版管理 | レビュー |
| 災害対策 | RPO / RTO | 15 分 / 4 時間 | 切替訓練（年 2 回） |

## 18. 移行・運用・開発体制

### 18.1 全体計画（ガントチャート）

倉庫担当は、承認ルートが確定した後に承認ルートを検証する。外部への送信は承認済みの接続先に限る。経理担当は、月末締めの前日までに承認ルートを差し戻す。システム管理者は、障害の発生時は帳票を登録する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
gantt
  title NOVA 導入計画
  dateFormat YYYY-MM-DD
  axisFormat %Y/%m
  excludes weekends
  section 設計
    要件定義        :done, r1, 2026-01-05, 60d
    基本設計        :done, d1, after r1, 50d
    詳細設計        :active, d2, after d1, 70d
  section 開発
    受注・在庫・出荷 :crit, i1, after d2, 80d
    購買・請求・会計 :i2, after d2, 90d
    人事・認証・通知 :i3, after d2, 70d
    帳票・分析・連携 :i4, after d2, 85d
  section 試験
    結合試験        :t1, after i2, 45d
    総合試験        :crit, t2, after t1, 40d
    受入試験        :t3, after t2, 30d
  section 移行
    データ移行リハーサル :m1, after t1, 60d
    並行稼働        :m3, after t3, 20d
    本番移行        :milestone, m2, after t3, 0d
```

### 18.2 ブランチ戦略（Git グラフ）

監査担当は、必要に応じてマスタデータを出力する。結果は操作ログに記録する。システム管理者は、受付から 3 営業日以内に連携データを集計する。同時に複数の利用者が操作しても整合性を保つ。

```mermaid
gitGraph
  commit id: "初版"
  commit id: "骨子"
  branch develop
  checkout develop
  commit id: "共通方針"
  branch "feature/order"
  checkout "feature/order"
  commit id: "受注の設計"
  commit id: "与信の設計"
  checkout develop
  branch "feature/stock"
  checkout "feature/stock"
  commit id: "在庫の設計"
  checkout develop
  merge "feature/order"
  merge "feature/stock"
  commit id: "レビュー反映"
  checkout main
  merge develop tag: "v1.0"
  commit id: "誤記修正" type: REVERSE
  checkout develop
  cherry-pick id: "誤記修正"
  branch "feature/hold"
  checkout "feature/hold"
  commit id: "受注の保留" type: HIGHLIGHT
  commit id: "ロット管理"
  checkout develop
  merge "feature/hold"
  commit id: "多要素認証"
  checkout main
  merge develop tag: "v2.0"
```

### 18.3 課題の状況（かんばん）

```mermaid
kanban
  todo[未着手]
    k1[帳票レイアウトの確定]@{ assigned: 'rpt-team', ticket: 'NOVA-301', priority: 'High' }
    k2[証明書更新手順の作成]@{ assigned: 'ops-team', ticket: 'NOVA-322', priority: 'Low' }
  doing[対応中]
    k4[データ移行ツール]@{ assigned: 'mig-team', ticket: 'NOVA-210', priority: 'Very High' }
    k5[負荷試験シナリオ]@{ assigned: 'qa-team', ticket: 'NOVA-255', priority: 'High' }
    k3[受注の保留機能]@{ assigned: 'ord-team', ticket: 'NOVA-287', priority: 'Very High' }
  review[レビュー待ち]
    k6[権限一覧の見直し]@{ assigned: 'aut-team', ticket: 'NOVA-240' }
  done[完了]
    k7[共通エラー方針]@{ assigned: 'arch-team', ticket: 'NOVA-102' }
    k8[イベント電文の形式]@{ assigned: 'arch-team', ticket: 'NOVA-118' }
```

### 18.4 これまでの歩み（タイムライン）

```mermaid
timeline
  title NOVA プロジェクトの歩み
  section 2025 年
    4 月 : 構想の立ち上げ
    9 月 : 現行業務の調査 : 課題の整理
  section 2026 年
    1 月 : 要件定義の開始
    4 月 : 基本設計 : 設計書の Markdown 化
    9 月 : 詳細設計 第 1.0 版
    12 月 : 詳細設計 第 2.0 版 : 受注の保留・ロット管理を追加
  section 2027 年
    4 月 : 結合試験
    10 月 : 本番移行
```

### 18.5 利用者の体験（カスタマージャーニー）

```mermaid
journey
  title 営業担当の 1 日
  section 朝
    受注残を確認する: 3: 営業担当
    出荷予定を確認する: 4: 営業担当, 倉庫担当
  section 日中
    見積を作成する: 4: 営業担当
    受注を登録する: 5: 営業担当
    与信の結果を待つ: 2: 営業担当, 与信担当
  section 夕方
    納期を回答する: 4: 営業担当, 顧客
    日報を出力する: 3: 営業担当
```

### 18.6 運用の全体像

システム管理者は、年度末には操作ログを承認する。購買担当は、監査の求めがあった場合は承認ルートを差し戻す。対象外のデータは一覧に表示しない。監査担当は、年度末には業務ルールを登録する。処理は 1 トランザクションで行う。

```mermaid
mindmap
  root((運用))
    監視
      死活監視
      性能監視
      ログ監視
    バックアップ
      日次フル
      15 分ごとの差分
      遠隔地保管
    定期作業
      証明書の更新
      マスタの棚卸
      権限の棚卸
    障害対応
      一次切り分け
      エスカレーション
      再発防止
```

| 作業 | 頻度 | 担当 | 手順書 |
|---|---|---|---|
| バックアップの確認 | 毎日 | 運用担当 | OPS-001 |
| 夜間バッチの結果確認 | 毎日 | 運用担当 | OPS-002 |
| 証明書の期限確認 | 毎月 | 連携管理者 | OPS-010 |
| 権限の棚卸 | 四半期 | システム管理者 | OPS-020 |
| 災害対策の切替訓練 | 年 2 回 | 基幹システム課 | OPS-030 |

## 付録

### 付録 A. エラーコード一覧（全サブシステム）

| コード | サブシステム | メッセージ |
|---|---|---|
| ORD-E001 | 受注管理 | 受注が見つかりません |
| ORD-E002 | 受注管理 | 受注は他の人が更新しました |
| ORD-E003 | 受注管理 | この状態の受注は変更できません |
| ORD-E004 | 受注管理 | 顧客コードを入力してください |
| ORD-E005 | 受注管理 | 顧客コードの形式が正しくありません |
| ORD-E006 | 受注管理 | 与信サービスに接続できません |
| ORD-E007 | 受注管理 | 権限がありません |
| ORD-E008 | 受注管理 | 同じ要求を処理中です |
| ORD-E009 | 受注管理 | 見積の上限を超えています |
| ORD-E010 | 受注管理 | 予期しないエラーが発生しました |
| INV-E001 | 在庫管理 | 在庫が見つかりません |
| INV-E002 | 在庫管理 | 在庫は他の人が更新しました |
| INV-E003 | 在庫管理 | この状態の在庫は変更できません |
| INV-E004 | 在庫管理 | 商品コードを入力してください |
| INV-E005 | 在庫管理 | 商品コードの形式が正しくありません |
| INV-E006 | 在庫管理 | WMSに接続できません |
| INV-E007 | 在庫管理 | 権限がありません |
| INV-E008 | 在庫管理 | 同じ要求を処理中です |
| INV-E009 | 在庫管理 | 入庫予定の上限を超えています |
| INV-E010 | 在庫管理 | 予期しないエラーが発生しました |
| SHP-E001 | 出荷・物流 | 出荷指示が見つかりません |
| SHP-E002 | 出荷・物流 | 出荷指示は他の人が更新しました |
| SHP-E003 | 出荷・物流 | この状態の出荷指示は変更できません |
| SHP-E004 | 出荷・物流 | 受注番号を入力してください |
| SHP-E005 | 出荷・物流 | 受注番号の形式が正しくありません |
| SHP-E006 | 出荷・物流 | 配送連携ゲートウェイに接続できません |
| SHP-E007 | 出荷・物流 | 権限がありません |
| SHP-E008 | 出荷・物流 | 同じ要求を処理中です |
| SHP-E009 | 出荷・物流 | 送り状の上限を超えています |
| SHP-E010 | 出荷・物流 | 予期しないエラーが発生しました |
| PUR-E001 | 購買・調達 | 発注が見つかりません |
| PUR-E002 | 購買・調達 | 発注は他の人が更新しました |
| PUR-E003 | 購買・調達 | この状態の発注は変更できません |
| PUR-E004 | 購買・調達 | 仕入先コードを入力してください |
| PUR-E005 | 購買・調達 | 仕入先コードの形式が正しくありません |
| PUR-E006 | 購買・調達 | 仕入先EDIに接続できません |
| PUR-E007 | 購買・調達 | 権限がありません |
| PUR-E008 | 購買・調達 | 同じ要求を処理中です |
| PUR-E009 | 購買・調達 | 発注書の上限を超えています |
| PUR-E010 | 購買・調達 | 予期しないエラーが発生しました |
| BIL-E001 | 請求・入金 | 請求が見つかりません |
| BIL-E002 | 請求・入金 | 請求は他の担当者が更新しました。最新の内容を確認してください |
| BIL-E003 | 請求・入金 | この状態の請求は変更できません |
| BIL-E004 | 請求・入金 | 顧客コードを入力してください |
| BIL-E005 | 請求・入金 | 顧客コードの形式が正しくありません |
| BIL-E006 | 請求・入金 | 銀行APIに接続できません（自動で 3 回再試行しました） |
| BIL-E007 | 請求・入金 | 権限がありません |
| BIL-E008 | 請求・入金 | 同じ要求を処理中です |
| BIL-E009 | 請求・入金 | 入金の上限を超えています |
| BIL-E010 | 請求・入金 | 予期しないエラーが発生しました |
| BIL-E011 | 請求・入金 | 適格請求書の登録番号が正しくありません |
| ACC-E001 | 会計・仕訳 | 仕訳が見つかりません |
| ACC-E002 | 会計・仕訳 | 仕訳は他の人が更新しました |
| ACC-E003 | 会計・仕訳 | この状態の仕訳は変更できません |
| ACC-E004 | 会計・仕訳 | 計上日を入力してください |
| ACC-E005 | 会計・仕訳 | 計上日の形式が正しくありません |
| ACC-E006 | 会計・仕訳 | 銀行APIに接続できません |
| ACC-E007 | 会計・仕訳 | 権限がありません |
| ACC-E008 | 会計・仕訳 | 同じ要求を処理中です |
| ACC-E009 | 会計・仕訳 | 勘定科目の上限を超えています |
| ACC-E010 | 会計・仕訳 | 予期しないエラーが発生しました |
| HRM-E001 | 人事・勤怠 | 休暇申請が見つかりません |
| HRM-E002 | 人事・勤怠 | 休暇申請は他の人が更新しました |
| HRM-E003 | 人事・勤怠 | この状態の休暇申請は変更できません |
| HRM-E004 | 人事・勤怠 | 社員番号を入力してください |
| HRM-E005 | 人事・勤怠 | 社員番号の形式が正しくありません |
| HRM-E006 | 人事・勤怠 | 給与システムに接続できません |
| HRM-E007 | 人事・勤怠 | 権限がありません |
| HRM-E008 | 人事・勤怠 | 同じ要求を処理中です |
| HRM-E009 | 人事・勤怠 | 休暇申請の上限を超えています |
| HRM-E010 | 人事・勤怠 | 予期しないエラーが発生しました |
| AUT-E001 | 認証・権限（第 2.0 版で見直し） | 利用者が見つかりません |
| AUT-E002 | 認証・権限 | 利用者は他の人が更新しました |
| AUT-E003 | 認証・権限 | この状態の利用者は変更できません |
| AUT-E004 | 認証・権限 | 社員番号を入力してください |
| AUT-E005 | 認証・権限 | 社員番号の形式が正しくありません |
| AUT-E006 | 認証・権限 | 社内IdPに接続できません |
| AUT-E007 | 認証・権限 | 権限がありません |
| AUT-E008 | 認証・権限 | 同じ要求を処理中です |
| AUT-E009 | 認証・権限 | ロールの上限を超えています |
| AUT-E010 | 認証・権限 | 予期しないエラーが発生しました |
| NTF-E001 | 通知 | 通知が見つかりません |
| NTF-E002 | 通知 | 通知は他の人が更新しました |
| NTF-E003 | 通知 | この状態の通知は変更できません |
| NTF-E004 | 通知 | テンプレートIDを入力してください |
| NTF-E005 | 通知 | テンプレートIDの形式が正しくありません |
| NTF-E006 | 通知 | 社内メールサーバーに接続できません |
| NTF-E007 | 通知 | 権限がありません |
| NTF-E008 | 通知 | 同じ要求を処理中です |
| NTF-E009 | 通知 | テンプレートの上限を超えています |
| NTF-E010 | 通知 | 予期しないエラーが発生しました |
| RPT-E001 | 帳票 | 出力要求が見つかりません |
| RPT-E002 | 帳票 | 出力要求は他の人が更新しました |
| RPT-E003 | 帳票 | この状態の出力要求は変更できません |
| RPT-E004 | 帳票 | 帳票IDを入力してください |
| RPT-E005 | 帳票 | 帳票IDの形式が正しくありません |
| RPT-E006 | 帳票 | 電子帳票サービスに接続できません |
| RPT-E007 | 帳票 | 権限がありません |
| RPT-E008 | 帳票 | 同じ要求を処理中です |
| RPT-E009 | 帳票 | レイアウトの上限を超えています |
| RPT-E010 | 帳票 | 予期しないエラーが発生しました |
| ANA-E001 | 分析・需要予測 | 予測モデルが見つかりません |
| ANA-E002 | 分析・需要予測 | 予測モデルは他の人が更新しました |
| ANA-E003 | 分析・需要予測（第 2.0 版で見直し） | この状態の予測モデルは変更できません |
| ANA-E004 | 分析・需要予測 | 名称を入力してください |
| ANA-E005 | 分析・需要予測 | 名称の形式が正しくありません |
| ANA-E006 | 分析・需要予測 | DWHに接続できません |
| ANA-E007 | 分析・需要予測 | 権限がありません |
| ANA-E008 | 分析・需要予測 | 同じ要求を処理中です |
| ANA-E009 | 分析・需要予測 | 需要予測の上限を超えています |
| ANA-E010 | 分析・需要予測 | 予期しないエラーが発生しました |
| EXT-E001 | 外部連携 | 連携実行が見つかりません |
| EXT-E002 | 外部連携 | 連携実行は他の人が更新しました |
| EXT-E003 | 外部連携 | この状態の連携実行は変更できません |
| EXT-E004 | 外部連携 | 連携IDを入力してください |
| EXT-E005 | 外部連携 | 連携IDの形式が正しくありません |
| EXT-E006 | 外部連携 | 取引先EDIに接続できません |
| EXT-E007 | 外部連携 | 権限がありません |
| EXT-E008 | 外部連携 | 同じ要求を処理中です |
| EXT-E009 | 外部連携 | マッピングの上限を超えています |
| EXT-E010 | 外部連携 | 予期しないエラーが発生しました |

### 付録 B. 設定値一覧

| キー | 既定値 | 説明 |
|---|---|---|
| session.timeoutMinutes | 30 | セッションの有効期限（分） |
| api.pageSize | 100 | 一覧の 1 ページの件数 |
| api.maxRows | 10000 | 一覧に表示する最大件数 |
| retry.max | 3 | 再試行の上限（第 2.0 版で見直し） |
| retry.backoffMs | 500 | 再試行の初回待ち時間 |
| external.timeoutSec | 5 | 外部接続のタイムアウト |
| audit.retentionYears | 10 | 監査ログの保管年数 |
| report.archiveYears | 7 | 帳票の保管年数 |
| auth.mfaRequired | outside | 多要素認証を求める範囲（outside：社外からの接続） |

### 付録 C. 図の一覧

| 図の種類 | 数 |
|---|---|
| flowchart | 42 |
| sequenceDiagram | 37 |
| classDiagram | 25 |
| erDiagram | 13 |
| stateDiagram-v2 | 12 |
| C4Component | 12 |
| xychart-beta | 4 |
| gantt | 3 |
| mindmap | 2 |
| packet-beta | 2 |
| pie | 2 |
| C4Context | 1 |
| C4Container | 1 |
| architecture-beta | 1 |
| C4Deployment | 1 |
| block-beta | 1 |
| C4Dynamic | 1 |
| sankey-beta | 1 |
| treemap-beta | 1 |
| requirementDiagram | 1 |
| radar-beta | 1 |
| quadrantChart | 1 |
| gitGraph | 1 |
| kanban | 1 |
| timeline | 1 |
| journey | 1 |

