/**
 * 「約 1 万行・Mermaid 図たっぷり」の詳細設計書（旧版・新版）を生成する（samples/design と テストで共用）。
 * UML の各図（ユースケース・クラス・オブジェクト・パッケージ・コンポーネント・配置・コンポジット構造・プロファイル・
 * アクティビティ・状態マシン・シーケンス・コミュニケーション・相互作用概要・タイミング）と、
 * Mermaid のほぼすべての種類の図を含む。新版には差分の評価用に部分的な変更（文言・表・図・コード・節の追加削除）を入れる。
 * 乱数は固定シードなので、何度生成しても同じ内容になる。図・表・コードは乱数を使わない（版の違いで本文がずれないため）。
 */

type AttrType = 'string' | 'int' | 'decimal' | 'date' | 'datetime' | 'boolean';
interface Attr {
  name: string;
  type: AttrType;
  pk: boolean;
  fk: boolean;
}
interface Ent {
  ja: string;
  en: string;
  attrs: Attr[];
}
interface Rel {
  a: string;
  card: string;
  b: string;
  label: string;
}
interface Sub {
  code: string;
  ja: string;
  en: string;
  /** API のリソース名 */
  res: string;
  actors: string[];
  usecases: string[];
  ents: Ent[];
  rels: Rel[];
  /** 状態を持つ中心のエンティティ（ents の位置） */
  main: number;
  states: string[];
  lanes: string[];
  exts: string[];
  nouns: string[];
}

const SEED = 20261207;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 文字列から 0〜1 の値（乱数列を消費しない決まった値） */
function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const hpick = <T>(key: string, a: readonly T[]) => a[Math.floor(hash(key) * a.length)];

function ent(spec: string): Ent {
  const [ja, en, attrs] = spec.split(':');
  return {
    ja,
    en,
    attrs: attrs.split(',').map((a) => {
      const type: AttrType = a.includes('@') ? 'date' : a.includes('%') ? 'datetime' : a.includes('$') ? 'decimal' : a.includes('#') ? 'int' : a.includes('!') ? 'boolean' : 'string';
      return { name: a.replace(/[*>@%$#!]/g, ''), type, pk: a.includes('*'), fk: a.includes('>') };
    }),
  };
}
function rels(spec: string): Rel[] {
  return spec.split(';').map((x) => {
    const m = /^\s*(\S+) (\S+) (\S+) : (\S+)\s*$/.exec(x);
    if (!m) throw new Error(`関連の書き方が違います: ${x}`);
    return { a: m[1], card: m[2], b: m[3], label: m[4] };
  });
}

// ---------------------------------------------------------------- サブシステムの定義
const SUBS: Sub[] = [
  {
    code: 'ORD', ja: '受注管理', en: 'Order', res: 'orders', main: 2,
    actors: ['営業担当', '顧客', '与信担当', '受注事務'],
    usecases: ['見積を作成する', '受注を登録する', '受注を変更する', '受注を取り消す', '与信を確認する', '納期を回答する', '受注を承認する', '受注残を照会する'],
    ents: [
      ent('顧客:Customer:顧客コード*,顧客名,与信限度額$,締め日#,支払サイト#,有効!'),
      ent('見積:Quote:見積番号*,顧客コード>,見積日@,有効期限@,見積金額$,状態'),
      ent('受注:SalesOrder:受注番号*,顧客コード>,見積番号>,受注日@,希望納期@,合計金額$,状態,担当者コード>'),
      ent('受注明細:OrderLine:受注番号*>,行番号#*,商品コード>,数量#,単価$,金額$'),
      ent('商品:Product:商品コード*,商品名,単位,標準単価$,課税区分'),
      ent('与信:Credit:与信番号*,顧客コード>,判定日@,判定結果,残高$'),
    ],
    rels: rels('顧客 ||--o{ 受注 : 発注する; 顧客 ||--o{ 見積 : 依頼する; 見積 |o--o| 受注 : 転換; 受注 ||--|{ 受注明細 : 含む; 受注明細 }o--|| 商品 : 参照; 顧客 ||--o{ 与信 : 判定'),
    states: ['下書き', '与信確認中', '承認待ち', '受注確定', '引当済み', '出荷済み', '完了', '取消'],
    lanes: ['営業部', '受注センター', '倉庫'],
    exts: ['与信サービス', '顧客ポータル'],
    nouns: ['受注', '見積', '受注明細', '与信枠', '希望納期', '受注残', '値引き'],
  },
  {
    code: 'INV', ja: '在庫管理', en: 'Inventory', res: 'stocks', main: 2,
    actors: ['倉庫担当', '在庫管理者', '購買担当'],
    usecases: ['入庫を登録する', '在庫を引き当てる', '引当を解除する', '棚卸を実施する', '在庫を移動する', '在庫を照会する', '安全在庫を設定する', '廃棄を登録する'],
    ents: [
      ent('倉庫:Warehouse:倉庫コード*,倉庫名,所在地,温度管理!'),
      ent('ロケーション:Location:ロケーションコード*,倉庫コード>,区画,段#,容量#'),
      ent('在庫:Stock:在庫ID*,商品コード>,ロケーションコード>,数量#,引当数#,更新日時%'),
      ent('入出庫履歴:StockMove:履歴ID*,在庫ID>,区分,数量#,発生日時%,伝票番号'),
      ent('棚卸:Stocktake:棚卸番号*,倉庫コード>,実施日@,状態'),
      ent('棚卸明細:StocktakeLine:棚卸番号*>,行番号#*,在庫ID>,帳簿数#,実数#,差異#'),
    ],
    rels: rels('倉庫 ||--|{ ロケーション : 区画を持つ; ロケーション ||--o{ 在庫 : 保管; 在庫 ||--o{ 入出庫履歴 : 記録; 倉庫 ||--o{ 棚卸 : 実施; 棚卸 ||--|{ 棚卸明細 : 含む; 棚卸明細 }o--|| 在庫 : 対象'),
    states: ['入荷予定', '検品中', '保管中', '引当済み', 'ピッキング中', '出庫済み', '廃棄'],
    lanes: ['倉庫', '在庫管理課', '購買部'],
    exts: ['WMS', 'ハンディ端末'],
    nouns: ['在庫', '入庫予定', '引当', 'ロケーション', '棚卸結果', '安全在庫', '廃棄予定'],
  },
  {
    code: 'SHP', ja: '出荷・物流', en: 'Shipping', res: 'shipments', main: 0,
    actors: ['出荷担当', '配送業者', '顧客'],
    usecases: ['出荷指示を作成する', 'ピッキングリストを出力する', '梱包を記録する', '送り状を発行する', '配送状況を照会する', '出荷を確定する', '返品を受け付ける', '配送料を計算する'],
    ents: [
      ent('出荷指示:ShipOrder:出荷指示番号*,受注番号>,出荷予定日@,配送先コード>,状態'),
      ent('出荷明細:ShipLine:出荷指示番号*>,行番号#*,商品コード>,数量#'),
      ent('梱包:Package:梱包番号*,出荷指示番号>,重量$,サイズ区分'),
      ent('送り状:Waybill:送り状番号*,梱包番号>,配送業者コード>,発行日時%'),
      ent('配送先:Destination:配送先コード*,顧客コード>,住所,電話番号'),
      ent('配送業者:Carrier:配送業者コード*,名称,API接続!'),
    ],
    rels: rels('出荷指示 ||--|{ 出荷明細 : 含む; 出荷指示 ||--o{ 梱包 : 梱包; 梱包 ||--|| 送り状 : 対応; 配送先 ||--o{ 出荷指示 : 届け先; 配送業者 ||--o{ 送り状 : 発行'),
    states: ['指示待ち', 'ピッキング中', '梱包中', '出荷待ち', '配送中', '配達済み', '返品'],
    lanes: ['出荷係', '梱包係', '配送業者'],
    exts: ['配送業者API', '顧客ポータル'],
    nouns: ['出荷指示', '送り状', '梱包', '配送状況', '返品', '配送料', '出荷予定'],
  },
  {
    code: 'PUR', ja: '購買・調達', en: 'Purchase', res: 'purchase-orders', main: 2,
    actors: ['購買担当', '仕入先', '承認者'],
    usecases: ['購買依頼を登録する', '見積を依頼する', '発注を作成する', '発注を承認する', '入荷を照合する', '仕入先を評価する', '発注を取り消す', '支払予定を確認する'],
    ents: [
      ent('仕入先:Supplier:仕入先コード*,仕入先名,評価ランク,取引開始日@'),
      ent('購買依頼:Requisition:依頼番号*,依頼部門,依頼日@,状態'),
      ent('発注:PurchaseOrder:発注番号*,仕入先コード>,依頼番号>,発注日@,納期@,合計金額$,状態'),
      ent('発注明細:PoLine:発注番号*>,行番号#*,商品コード>,数量#,単価$'),
      ent('入荷:Receipt:入荷番号*,発注番号>,入荷日@,検品結果'),
      ent('仕入先評価:Rating:評価ID*,仕入先コード>,評価日@,品質#,納期遵守#,価格#'),
    ],
    rels: rels('仕入先 ||--o{ 発注 : 受注; 購買依頼 ||--o{ 発注 : 発注化; 発注 ||--|{ 発注明細 : 含む; 発注 ||--o{ 入荷 : 入荷; 仕入先 ||--o{ 仕入先評価 : 評価'),
    states: ['依頼中', '見積中', '発注準備', '承認待ち', '発注済み', '入荷済み', '取消'],
    lanes: ['依頼部門', '購買部', '仕入先'],
    exts: ['仕入先EDI', '電子契約サービス'],
    nouns: ['購買依頼', '発注書', '見積回答', '入荷予定', '仕入先評価', '単価契約', '検品結果'],
  },
  {
    code: 'BIL', ja: '請求・入金', en: 'Billing', res: 'invoices', main: 0,
    actors: ['経理担当', '顧客', '営業担当'],
    usecases: ['請求書を発行する', '請求を締める', '入金を登録する', '入金を消し込む', '督促を行う', '請求を訂正する', '売掛残高を照会する', '適格請求書を保存する'],
    ents: [
      ent('請求:Invoice:請求番号*,顧客コード>,締め日@,請求金額$,消費税額$,状態'),
      ent('請求明細:InvoiceLine:請求番号*>,行番号#*,出荷指示番号>,金額$,税率$'),
      ent('入金:Payment:入金番号*,顧客コード>,入金日@,入金額$,入金方法'),
      ent('消込:Matching:消込番号*,請求番号>,入金番号>,消込額$,消込日時%'),
      ent('督促:Dunning:督促番号*,請求番号>,督促日@,段階#'),
      ent('売掛残高:Receivable:顧客コード*>,年月*,残高$,更新日時%'),
    ],
    rels: rels('請求 ||--|{ 請求明細 : 含む; 請求 ||--o{ 消込 : 消込; 入金 ||--o{ 消込 : 充当; 請求 ||--o{ 督促 : 督促; 売掛残高 ||--o{ 請求 : 集計'),
    states: ['未締め', '締め済み', '発行済み', '一部入金', '入金済み', '督促中', '貸倒れ'],
    lanes: ['営業部', '経理部', '顧客'],
    exts: ['銀行API', '電子帳票サービス'],
    nouns: ['請求書', '入金', '消込', '督促状', '売掛残高', '適格請求書', '締め処理'],
  },
  {
    code: 'ACC', ja: '会計・仕訳', en: 'Accounting', res: 'journals', main: 1,
    actors: ['経理担当', '監査人', '経理責任者'],
    usecases: ['仕訳を起票する', '自動仕訳を生成する', '仕訳を承認する', '月次決算を締める', '試算表を出力する', '勘定科目を管理する', '固定資産を登録する', '監査証跡を照会する'],
    ents: [
      ent('勘定科目:Account:科目コード*,科目名,貸借区分,集計区分'),
      ent('仕訳:Journal:仕訳番号*,計上日@,摘要,起票者コード>,状態'),
      ent('仕訳明細:JournalLine:仕訳番号*>,行番号#*,科目コード>,借方金額$,貸方金額$,部門コード>'),
      ent('会計期間:Period:期間コード*,開始日@,終了日@,締め!'),
      ent('固定資産:Asset:資産番号*,資産名,取得日@,取得価額$,耐用年数#'),
      ent('監査ログ:AuditLog:ログID*,操作者コード>,操作日時%,操作内容'),
    ],
    rels: rels('仕訳 ||--|{ 仕訳明細 : 含む; 仕訳明細 }o--|| 勘定科目 : 使用; 会計期間 ||--o{ 仕訳 : 計上; 仕訳 ||--o{ 監査ログ : 記録; 固定資産 }o--|| 勘定科目 : 計上科目'),
    states: ['起票', '確認待ち', '承認待ち', '承認済み', '転記済み', '締め済み', '取消'],
    lanes: ['各部門', '経理部', '監査'],
    exts: ['銀行API', '税務申告システム'],
    nouns: ['仕訳', '勘定科目', '試算表', '月次決算', '固定資産', '監査証跡', '部門別損益'],
  },
  {
    code: 'HRM', ja: '人事・勤怠', en: 'Personnel', res: 'attendances', main: 3,
    actors: ['従業員', '上長', '人事担当'],
    usecases: ['勤怠を打刻する', '休暇を申請する', '残業を申請する', '勤怠を承認する', '月次勤怠を締める', '社員情報を登録する', '異動を登録する', '給与データを連携する'],
    ents: [
      ent('社員:Employee:社員番号*,氏名,部門コード>,入社日@,雇用区分'),
      ent('部門:Department:部門コード*,部門名,上位部門コード>'),
      ent('勤怠:Attendance:社員番号*>,勤務日@*,出勤時刻%,退勤時刻%,勤務区分'),
      ent('休暇申請:Leave:申請番号*,社員番号>,開始日@,終了日@,種別,状態'),
      ent('残業申請:Overtime:申請番号*,社員番号>,対象日@,時間$,状態'),
      ent('異動履歴:Transfer:履歴ID*,社員番号>,発令日@,旧部門コード>,新部門コード>'),
    ],
    rels: rels('部門 ||--o{ 社員 : 所属; 社員 ||--o{ 勤怠 : 記録; 社員 ||--o{ 休暇申請 : 申請; 社員 ||--o{ 残業申請 : 申請; 社員 ||--o{ 異動履歴 : 異動'),
    states: ['申請中', '上長確認', '人事確認', '承認済み', '取得予定', '取得済み', '取消'],
    lanes: ['従業員', '上長', '人事部'],
    exts: ['給与システム', '入退室管理'],
    nouns: ['勤怠', '休暇申請', '残業申請', '社員情報', '異動', '月次勤怠', '有給残日数'],
  },
  {
    code: 'AUT', ja: '認証・権限', en: 'Identity', res: 'users', main: 0,
    actors: ['利用者', 'システム管理者', '監査担当'],
    usecases: ['ログインする', '多要素認証を行う', 'パスワードを変更する', 'ロールを割り当てる', '権限を照会する', 'アカウントをロックする', 'セッションを失効させる', '操作ログを照会する'],
    ents: [
      ent('利用者:UserAccount:利用者ID*,社員番号>,ログイン名,ロック!,最終ログイン%'),
      ent('ロール:Role:ロールコード*,ロール名,説明'),
      ent('権限:Permission:権限コード*,対象機能,操作'),
      ent('ロール割当:UserRole:利用者ID*>,ロールコード*>,有効期限@'),
      ent('ロール権限:RolePermission:ロールコード*>,権限コード*>'),
      ent('セッション:Session:セッションID*,利用者ID>,発行日時%,有効期限%'),
    ],
    rels: rels('利用者 ||--o{ ロール割当 : 持つ; ロール ||--o{ ロール割当 : 割当; ロール ||--|{ ロール権限 : 含む; 権限 ||--o{ ロール権限 : 付与; 利用者 ||--o{ セッション : 発行'),
    states: ['仮登録', '本人確認中', '有効', '一時ロック', 'パスワード期限切れ', '利用停止', '削除'],
    lanes: ['利用者', '認証基盤', '管理者'],
    exts: ['社内IdP', '監査ログ基盤'],
    nouns: ['アカウント', 'ロール', '権限', 'セッション', 'パスワード', '多要素認証', '操作ログ'],
  },
  {
    code: 'NTF', ja: '通知', en: 'Notification', res: 'notices', main: 1,
    actors: ['利用者', '運用担当', '業務システム'],
    usecases: ['通知を送信する', '通知テンプレートを管理する', '配信先を設定する', '通知を再送する', '既読にする', '通知履歴を照会する', '配信を停止する', '一斉通知を予約する'],
    ents: [
      ent('通知テンプレート:Template:テンプレートID*,名称,チャネル,本文'),
      ent('通知:Notice:通知ID*,テンプレートID>,宛先ID>,作成日時%,状態'),
      ent('配信:Delivery:配信ID*,通知ID>,チャネル,送信日時%,結果'),
      ent('宛先:Recipient:宛先ID*,利用者ID>,メールアドレス,通知可否!'),
      ent('予約:Schedule:予約ID*,テンプレートID>,送信予定%,対象条件'),
    ],
    rels: rels('通知テンプレート ||--o{ 通知 : 生成; 通知 ||--|{ 配信 : 配信; 宛先 ||--o{ 通知 : 受信; 通知テンプレート ||--o{ 予約 : 予約'),
    states: ['作成', '送信待ち', '送信中', '送信済み', '既読', '保管', '失敗'],
    lanes: ['業務機能', '通知基盤', '配信チャネル'],
    exts: ['社内メールサーバー', 'チャットツール'],
    nouns: ['通知', 'テンプレート', '配信結果', '宛先', '再送', '配信停止', '既読状態'],
  },
  {
    code: 'RPT', ja: '帳票', en: 'Report', res: 'report-jobs', main: 1,
    actors: ['業務担当', '帳票管理者', '顧客'],
    usecases: ['帳票を出力する', '帳票を予約する', 'レイアウトを管理する', '帳票を再発行する', '電子保存する', '出力履歴を照会する', '帳票を一括出力する', '帳票を検索する'],
    ents: [
      ent('帳票定義:ReportDef:帳票ID*,帳票名,レイアウト版#,出力形式'),
      ent('出力要求:ReportJob:要求ID*,帳票ID>,要求者コード>,要求日時%,状態'),
      ent('出力ファイル:ReportFile:ファイルID*,要求ID>,ファイル名,サイズ#,ハッシュ'),
      ent('保存台帳:Archive:台帳ID*,ファイルID>,保存期限@,タイムスタンプ%'),
      ent('出力条件:JobParam:要求ID*>,項目名*,値'),
    ],
    rels: rels('帳票定義 ||--o{ 出力要求 : 出力; 出力要求 ||--|{ 出力条件 : 条件; 出力要求 ||--o{ 出力ファイル : 生成; 出力ファイル ||--o| 保存台帳 : 保存'),
    states: ['受付', '待機', '生成中', '生成済み', '配布済み', '保存済み', 'エラー'],
    lanes: ['業務画面', '帳票サーバー', '保存基盤'],
    exts: ['電子帳票サービス', 'プリンター'],
    nouns: ['帳票', 'レイアウト', '出力要求', '電子保存', '再発行', '出力履歴', 'タイムスタンプ'],
  },
  {
    code: 'ANA', ja: '分析・需要予測', en: 'Analytics', res: 'forecasts', main: 1,
    actors: ['経営企画', 'データ分析者', '営業担当'],
    usecases: ['売上を分析する', '需要を予測する', 'ダッシュボードを閲覧する', '予測モデルを学習する', '予測結果を承認する', 'データを抽出する', 'KPIを設定する', '異常を検知する'],
    ents: [
      ent('売上実績:SalesFact:実績ID*,年月@,商品コード>,顧客コード>,数量#,金額$'),
      ent('予測モデル:Model:モデルID*,名称,版#,学習日時%,精度$'),
      ent('予測結果:Forecast:予測ID*,モデルID>,対象年月@,商品コード>,予測数量#'),
      ent('KPI:Kpi:KPIコード*,名称,目標値$,単位'),
      ent('KPI実績:KpiValue:KPIコード*>,年月@*,実績値$'),
    ],
    rels: rels('予測モデル ||--o{ 予測結果 : 出力; KPI ||--o{ KPI実績 : 実績; 売上実績 }o--|| 予測結果 : 比較'),
    states: ['準備中', '学習中', '評価中', '承認待ち', '本番', '劣化検知', '廃止'],
    lanes: ['分析基盤', 'データ分析者', '経営企画'],
    exts: ['DWH', 'BIツール'],
    nouns: ['売上実績', '需要予測', 'ダッシュボード', '予測モデル', 'KPI', '異常値', '季節変動'],
  },
  {
    code: 'EXT', ja: '外部連携', en: 'Integration', res: 'interfaces', main: 2,
    actors: ['連携管理者', '取引先', '運用担当'],
    usecases: ['EDIを受信する', 'EDIを送信する', '連携を再実行する', 'マッピングを管理する', '連携状況を監視する', '取引先を登録する', '証明書を更新する', '連携ログを照会する'],
    ents: [
      ent('取引先:Partner:取引先コード*,名称,接続方式,証明書期限@'),
      ent('連携定義:InterfaceDef:連携ID*,取引先コード>,方向,形式,スケジュール'),
      ent('連携実行:Run:実行ID*,連携ID>,開始日時%,終了日時%,件数#,結果'),
      ent('連携メッセージ:Message:メッセージID*,実行ID>,本文ハッシュ,状態'),
      ent('マッピング:Mapping:マッピングID*,連携ID>,元項目,先項目,変換式'),
    ],
    rels: rels('取引先 ||--o{ 連携定義 : 契約; 連携定義 ||--o{ 連携実行 : 実行; 連携実行 ||--|{ 連携メッセージ : 含む; 連携定義 ||--|{ マッピング : 定義'),
    states: ['待機', '受信中', '変換中', '検証中', '送信中', '完了', '異常'],
    lanes: ['取引先', '連携基盤', '業務システム'],
    exts: ['取引先EDI', 'ファイル転送サーバー'],
    nouns: ['EDI メッセージ', 'マッピング', '連携ログ', '証明書', '再実行', '取引先', '受信ファイル'],
  },
];

const CONDS = ['月末締めの前日までに', '受付から 3 営業日以内に', '金額が 10 万円を超える場合は', '必要に応じて', '監査の求めがあった場合は', '毎営業日の 18 時までに', '年度末には', '障害の発生時は', '承認ルートが確定した後に', '前回の処理が完了してから'];
const VERBS = ['登録する', '確認する', '承認する', '差し戻す', '修正する', '照会する', '出力する', '保管する', '集計する', '連携する', '通知する', '検証する'];
const NOTES = ['この処理は画面から行う。', '結果は操作ログに記録する。', '対象外のデータは一覧に表示しない。', '入力内容に誤りがある場合はエラーを表示する。', '処理結果は通知基盤から利用者へ知らせる。', '同時に複数の利用者が操作しても整合性を保つ。', '処理は 1 トランザクションで行う。', '外部への送信は承認済みの接続先に限る。'];
const REPL: [RegExp, string][] = [
  [/3 営業日/, '2 営業日'],
  [/10 万円/, '30 万円'],
  [/18 時/, '20 時'],
  [/年度末には/, '四半期末には'],
  [/確認する。/, '確認し、結果を記録する。'],
  [/出力する。/, '出力し、電子保存する。'],
  [/必要に応じて/, '担当者の判断で'],
];

const TYPE_CLASS: Record<AttrType, string> = { string: 'String', int: 'int', decimal: 'Decimal', date: 'Date', datetime: 'DateTime', boolean: 'bool' };
const TYPE_LEN: Record<AttrType, string> = { string: '40', int: '9', decimal: '15,2', date: '-', datetime: '-', boolean: '-' };

/** 版ごとの文書を組み立てる */
export function buildDesignDoc(ver: 'old' | 'new') {
  const N = ver === 'new';
  const r = rng(SEED);
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const L: string[] = [];
  const out = (...x: string[]) => {
    L.push(...x);
  };
  const capture = (fn: () => void) => {
    const at = L.length;
    fn();
    return L.splice(at);
  };
  const chg = { text: 0, added: 0, removed: 0, tables: 0, diagrams: 0, code: 0, sections: 0 };
  const kinds = new Map<string, number>();
  let pid = 0;

  const mm = (lines: string[], changed = false) => {
    out('```mermaid', ...lines, '```', '');
    const head = lines.find((l) => l.trim() && !l.trim().startsWith('%%'))!.trim().split(/\s/)[0];
    kinds.set(head, (kinds.get(head) ?? 0) + 1);
    if (changed && N) chg.diagrams++;
  };

  const modify = (t: string, k: string) => {
    const start = Math.floor(hash(k + 'r') * REPL.length);
    for (let i = 0; i < REPL.length; i++) {
      const [re, to] = REPL[(start + i) % REPL.length];
      if (re.test(t)) return t.replace(re, to);
    }
    return t.replace(/。$/, '。なお、例外時の扱いは「3.6 エラー処理の方針」に従う。');
  };

  /** 段落：新版ではまれに文言変更・削除・直後に追記 */
  const para = (nouns: readonly string[], actors: readonly string[], n = 2) => {
    const sentence = () => `${pick(actors)}は、${pick(CONDS)}${pick(nouns)}を${pick(VERBS)}。${r() < 0.5 ? pick(NOTES) : ''}`;
    let t = '';
    for (let i = 0; i < n; i++) t += sentence();
    const key = `p${++pid}`;
    const h = hash(key);
    if (N && h < 0.04) {
      out(modify(t, key), '');
      chg.text++;
    } else if (N && h < 0.05) {
      chg.removed++;
    } else out(t, '');
    if (N && h > 0.985) {
      out(`【第 2.0 版で追記】${hpick(key + 'a', actors)}は、${hpick(key + 'b', nouns)}の変更履歴を ${hpick(key + 'c', ['7', '10', '5'])} 年間保管する。`, '');
      chg.added++;
    }
  };
  const bullets = (items: readonly string[], ordered = false) => {
    items.forEach((t, i) => {
      const key = `b${++pid}`;
      const line = `${ordered ? `${i + 1}.` : '-'} ${t}`;
      if (N && hash(key) < 0.03) {
        out(`${line}（対象を拡大）`);
        chg.text++;
      } else out(line);
    });
    out('');
  };
  const table = (head: string[], rows: string[][], key: string) => {
    out(`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`);
    rows.forEach((row, i) => {
      const k = `${key}#${i}`;
      // 書き換えるのは説明などの文の列だけ（番号・パス・コードの列は変えない）
      const cols = row.map((_, c) => c).filter((c) => c > 0 && /[ぁ-んァ-ヶ一-龠]/.test(row[c]) && !row[c].startsWith('/'));
      if (N && cols.length && hash(k) < 0.03) {
        const c = cols[Math.floor(hash(k + 'c') * cols.length)];
        const r2 = [...row];
        r2[c] = /する$/.test(r2[c]) ? r2[c].replace(/する$/, 'し、結果を記録する') : /\d/.test(r2[c]) ? r2[c].replace(/\d+/, (d) => String(Number(d) * 2)) : `${r2[c]}（第 2.0 版で見直し）`;
        out(`| ${r2.join(' | ')} |`);
        chg.tables++;
      } else out(`| ${row.join(' | ')} |`);
    });
    out('');
  };

  // ============================================================ 表紙・改訂履歴
  out(
    '# 統合基幹システム「NOVA」詳細設計書',
    '',
    '> 本書は EasyMarkdownReview の差分機能を評価するための**架空のサンプル**です。実在の組織・システムとは関係ありません。',
    '',
  );
  table(
    ['項目', '内容'],
    [
      ['文書番号', 'NOVA-DD-001'],
      ['版', N ? '第 2.0 版' : '第 1.0 版'],
      ['作成日', '2026-04-01'],
      ['最終更新日', N ? '2026-12-07' : '2026-09-30'],
      ['作成部署', '情報システム部 基幹システム課'],
      ['承認者', '情報システム部長'],
      ['機密区分', '社外秘'],
    ],
    'cover',
  );
  if (N) chg.tables += 2;
  out('## 改訂履歴', '');
  const hist = [
    ['第 0.1 版', '2026-04-01', '初版作成（骨子）', '基幹システム課'],
    ['第 0.5 版', '2026-06-15', '各サブシステムの設計を追加', '基幹システム課'],
    ['第 0.9 版', '2026-08-31', 'レビュー指摘を反映', '基幹システム課'],
    ['第 1.0 版', '2026-09-30', '基本設計レビュー承認', '情報システム部長'],
  ];
  if (N) {
    hist.push(['第 2.0 版', '2026-12-07', '受注の保留、ロット管理、多要素認証、需要予測の再学習を追加。旧勤怠システム並行稼働の節を削除', '基幹システム課']);
    chg.tables++;
  }
  table(['版', '日付', '内容', '担当'], hist, 'hist');

  out('## 目次', '');
  const chapters = ['はじめに', 'システム全体構成', '共通設計方針', ...SUBS.map((s) => `${s.ja}サブシステム`), 'データモデル全体とデータ連携', '非機能要件', '移行・運用・開発体制', '付録'];
  bullets(chapters, true);

  // ============================================================ 1. はじめに
  const ALL_ACTORS = ['営業担当', '経理担当', '倉庫担当', '購買担当', 'システム管理者', '監査担当'];
  const ALL_NOUNS = ['基幹データ', '業務ルール', '操作ログ', '承認ルート', 'マスタデータ', '連携データ', '帳票'];
  out('## 1. はじめに', '', '### 1.1 目的', '');
  para(ALL_NOUNS, ALL_ACTORS, 3);
  para(ALL_NOUNS, ALL_ACTORS, 2);
  out('### 1.2 対象範囲', '');
  bullets(SUBS.map((s) => `${s.ja}（${s.code}）：${s.usecases.slice(0, 3).join('・')} など`));
  out('### 1.3 用語集', '');
  const terms: string[][] = [
    ['NOVA', '本書で設計する統合基幹システムの名称'],
    ['サブシステム', '業務単位に分けたシステムの構成要素。本書では 12 個'],
    ['集約', '一貫性を保つ単位でまとめたエンティティの集まり'],
    ['引当', '受注に対して在庫を確保すること'],
    ['消込', '入金を請求に充当し、売掛金を減らすこと'],
    ['与信', '取引先に許容する未回収金額の上限と、その判定'],
    ['EDI', '企業間で受発注などのデータを電子的にやり取りする仕組み'],
    ['IdP', '利用者の認証を受け持つ社内の認証基盤'],
    ['DWH', '分析用に履歴データを蓄積するデータウェアハウス'],
    ['イベント基盤', 'サブシステム間で変更を非同期に伝える仕組み'],
    ['冪等', '同じ要求を何度受けても結果が変わらない性質'],
    ['電子保存', '電子帳簿保存法の要件を満たしてデータを保管すること'],
    ['適格請求書', 'インボイス制度で定められた記載事項を満たす請求書'],
    ['ロケーション', '倉庫内の保管場所（区画・段）'],
    ['棚卸', '帳簿上の在庫と実在庫を照合する作業'],
    ['バッチ', '夜間などにまとめて実行する処理'],
    ['RPO', '障害時に失ってよいデータの時間的な上限'],
    ['RTO', '障害から復旧するまでの目標時間'],
  ];
  if (N) {
    terms[5] = ['与信', '取引先に許容する未回収金額の上限と、その判定。四半期ごとに見直す'];
    terms.splice(14, 1);
    terms.push(['ロット', '同じ条件で製造・入荷した商品のまとまり。品質追跡の単位'], ['多要素認証', 'パスワードに加えて別の要素で本人を確かめる方式']);
    chg.tables += 4;
  }
  table(['用語', '説明'], terms, 'terms');
  out('### 1.4 参照文書', '');
  bullets(['NOVA 要件定義書 第 2.1 版', 'NOVA 基本設計書 第 1.3 版', '全社情報セキュリティ規程', 'データ保管規程', '外部接続に関する承認手順書']);
  out('### 1.5 表記の約束', '');
  para(ALL_NOUNS, ALL_ACTORS, 2);
  bullets(['図はすべて Mermaid で記述し、本文と同じファイルで版管理する', 'UML の図のうち Mermaid に専用の記法がないものは、フロー図・クラス図・ガントチャートで代替する', '金額は税抜・円単位で表す', '日時は日本時間（JST）で表す']);

  // ============================================================ 2. システム全体構成
  out('## 2. システム全体構成', '', '### 2.1 システムコンテキスト図（C4 Context）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm(
    [
      'C4Context',
      '  title NOVA のシステムコンテキスト',
      '  Enterprise_Boundary(corp, "株式会社サンプル商事") {',
      '    Person(sales, "営業担当", "受注・見積を入力する")',
      '    Person(acct, "経理担当", "請求・仕訳を管理する")',
      '    Person(wh, "倉庫担当", "入出庫・棚卸を行う")',
      '    Person(admin, "システム管理者", "権限と設定を管理する")',
      '    System(nova, "NOVA", "受注から会計までを一元管理する統合基幹システム")',
      '    SystemDb(dwh, "DWH", "分析用の履歴データ")',
      '    System(idp, "社内IdP", "シングルサインオン")',
      '  }',
      '  Person_Ext(customer, "顧客", "ポータルから発注・照会する")',
      '  Person_Ext(supplier, "仕入先", "EDI で受注・出荷を通知する")',
      '  System_Ext(bank, "銀行", "振込・入金明細")',
      '  System_Ext(carrier, "配送業者", "送り状・配送状況")',
      '  System_Ext(tax, "税務申告システム", "申告データ")',
      ...(N ? ['  System_Ext(ebook, "電子帳簿保存サービス", "帳票の長期保存")'] : []),
      '  SystemQueue_Ext(edi, "EDI 網", "取引先との電文")',
      '  Rel(sales, nova, "受注を入力")',
      '  Rel(acct, nova, "請求・仕訳")',
      '  Rel(wh, nova, "入出庫")',
      '  Rel(admin, nova, "設定")',
      '  Rel(customer, nova, "発注・照会", "HTTPS")',
      '  BiRel(nova, edi, "電文の送受信")',
      '  Rel(supplier, edi, "受注・出荷通知")',
      '  Rel(nova, bank, "振込依頼", "全銀形式")',
      '  Rel(bank, nova, "入金明細")',
      '  Rel(nova, carrier, "送り状")',
      '  Rel(nova, tax, "申告データ")',
      ...(N ? ['  Rel(nova, ebook, "帳票を保存", "HTTPS")'] : []),
      '  Rel(nova, dwh, "履歴を蓄積")',
      '  Rel(nova, idp, "認証", "OIDC")',
      '  UpdateLayoutConfig($c4ShapeInRow="4", $c4BoundaryInRow="1")',
    ],
    true,
  );
  out('### 2.2 コンテナ図（C4 Container）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm([
    'C4Container',
    '  title NOVA のコンテナ構成',
    '  Person(user, "社内利用者")',
    '  Person_Ext(customer, "顧客")',
    '  System_Boundary(nova, "NOVA") {',
    '    Container(web, "業務画面", "Svelte / TypeScript", "社内向けの画面")',
    '    Container(portal, "顧客ポータル", "Svelte", "顧客向けの画面")',
    '    Container(gw, "API ゲートウェイ", "Envoy", "認可・流量制御")',
    '    Container(core, "業務 API 群", "Rust / axum", "12 サブシステムの API")',
    '    Container(batch, "バッチ基盤", "Rust", "締め・連携・集計")',
    '    Container(rpt, "帳票サーバー", "Typst", "PDF 帳票の生成")',
    '    ContainerQueue(bus, "イベント基盤", "Kafka", "サブシステム間の非同期連携")',
    '    ContainerDb(db, "業務 DB", "PostgreSQL 17", "サブシステムごとのスキーマ")',
    '    ContainerDb(cache, "キャッシュ", "Redis", "セッション・参照データ")',
    '    ContainerDb(obj, "オブジェクトストレージ", "S3 互換", "帳票・添付ファイル")',
    '  }',
    '  System_Ext(idp, "社内IdP")',
    '  System_Ext(edi, "EDI 網")',
    '  Rel(user, web, "使う", "HTTPS")',
    '  Rel(customer, portal, "使う", "HTTPS")',
    '  Rel(web, gw, "API 呼び出し", "JSON/HTTPS")',
    '  Rel(portal, gw, "API 呼び出し", "JSON/HTTPS")',
    '  Rel(gw, core, "転送")',
    '  Rel(gw, idp, "トークン検証", "OIDC")',
    '  Rel(core, db, "読み書き", "SQL")',
    '  Rel(core, cache, "参照")',
    '  BiRel(core, bus, "イベント")',
    '  Rel(batch, db, "集計", "SQL")',
    '  Rel(batch, bus, "購読")',
    '  Rel(core, rpt, "帳票要求")',
    '  Rel(rpt, obj, "保存")',
    '  BiRel(batch, edi, "電文", "AS2")',
    '  UpdateLayoutConfig($c4ShapeInRow="4", $c4BoundaryInRow="1")',
  ]);
  out('### 2.3 配置図（architecture）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm(
    [
      'architecture-beta',
      '  group dc(cloud)[東京データセンター]',
      '  group dmz(internet)[DMZ] in dc',
      '  group app(server)[アプリケーション層] in dc',
      '  group data(database)[データ層] in dc',
      '  service lb(internet)[ロードバランサー] in dmz',
      '  service gw(server)[API ゲートウェイ] in dmz',
      '  service web(server)[業務画面] in app',
      '  service api(server)[業務 API] in app',
      '  service batch(server)[バッチ] in app',
      '  service bus(server)[イベント基盤] in app',
      '  service db(database)[業務 DB] in data',
      '  service replica(database)[参照用レプリカ] in data',
      '  service obj(disk)[オブジェクトストレージ] in data',
      ...(N ? ['  service cache(database)[キャッシュ] in data'] : []),
      '  junction j1 in app',
      '  lb:R --> L:gw',
      '  gw:B --> T:web',
      '  web:R --> L:api',
      '  api:B --> T:j1',
      '  j1:L --> R:batch',
      '  j1:R --> L:bus',
      '  api:R --> L:db',
      '  db:B --> T:replica',
      '  batch:B --> T:obj',
      ...(N ? ['  api:T --> B:cache'] : []),
    ],
    true,
  );
  out('### 2.4 配置図（C4 Deployment）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm([
    'C4Deployment',
    '  title 本番環境の配置',
    '  Deployment_Node(dc, "東京データセンター", "オンプレミス") {',
    '    Deployment_Node(dmz, "DMZ", "VLAN 10") {',
    '      Container(lb, "ロードバランサー", "HAProxy")',
    '      Container(gw, "API ゲートウェイ", "Envoy")',
    '    }',
    '    Deployment_Node(k8s, "アプリ用クラスター", "Kubernetes 1.31") {',
    '      Deployment_Node(ns1, "名前空間 nova-core", "Pod × 24") {',
    '        Container(api, "業務 API", "Rust")',
    '        Container(web, "業務画面", "nginx")',
    '      }',
    '      Deployment_Node(ns2, "名前空間 nova-batch", "CronJob") {',
    '        Container(batch, "バッチ", "Rust")',
    '      }',
    '    }',
    '    Deployment_Node(dbn, "DB サーバー", "RHEL 9 × 2") {',
    '      ContainerDb(db, "業務 DB", "PostgreSQL 17 主")',
    '      ContainerDb(rep, "レプリカ", "PostgreSQL 17 副")',
    '    }',
    '  }',
    '  Deployment_Node(dr, "大阪データセンター", "災害対策") {',
    '    ContainerDb(drdb, "待機 DB", "PostgreSQL 17")',
    '  }',
    '  Rel(lb, gw, "HTTPS")',
    '  Rel(gw, api, "HTTP/2")',
    '  Rel(gw, web, "HTTP")',
    '  Rel(api, db, "SQL")',
    '  Rel(batch, db, "SQL")',
    '  Rel(db, rep, "同期レプリケーション")',
    '  Rel(db, drdb, "非同期レプリケーション")',
  ]);
  out('### 2.5 論理レイヤー（ブロック図）', '');
  mm([
    'block-beta',
    '  columns 4',
    '  ui["プレゼンテーション層"]:4',
    '  web["業務画面"] portal["顧客ポータル"] mobile["ハンディ端末"] bi["BI ツール"]',
    '  space:4',
    '  gw["API ゲートウェイ（認可・流量制御・監査）"]:4',
    '  block:app:4',
    '    columns 4',
    '    ord["受注"] inv["在庫"] shp["出荷"] pur["購買"]',
    '    bil["請求"] acc["会計"] hrm["人事"] aut["認証"]',
    '    ntf["通知"] rpt["帳票"] ana["分析"] ext["外部連携"]',
    '  end',
    '  bus<["イベント基盤"]>(down):4',
    '  db[("業務 DB")]:2 obj[("オブジェクトストレージ")] dwh[("DWH")]',
    '  ui --> gw',
    '  gw --> app',
    '  style gw fill:#ebf3fc,stroke:#0f6cbd',
  ]);
  out('### 2.6 機能の全体像（マインドマップ）', '');
  mm([
    'mindmap',
    '  root((NOVA))',
    ...SUBS.flatMap((s, i) => [`    ${i % 3 === 0 ? `${s.code}[${s.ja}]` : i % 3 === 1 ? `${s.code}(${s.ja})` : `${s.code}{{${s.ja}}}`}`, ...s.usecases.slice(0, 3).map((u) => `      ${u.replace(/を.*$/, '')}`)]),
  ]);
  out('### 2.7 サブシステム間の依存（パッケージ図）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm([
    'flowchart LR',
    '  subgraph P_FRONT["«package» front"]',
    '    direction TB',
    '    pWeb["業務画面"]',
    '    pPortal["顧客ポータル"]',
    '  end',
    '  subgraph P_SALES["«package» sales"]',
    '    direction TB',
    '    ORD["受注管理"]',
    '    SHP["出荷・物流"]',
    '    BIL["請求・入金"]',
    '  end',
    '  subgraph P_SCM["«package» scm"]',
    '    direction TB',
    '    INV["在庫管理"]',
    '    PUR["購買・調達"]',
    '  end',
    '  subgraph P_BACK["«package» backoffice"]',
    '    direction TB',
    '    ACC["会計・仕訳"]',
    '    HRM["人事・勤怠"]',
    '  end',
    '  subgraph P_COMMON["«package» common"]',
    '    direction TB',
    '    AUT["認証・権限"]',
    '    NTF["通知"]',
    '    RPT["帳票"]',
    '    EXT["外部連携"]',
    '    ANA["分析・需要予測"]',
    '  end',
    '  P_FRONT -.->|"«use»"| P_SALES',
    '  P_FRONT -.->|"«use»"| P_SCM',
    '  ORD -->|"«import»"| INV',
    '  ORD --> SHP --> BIL --> ACC',
    '  PUR --> INV',
    '  PUR --> ACC',
    '  HRM --> ACC',
    '  P_SALES -.->|"«access»"| P_COMMON',
    '  P_SCM -.->|"«access»"| P_COMMON',
    '  P_BACK -.->|"«access»"| P_COMMON',
    '  ANA -.-> ORD',
    '  ANA -.-> INV',
    '  classDef pkg fill:#f5f5f5,stroke:#8a8886',
  ]);

  // ============================================================ 3. 共通設計方針
  out('## 3. 共通設計方針', '', '### 3.1 アーキテクチャの原則', '');
  para(ALL_NOUNS, ALL_ACTORS, 3);
  bullets(['サブシステムは自分のスキーマだけを直接読み書きする', '他のサブシステムのデータは API またはイベントで受け取る', '更新系の API はすべて冪等キーを受け付ける', '外部への通信は承認済みの接続先だけに限り、送信内容を監査ログに残す', '画面に表示する日時は日本時間に変換する'], true);
  out('### 3.2 共通クラス（プロファイル図）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm([
    'classDiagram',
    '  direction TB',
    '  class Entity {',
    '    <<stereotype>>',
    '    +Id id',
    '    +int version',
    '    +DateTime createdAt',
    '    +DateTime updatedAt',
    '  }',
    '  class AggregateRoot {',
    '    <<stereotype>>',
    '    -List~DomainEvent~ events',
    '    +pullEvents() List~DomainEvent~',
    '  }',
    '  class ValueObject {',
    '    <<stereotype>>',
    '    +equals(other) bool',
    '  }',
    '  class DomainEvent {',
    '    <<interface>>',
    '    +String eventId',
    '    +DateTime occurredAt',
    '    +String aggregateId',
    '  }',
    '  class Repository~T~ {',
    '    <<interface>>',
    '    +findById(id) T',
    '    +save(entity T) void',
    '    +delete(id) void',
    '  }',
    '  class Result~T~ {',
    '    <<enumeration>>',
    '    Ok(T)',
    '    Err(AppError)',
    '  }',
    '  class AppError {',
    '    +String code',
    '    +String message',
    '    +int httpStatus',
    '    +bool retryable',
    '  }',
    '  class Money {',
    '    +Decimal amount',
    '    +String currency',
    '    +add(other) Money',
    '  }',
    '  class AuditTrail {',
    '    <<abstract>>',
    '    +String operator',
    '    +record(action)* void',
    '  }',
    '  Entity <|-- AggregateRoot',
    '  ValueObject <|-- Money',
    '  AggregateRoot o-- DomainEvent : events',
    '  Repository~T~ ..> AggregateRoot : 保存する',
    '  Result~T~ --> AppError',
    '  AuditTrail <|-- AggregateRoot',
    '  note for AggregateRoot "集約の外から内部のエンティティを直接変更しない"',
  ]);
  out('### 3.3 API ゲートウェイの内部構造（コンポジット構造図の代替）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm([
    'flowchart LR',
    '  pIn(("in:HTTPS"))',
    '  subgraph GW["API ゲートウェイ"]',
    '    direction LR',
    '    tls["TLS 終端"] --> authz["認可フィルター"]',
    '    authz --> rate["流量制御"]',
    '    rate --> route["ルーティング"]',
    '    authz -.-> audit["監査ログ出力"]',
    '    subgraph CB["サーキットブレーカー"]',
    '      direction TB',
    '      cbClosed["閉"] --> cbOpen["開"] --> cbHalf["半開"] --> cbClosed',
    '    end',
    '    route --> CB',
    '  end',
    '  pOut(("out:HTTP/2"))',
    '  pIdp(("idp:OIDC"))',
    '  pIn --> tls',
    '  CB --> pOut',
    '  authz <--> pIdp',
  ]);
  out('### 3.4 電文の形式（パケット図）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm([
    'packet-beta',
    '  title イベント電文のヘッダー（64 バイト）',
    '  0-7: "版"',
    '  8-15: "種別"',
    '  16-31: "フラグ"',
    '  32-63: "長さ"',
    '  64-191: "イベント ID（UUID）"',
    '  192-255: "発生日時（UNIX ミリ秒）"',
    '  256-383: "集約 ID"',
    '  384-447: "相関 ID"',
    '  448-479: "送信元サブシステム"',
    '  480-511: "チェックサム"',
  ]);
  mm([
    'packet-beta',
    '  title 全銀形式の振込データ（ヘッダーの先頭）',
    '  0-7: "区分"',
    '  8-23: "種別"',
    '  24-31: "コード区分"',
    '  32-111: "依頼人コード"',
    '  112-191: "依頼人名（カナ）"',
    '  192-223: "取組日"',
    '  224-255: "銀行番号"',
  ]);
  out('### 3.5 相互作用概要図（受注から入金まで）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm(
    [
      'flowchart TB',
      '  start(["開始"]) --> sd1',
      '  subgraph sd1["sd 受注を登録する（4.4 参照）"]',
      '    a1["営業担当 → 受注API"] --> a2["受注API → 与信サービス"]',
      '  end',
      '  sd1 --> d1{"与信 OK？"}',
      '  d1 -->|"いいえ"| sd2',
      '  subgraph sd2["sd 与信を確認する"]',
      '    b1["与信担当 → 受注API"] --> b2["受注API → 顧客"]',
      '  end',
      '  sd2 --> d1',
      '  d1 -->|"はい"| sd3',
      '  subgraph sd3["sd 在庫を引き当てる（5.4 参照）"]',
      '    c1["受注API → 在庫API"] --> c2["在庫API → 倉庫"]',
      '  end',
      ...(N ? ['  sd3 --> d3{"在庫不足？"}', '  d3 -->|"はい"| hold["ref 受注を保留する"] --> sd3', '  d3 -->|"いいえ"| sd4'] : ['  sd3 --> sd4']),
      '  subgraph sd4["sd 出荷を確定する（6.4 参照）"]',
      '    e1["出荷API → 配送業者"] --> e2["出荷API → イベント基盤"]',
      '  end',
      '  sd4 --> sd5',
      '  subgraph sd5["sd 請求・入金（8.4 参照）"]',
      '    f1["請求API → 顧客"] --> f2["銀行 → 請求API"]',
      '  end',
      '  sd5 --> fin((("終了")))',
    ],
    true,
  );
  out('### 3.6 エラー処理の方針', '');
  para(ALL_NOUNS, ALL_ACTORS, 3);
  mm([
    'flowchart TD',
    '  E0["例外の発生"] --> E1{"業務エラー？"}',
    '  E1 -->|"はい"| E2["AppError に変換"] --> E3["4xx を返す"]',
    '  E1 -->|"いいえ"| E4{"再試行できる？"}',
    '  E4 -->|"はい"| E5["指数バックオフで再試行（最大 3 回）"]',
    '  E5 --> E6{"成功？"}',
    '  E6 -->|"はい"| E7(["処理を続ける"])',
    '  E6 -->|"いいえ"| E8["デッドレターへ退避"]',
    '  E4 -->|"いいえ"| E9["5xx を返す"]',
    '  E8 --> E10["運用担当へ通知"]',
    '  E9 --> E10',
    '  E10 --> E11[("障害記録")]',
    '  E3 --> E12[("操作ログ")]',
    '  classDef bad fill:#fde7e9,stroke:#d13438',
    '  classDef ok fill:#dff6dd,stroke:#107c10',
    '  class E8,E9 bad',
    '  class E7 ok',
  ]);
  table(
    ['分類', 'HTTP', '再試行', '利用者への表示', '記録先'],
    [
      ['入力エラー', '400', 'しない', '項目ごとのメッセージ', '操作ログ'],
      ['認証エラー', '401', 'しない', 'ログイン画面へ', '監査ログ'],
      ['権限エラー', '403', 'しない', '権限がありません', '監査ログ'],
      ['競合', '409', '画面から', '他の人が更新しました', '操作ログ'],
      ['外部の一時障害', '503', '自動（3 回）', 'しばらくしてから', '障害記録'],
      ['想定外', '500', 'しない', '管理者へ連絡', '障害記録'],
    ],
    'errpolicy',
  );
  out('### 3.7 タイミング図（イベント配信）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm([
    'gantt',
    '  title イベント配信のタイミング（ミリ秒）',
    '  dateFormat x',
    '  axisFormat %L',
    '  section 受注API',
    '    処理中     :o1, 0, 120ms',
    '    発行       :milestone, o2, 120, 0ms',
    '    待機       :o3, 120, 380ms',
    '  section イベント基盤',
    '    受付       :b1, 120, 30ms',
    '    複製       :b2, after b1, 60ms',
    '    配信       :b3, after b2, 40ms',
    '  section 在庫API',
    '    待機       :i1, 0, 250ms',
    '    引当       :crit, i2, 250, 150ms',
    '    完了通知   :i3, after i2, 20ms',
    '  section 通知',
    '    待機       :n1, 0, 250ms',
    '    メール送信 :n2, 250, 200ms',
  ]);
  mm([
    'gantt',
    '  title 夜間バッチの状態の時間変化',
    '  dateFormat HH:mm',
    '  axisFormat %H:%M',
    '  section 締め処理',
    '    待機       :w1, 22:00, 60m',
    '    実行       :active, w2, after w1, 90m',
    '  section 連携',
    '    待機       :x1, 22:00, 150m',
    '    送信       :crit, x2, after x1, 45m',
    '  section 集計',
    '    待機       :y1, 22:00, 195m',
    '    集計       :y2, after y1, 60m',
    '    完了       :milestone, y3, after y2, 0m',
  ]);
  out('### 3.8 認証の流れ（共通）', '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm(
    [
      'sequenceDiagram',
      '  autonumber',
      '  actor U as 利用者',
      '  participant B as ブラウザー',
      '  participant G as API ゲートウェイ',
      '  participant I as 社内IdP',
      '  participant A as 業務 API',
      '  U->>B: 業務画面を開く',
      '  B->>G: GET /app',
      '  G-->>B: 302 認可エンドポイントへ',
      '  B->>I: 認可要求（PKCE）',
      '  I->>U: ログイン画面',
      '  U->>I: ID とパスワード',
      ...(N ? ['  opt 社外からの接続', '    I->>U: ワンタイムコードを要求', '    U->>I: ワンタイムコード', '  end'] : []),
      '  I-->>B: 認可コード',
      '  B->>G: コールバック',
      '  G->>I: トークン要求',
      '  I-->>G: ID トークン・アクセストークン',
      '  G-->>B: セッション Cookie',
      '  loop 画面操作ごと',
      '    B->>G: API 呼び出し',
      '    G->>G: トークン検証・権限確認',
      '    G->>A: 転送（利用者 ID 付き）',
      '    A-->>G: 結果',
      '    G-->>B: 結果',
      '  end',
      '  Note over G,I: アクセストークンの有効期限は 15 分。更新トークンで延長する',
    ],
    true,
  );
  out('### 3.9 イベント配信の動的図（C4 Dynamic）', '');
  mm([
    'C4Dynamic',
    '  title 受注確定から出荷指示まで',
    '  Container(ord, "受注 API", "Rust")',
    '  ContainerQueue(bus, "イベント基盤", "Kafka")',
    '  Container(inv, "在庫 API", "Rust")',
    '  Container(shp, "出荷 API", "Rust")',
    '  ContainerDb(db, "業務 DB", "PostgreSQL")',
    '  Rel(ord, db, "受注を確定", "SQL")',
    '  Rel(ord, bus, "OrderConfirmed を発行")',
    '  Rel(bus, inv, "購読")',
    '  Rel(inv, db, "在庫を引当", "SQL")',
    '  Rel(inv, bus, "StockAllocated を発行")',
    '  Rel(bus, shp, "購読")',
    '  Rel(shp, db, "出荷指示を作成", "SQL")',
  ]);

  // ============================================================ 4〜15. サブシステム
  SUBS.forEach((s0, idx) => subsystem(4 + idx, s0));

  function subsystem(no: number, s0: Sub) {
    const s = variant(s0);
    const m = s.ents[s.main];
    const people = [...s.actors, 'システム'];
    const C = s.code;
    out(`## ${no}. ${s.ja}サブシステム（${C}）`, '', `### ${no}.1 概要`, '');
    para(s.nouns, people, 3);
    para(s.nouns, people, 2);
    bullets(s.usecases.map((u, i) => `${C}-UC-${String(i + 1).padStart(2, '0')}：${u}`));

    out(`### ${no}.2 ユースケース図`, '');
    para(s.nouns, people);
    mm(useCase(s), changedUseCase(s0, s));

    out(`### ${no}.3 ドメインモデル（クラス図）`, '');
    para(s.nouns, people);
    mm(classDiagram(s), s0 !== s);
    out(`#### ${no}.3.1 オブジェクト図（具体例）`, '');
    mm(objectDiagram(s));

    out(`### ${no}.4 主要な処理の流れ（シーケンス図）`, '', `#### ${no}.4.1 ${s.usecases[1]}`, '');
    para(s.nouns, people);
    mm(seqRegister(s), C === 'ORD' || C === 'AUT' || C === 'SHP');
    out(`#### ${no}.4.2 承認・取消`, '');
    para(s.nouns, people);
    mm(seqApprove(s), C === 'SHP');
    out(`#### ${no}.4.3 外部との連携`, '');
    para(s.nouns, people);
    mm(seqExternal(s), C === 'SHP' || C === 'NTF');
    out(`#### ${no}.4.4 コミュニケーション図`, '');
    mm(communication(s), C === 'EXT' || C === 'SHP');

    out(`### ${no}.5 状態遷移（状態マシン図）`, '');
    para(s.nouns, people);
    mm(stateMachine(s), C === 'ORD' || C === 'NTF' || C === 'AUT');

    out(`### ${no}.6 業務の流れ（アクティビティ図）`, '');
    para(s.nouns, people);
    mm(activity(s), C === 'INV' || C === 'RPT' || C === 'PUR');

    out(`### ${no}.7 コンポーネント構成`, '');
    mm(component(s), C === 'EXT' || C === 'SHP' || C === 'NTF');

    out(`### ${no}.8 データモデル（ER 図）`, '');
    para(s.nouns, people);
    mm(er(s), s0 !== s);
    out(`#### ${no}.8.1 エンティティ定義`, '');
    for (const e of s.ents) {
      out(`##### ${e.ja}（${e.en}）`, '');
      table(
        ['No', '項目', '型', '桁', '必須', 'キー', '説明'],
        e.attrs.map((a, i) => [String(i + 1), a.name, a.type, C === 'ACC' && N && a.type === 'decimal' ? '18,2' : TYPE_LEN[a.type], a.pk || i < 2 ? '○' : '', [a.pk ? 'PK' : '', a.fk ? 'FK' : ''].filter(Boolean).join(', '), describe(s, e, a)]),
        `${C}.${e.en}`,
      );
      if (C === 'ACC' && N && e.attrs.some((a) => a.type === 'decimal')) chg.tables++;
    }

    out(`### ${no}.9 画面一覧`, '');
    const screens = s.ents.flatMap((e, i) =>
      i < 4
        ? [
            [`${C}-S${String(i * 2 + 1).padStart(2, '0')}`, `${e.ja}一覧`, `${e.ja}を条件で検索し、一覧で表示する`, s.actors[i % s.actors.length]],
            [`${C}-S${String(i * 2 + 2).padStart(2, '0')}`, `${e.ja}詳細`, `${e.ja}の登録・変更・削除を行う`, s.actors[(i + 1) % s.actors.length]],
          ]
        : [],
    );
    if (N && C === 'SHP') {
      screens[3] = [screens[3][0], screens[3][1], `${screens[3][2]}。配送業者ごとの締め時刻を表示する`, screens[3][3]];
      chg.tables++;
    }
    table(['画面 ID', '画面名', '概要', '主な利用者'], screens, `${C}.screens`);

    out(`### ${no}.10 API 一覧`, '');
    const apis = apiList(s);
    table(['No', 'メソッド', 'パス', '概要', '権限', '冪等'], apis.map((a, i) => [String(i + 1), ...a]), `${C}.api`);

    out(`### ${no}.11 API 仕様（${m.ja}の登録）`, '');
    para(s.nouns, people);
    out('要求の例：', '', '```http', `POST /api/v1/${s.res} HTTP/1.1`, 'Content-Type: application/json', 'Idempotency-Key: 7f3c2a10-1c55-4d1e-9a7e-0b5d2f6e8c41', '', ...jsonBody(s, m), '```', '');
    if (N && C === 'BIL') chg.code++;
    out('応答の例：', '', '```json', '{', `  "${lowerFirst(m.en)}Id": "${C}-2026-000123",`, '  "version": 1,', `  "status": "${s.states[0]}",`, '  "createdAt": "2026-12-07T10:15:00+09:00"', '}', '```', '');

    out(`### ${no}.12 テーブル定義（DDL）`, '');
    out('```sql', ...ddl(s), '```', '');
    if (N && C === 'ACC') chg.code++;

    out(`### ${no}.13 エラーコード`, '');
    table(['コード', 'メッセージ', '原因', '対処'], errors(s), `${C}.err`);

    out(`### ${no}.14 設計上の注意`, '');
    para(s.nouns, people, 3);
    bullets([`${m.ja}の更新は楽観ロック（version 列）で競合を検出する`, `${s.exts[0]}への接続はタイムアウトを 5 秒とする`, `${m.ja}の削除は論理削除とし、${s.nouns[1]}から参照されている間は削除できない`, `一覧画面は 1 ページ 100 件、最大 10,000 件まで表示する`]);
    para(s.nouns, people, 2);

    // 版で差がある節
    if (C === 'HRM') {
      const old = capture(() => {
        out(`### ${no}.15 旧勤怠システムとの並行稼働`, '');
        para(s.nouns, people, 3);
        mm([
          'flowchart LR',
          '  old[("旧勤怠システム")] -->|"日次 CSV"| conv["変換バッチ"]',
          '  conv --> nova["NOVA 人事・勤怠"]',
          '  nova -->|"差異レポート"| hr["人事部"]',
          '  hr -->|"修正指示"| old',
        ]);
        table(['期間', '正とするシステム', '確認方法'], [['2027-01〜03', '旧勤怠システム', '差異レポートを毎日確認'], ['2027-04〜06', 'NOVA', '差異レポートを週次で確認']], 'HRM.parallel');
      });
      if (N) chg.sections++;
      else out(...old);
    }
    if (C === 'ANA' && N) {
      chg.sections++;
      chg.diagrams += 2;
      out(`### ${no}.15 需要予測モデルの再学習（第 2.0 版で追加）`, '', '予測精度が下がったことを検知したら、直近 36 か月の売上実績でモデルを再学習し、評価を経て本番へ切り替える。', '');
      mm([
        'flowchart LR',
        '  mon["精度の監視（毎週）"] --> chk{"MAPE が 15% を超えた？"}',
        '  chk -->|"いいえ"| mon',
        '  chk -->|"はい"| ext["学習データの抽出（36 か月）"]',
        '  ext --> train["再学習"] --> eval["評価（直近 3 か月で検証）"]',
        '  eval --> ok{"現行より良い？"}',
        '  ok -->|"はい"| appr["経営企画の承認"] --> deploy["本番へ切替"]',
        '  ok -->|"いいえ"| keep["現行モデルを継続"]',
      ]);
      mm(['xychart-beta', '  title "再学習前後の予測誤差（MAPE %）"', '  x-axis ["7月", "8月", "9月", "10月", "11月", "12月"]', '  y-axis "MAPE（%）" 0 --> 30', '  bar [9.8, 11.2, 13.5, 16.1, 17.4, 8.6]', '  line [9.8, 11.2, 13.5, 16.1, 17.4, 8.6]']);
      table(['項目', '値'], [['監視の頻度', '毎週月曜 6:00'], ['再学習の基準', 'MAPE 15% 超が 2 週連続'], ['学習データ', '直近 36 か月'], ['承認者', '経営企画部長']], 'ANA.retrain');
    }
  }

  /** 新版のサブシステム定義（差分の評価用の変更を入れる） */
  function variant(s: Sub): Sub {
    if (!N) return s;
    const c = structuredClone(s);
    switch (s.code) {
      case 'ORD': {
        const e = c.ents[c.main];
        e.attrs.splice(7, 0, { name: '保留理由', type: 'string', pk: false, fk: false });
        return c;
      }
      case 'INV':
        c.ents.push(ent('ロット:Lot:ロット番号*,商品コード>,製造日@,使用期限@,品質区分'));
        c.rels.push(...rels('ロット ||--o{ 在庫 : 識別'));
        return c;
      case 'SHP':
        c.exts[0] = '配送連携ゲートウェイ';
        return c;
      case 'PUR':
        c.usecases.splice(1, 1);
        c.usecases.push('発注を一括承認する');
        return c;
      case 'BIL':
        c.ents[0].attrs.splice(2, 0, { name: '登録番号', type: 'string', pk: false, fk: false });
        return c;
      case 'AUT':
        c.states[3] = 'ロック中';
        return c;
      case 'NTF':
        c.exts.push('SMS配信サービス');
        return c;
      default:
        return s;
    }
  }
  function changedUseCase(a: Sub, b: Sub) {
    return a.usecases.join() !== b.usecases.join();
  }

  // ============================================================ 16. データモデル全体
  const no16 = 4 + SUBS.length;
  out(`## ${no16}. データモデル全体とデータ連携`, '', `### ${no16}.1 主要エンティティの関連（全体 ER 図）`, '');
  para(ALL_NOUNS, ALL_ACTORS, 3);
  mm(
    [
      'erDiagram',
      '  顧客 ||--o{ 受注 : 発注する',
      '  受注 ||--|{ 受注明細 : 含む',
      '  受注明細 }o--|| 商品 : 参照',
      '  受注 ||--o{ 出荷指示 : 出荷',
      '  出荷指示 ||--o{ 請求明細 : 請求対象',
      '  請求 ||--|{ 請求明細 : 含む',
      '  顧客 ||--o{ 請求 : 請求先',
      '  請求 ||--o{ 消込 : 消込',
      '  入金 ||--o{ 消込 : 充当',
      '  請求 ||--o{ 仕訳 : 売上計上',
      '  発注 ||--o{ 仕訳 : 仕入計上',
      '  仕入先 ||--o{ 発注 : 受注',
      '  発注 ||--o{ 入荷 : 入荷',
      '  入荷 ||--o{ 在庫 : 入庫',
      '  商品 ||--o{ 在庫 : 在庫',
      ...(N ? ['  ロット ||--o{ 在庫 : 識別', '  商品 ||--o{ ロット : 製造'] : []),
      '  社員 ||--o{ 受注 : 担当',
      '  社員 ||--|| 利用者 : 対応',
      '  利用者 ||--o{ 監査ログ : 操作',
      '  商品 ||--o{ 予測結果 : 予測',
      '  取引先 ||--o{ 連携定義 : 契約',
    ],
    true,
  );
  out(`### ${no16}.2 データの流れ（サンキー図）`, '', '> サンキー図は Mermaid の仕様で名前に英数字しか使えないため、英語で表記する。', '');
  mm(
    [
      'sankey-beta',
      'Portal,Order,420',
      'Sales,Order,780',
      'EDI,Order,300',
      'Order,Inventory,1350',
      'Order,Cancel,150',
      'Inventory,Shipping,1280',
      'Inventory,Backorder,70',
      'Shipping,Billing,1250',
      'Shipping,Return,30',
      `Billing,Payment,${N ? 1190 : 1150}`,
      `Billing,Dunning,${N ? 60 : 100}`,
      `Payment,Accounting,${N ? 1190 : 1150}`,
      'Dunning,Accounting,40',
    ],
    true,
  );
  out(`### ${no16}.3 データ量の内訳（ツリーマップ）`, '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm(
    [
      'treemap-beta',
      '  "業務 DB（GB）"',
      '    "販売"',
      '      "受注": 120',
      '      "出荷": 85',
      '      "請求": 64',
      '    "調達・在庫"',
      `      "在庫": ${N ? 150 : 96}`,
      '      "購買": 48',
      '    "管理"',
      '      "会計": 110',
      '      "人事": 22',
      '      "監査ログ": 240',
      '    "共通"',
      '      "通知": 35',
      '      "帳票": 180',
      '      "外部連携": 70',
    ],
    true,
  );
  out(`### ${no16}.4 イベント一覧`, '');
  table(
    ['イベント', '発行元', '購読先', '内容', '保持期間'],
    SUBS.flatMap((s, i) => [
      [`${s.ents[s.main].en}Created`, s.ja, SUBS[(i + 1) % SUBS.length].ja, `${s.ents[s.main].ja}を登録した`, '7 日'],
      [`${s.ents[s.main].en}Changed`, s.ja, `${SUBS[(i + 2) % SUBS.length].ja}・分析・需要予測`, `${s.ents[s.main].ja}の状態が変わった`, '7 日'],
    ]),
    'events',
  );

  // ============================================================ 17. 非機能要件
  const no17 = no16 + 1;
  out(`## ${no17}. 非機能要件`, '', `### ${no17}.1 要求の関係（要求図）`, '');
  para(ALL_NOUNS, ALL_ACTORS, 3);
  mm(
    [
      'requirementDiagram',
      '  requirement "可用性" {',
      '    id: "NFR-1"',
      '    text: "業務時間帯の稼働率 99.9% 以上"',
      '    risk: high',
      '    verifymethod: analysis',
      '  }',
      '  performanceRequirement "応答時間" {',
      '    id: "NFR-2"',
      '    text: "画面操作の 95% を 2 秒以内に応答"',
      `    risk: ${N ? 'high' : 'medium'}`,
      '    verifymethod: test',
      '  }',
      '  performanceRequirement "同時利用" {',
      '    id: "NFR-3"',
      '    text: "同時に 800 人が利用できる"',
      '    risk: medium',
      '    verifymethod: test',
      '  }',
      '  interfaceRequirement "外部接続" {',
      '    id: "NFR-4"',
      '    text: "承認済みの接続先だけに通信する"',
      '    risk: high',
      '    verifymethod: inspection',
      '  }',
      '  designConstraint "データ保管" {',
      '    id: "NFR-5"',
      '    text: "取引データを 10 年間保管する"',
      '    risk: low',
      '    verifymethod: inspection',
      '  }',
      '  physicalRequirement "災害対策" {',
      '    id: "NFR-6"',
      '    text: "RPO 15 分・RTO 4 時間"',
      '    risk: medium',
      '    verifymethod: demonstration',
      '  }',
      ...(N
        ? ['  functionalRequirement "多要素認証" {', '    id: "NFR-7"', '    text: "社外からの接続は多要素認証を必須とする"', '    risk: high', '    verifymethod: test', '  }']
        : []),
      '  element "API ゲートウェイ" {',
      '    type: "コンテナ"',
      '    docref: "2.2"',
      '  }',
      '  element "大阪データセンター" {',
      '    type: "拠点"',
      '    docref: "2.4"',
      '  }',
      '  element "負荷試験" {',
      '    type: "試験"',
      '    docref: "TEST-PERF-01"',
      '  }',
      '  "可用性" - contains -> "災害対策"',
      '  "応答時間" - derives -> "同時利用"',
      '  "API ゲートウェイ" - satisfies -> "外部接続"',
      '  "大阪データセンター" - satisfies -> "災害対策"',
      '  "負荷試験" - verifies -> "応答時間"',
      '  "負荷試験" - verifies -> "同時利用"',
      '  "データ保管" - traces -> "可用性"',
      ...(N ? ['  "API ゲートウェイ" - satisfies -> "多要素認証"', '  "外部接続" - refines -> "多要素認証"'] : []),
    ],
    true,
  );
  out(`### ${no17}.2 性能目標と実測`, '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm(
    [
      'xychart-beta',
      '  title "主要画面の応答時間（95 パーセンタイル）"',
      '  x-axis ["受注登録", "在庫照会", "出荷指示", "請求書発行", "仕訳起票", "勤怠打刻", "帳票出力", "ダッシュボード"]',
      '  y-axis "秒" 0 --> 4',
      `  bar [1.2, 0.6, 1.4, ${N ? '1.6' : '2.3'}, 1.1, 0.4, 3.1, ${N ? '1.9' : '2.8'}]`,
      '  line [2, 2, 2, 2, 2, 2, 2, 2]',
    ],
    true,
  );
  mm([
    'xychart-beta horizontal',
    '  title "サブシステム別の 1 日の API 呼び出し（万回）"',
    `  x-axis [${SUBS.map((s) => `"${s.ja}"`).join(', ')}]`,
    '  y-axis "万回" 0 --> 120',
    '  bar [96, 110, 54, 31, 42, 38, 77, 104, 88, 26, 19, 47]',
  ]);
  mm(
    [
      'xychart-beta',
      '  title "月別の受注件数と前年"',
      '  x-axis ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"]',
      '  y-axis "件数" 0 --> 16000',
      `  bar [8200, 8800, 12400, 9100, 9300, 10200, 11000, 9800, 12900, 11800, 12600, ${N ? 15200 : 14100}]`,
      '  line [7600, 8100, 11200, 8700, 8800, 9500, 10100, 9200, 11700, 11000, 11900, 13300]',
    ],
    true,
  );
  out(`### ${no17}.3 品質特性の評価（レーダーチャート）`, '');
  mm(
    [
      'radar-beta',
      '  title 品質特性（5 段階）',
      '  axis q1["機能適合性"], q2["性能効率性"], q3["互換性"], q4["使用性"], q5["信頼性"], q6["セキュリティ"], q7["保守性"], q8["移植性"]',
      '  curve c1["現行システム"]{3, 2, 2, 2, 3, 3, 2, 1}',
      '  curve c2["NOVA 目標"]{4, 4, 4, 4, 5, 5, 4, 3}',
      ...(N ? ['  curve c3["NOVA 結合試験"]{4, 3, 4, 4, 4, 5, 4, 3}'] : []),
      '  max 5',
      '  min 0',
    ],
    true,
  );
  out(`### ${no17}.4 リスクの評価（4 象限）`, '');
  mm(
    [
      'quadrantChart',
      '  title 移行リスクの評価',
      '  x-axis 影響小 --> 影響大',
      '  y-axis 発生しにくい --> 発生しやすい',
      '  quadrant-1 重点対策',
      '  quadrant-2 監視',
      '  quadrant-3 受容',
      '  quadrant-4 予防策',
      '  データ移行の不整合: [0.82, 0.71]',
      '  外部連携の仕様差: [0.66, 0.58]',
      '  利用者の習熟不足: [0.42, 0.77]',
      `  性能の未達: [0.74, ${N ? '0.28' : '0.45'}]`,
      '  帳票レイアウトの差異: [0.25, 0.62]',
      '  権限設定の漏れ: [0.88, 0.22]',
      '  夜間バッチの遅延: [0.55, 0.35]',
      '  証明書の期限切れ: [0.61, 0.12]',
    ],
    true,
  );
  out(`### ${no17}.5 障害の内訳（結合試験）`, '');
  mm(
    [
      'pie showData',
      '  title 結合試験で見つかった不具合の分類',
      `  "仕様の誤り" : ${N ? 38 : 42}`,
      '  "実装の誤り" : 77',
      '  "データの誤り" : 25',
      '  "環境の問題" : 12',
      `  "外部連携" : ${N ? 23 : 18}`,
    ],
    true,
  );
  mm(['pie', '  title サブシステム別の画面数', ...SUBS.map((s) => `  "${s.ja}" : ${8 + (s.ents.length % 3) * 2}`)]);
  table(
    ['分類', '要求', '目標値', '測定方法'],
    [
      ['可用性', '稼働率', '99.9%（業務時間帯）', '監視基盤の月次集計'],
      ['性能', '画面応答', '95% が 2 秒以内', '負荷試験'],
      ['性能', 'バッチ', '夜間 4 時間以内', '実行ログ'],
      ['拡張性', '利用者数', '同時 800 人', '負荷試験'],
      ['セキュリティ', '外部通信', '承認済みの接続先のみ', '設定の確認・通信ログ'],
      ['保守性', '設計書', '図を含めて Markdown で版管理', 'レビュー'],
      ['災害対策', 'RPO / RTO', '15 分 / 4 時間', '切替訓練（年 2 回）'],
    ],
    'nfr',
  );

  // ============================================================ 18. 移行・運用・開発体制
  const no18 = no17 + 1;
  out(`## ${no18}. 移行・運用・開発体制`, '', `### ${no18}.1 全体計画（ガントチャート）`, '');
  para(ALL_NOUNS, ALL_ACTORS, 3);
  mm(
    [
      'gantt',
      '  title NOVA 導入計画',
      '  dateFormat YYYY-MM-DD',
      '  axisFormat %Y/%m',
      '  excludes weekends',
      '  section 設計',
      '    要件定義        :done, r1, 2026-01-05, 60d',
      '    基本設計        :done, d1, after r1, 50d',
      `    詳細設計        :active, d2, after d1, ${N ? 70 : 60}d`,
      '  section 開発',
      '    受注・在庫・出荷 :crit, i1, after d2, 80d',
      '    購買・請求・会計 :i2, after d2, 90d',
      '    人事・認証・通知 :i3, after d2, 70d',
      '    帳票・分析・連携 :i4, after d2, 85d',
      '  section 試験',
      '    結合試験        :t1, after i2, 45d',
      '    総合試験        :crit, t2, after t1, 40d',
      '    受入試験        :t3, after t2, 30d',
      '  section 移行',
      '    データ移行リハーサル :m1, after t1, 60d',
      ...(N ? ['    並行稼働        :m3, after t3, 20d'] : []),
      '    本番移行        :milestone, m2, after t3, 0d',
    ],
    true,
  );
  out(`### ${no18}.2 ブランチ戦略（Git グラフ）`, '');
  para(ALL_NOUNS, ALL_ACTORS);
  mm(
    [
      'gitGraph',
      '  commit id: "初版"',
      '  commit id: "骨子"',
      '  branch develop',
      '  checkout develop',
      '  commit id: "共通方針"',
      '  branch "feature/order"',
      '  checkout "feature/order"',
      '  commit id: "受注の設計"',
      '  commit id: "与信の設計"',
      '  checkout develop',
      '  branch "feature/stock"',
      '  checkout "feature/stock"',
      '  commit id: "在庫の設計"',
      '  checkout develop',
      '  merge "feature/order"',
      '  merge "feature/stock"',
      '  commit id: "レビュー反映"',
      '  checkout main',
      '  merge develop tag: "v1.0"',
      '  commit id: "誤記修正" type: REVERSE',
      '  checkout develop',
      '  cherry-pick id: "誤記修正"',
      ...(N
        ? [
            '  branch "feature/hold"',
            '  checkout "feature/hold"',
            '  commit id: "受注の保留" type: HIGHLIGHT',
            '  commit id: "ロット管理"',
            '  checkout develop',
            '  merge "feature/hold"',
            '  commit id: "多要素認証"',
            '  checkout main',
            '  merge develop tag: "v2.0"',
          ]
        : ['  commit id: "次版の準備"']),
    ],
    true,
  );
  out(`### ${no18}.3 課題の状況（かんばん）`, '');
  mm(
    [
      'kanban',
      '  todo[未着手]',
      "    k1[帳票レイアウトの確定]@{ assigned: 'rpt-team', ticket: 'NOVA-301', priority: 'High' }",
      "    k2[証明書更新手順の作成]@{ assigned: 'ops-team', ticket: 'NOVA-322', priority: 'Low' }",
      ...(N ? [] : ["    k3[受注の保留機能]@{ assigned: 'ord-team', ticket: 'NOVA-287', priority: 'Very High' }"]),
      '  doing[対応中]',
      "    k4[データ移行ツール]@{ assigned: 'mig-team', ticket: 'NOVA-210', priority: 'Very High' }",
      "    k5[負荷試験シナリオ]@{ assigned: 'qa-team', ticket: 'NOVA-255', priority: 'High' }",
      ...(N ? ["    k3[受注の保留機能]@{ assigned: 'ord-team', ticket: 'NOVA-287', priority: 'Very High' }"] : []),
      '  review[レビュー待ち]',
      "    k6[権限一覧の見直し]@{ assigned: 'aut-team', ticket: 'NOVA-240' }",
      '  done[完了]',
      "    k7[共通エラー方針]@{ assigned: 'arch-team', ticket: 'NOVA-102' }",
      "    k8[イベント電文の形式]@{ assigned: 'arch-team', ticket: 'NOVA-118' }",
    ],
    true,
  );
  out(`### ${no18}.4 これまでの歩み（タイムライン）`, '');
  mm(
    [
      'timeline',
      '  title NOVA プロジェクトの歩み',
      '  section 2025 年',
      '    4 月 : 構想の立ち上げ',
      '    9 月 : 現行業務の調査 : 課題の整理',
      '  section 2026 年',
      '    1 月 : 要件定義の開始',
      '    4 月 : 基本設計 : 設計書の Markdown 化',
      '    9 月 : 詳細設計 第 1.0 版',
      ...(N ? ['    12 月 : 詳細設計 第 2.0 版 : 受注の保留・ロット管理を追加'] : []),
      '  section 2027 年',
      '    4 月 : 結合試験',
      '    10 月 : 本番移行',
    ],
    true,
  );
  out(`### ${no18}.5 利用者の体験（カスタマージャーニー）`, '');
  mm([
    'journey',
    '  title 営業担当の 1 日',
    '  section 朝',
    '    受注残を確認する: 3: 営業担当',
    '    出荷予定を確認する: 4: 営業担当, 倉庫担当',
    '  section 日中',
    '    見積を作成する: 4: 営業担当',
    '    受注を登録する: 5: 営業担当',
    '    与信の結果を待つ: 2: 営業担当, 与信担当',
    '  section 夕方',
    '    納期を回答する: 4: 営業担当, 顧客',
    '    日報を出力する: 3: 営業担当',
  ]);
  out(`### ${no18}.6 運用の全体像`, '');
  para(ALL_NOUNS, ALL_ACTORS, 3);
  mm([
    'mindmap',
    '  root((運用))',
    '    監視',
    '      死活監視',
    '      性能監視',
    '      ログ監視',
    '    バックアップ',
    '      日次フル',
    '      15 分ごとの差分',
    '      遠隔地保管',
    '    定期作業',
    '      証明書の更新',
    '      マスタの棚卸',
    '      権限の棚卸',
    '    障害対応',
    '      一次切り分け',
    '      エスカレーション',
    '      再発防止',
  ]);
  table(
    ['作業', '頻度', '担当', '手順書'],
    [
      ['バックアップの確認', '毎日', '運用担当', 'OPS-001'],
      ['夜間バッチの結果確認', '毎日', '運用担当', 'OPS-002'],
      ['証明書の期限確認', '毎月', '連携管理者', 'OPS-010'],
      ['権限の棚卸', '四半期', 'システム管理者', 'OPS-020'],
      ['災害対策の切替訓練', '年 2 回', '基幹システム課', 'OPS-030'],
    ],
    'ops',
  );

  // ============================================================ 付録
  out('## 付録', '', '### 付録 A. エラーコード一覧（全サブシステム）', '');
  table(['コード', 'サブシステム', 'メッセージ'], SUBS.flatMap((s0) => errors(variant(s0)).map((e) => [e[0], s0.ja, e[1]])), 'apx.err');
  out('### 付録 B. 設定値一覧', '');
  table(
    ['キー', '既定値', '説明'],
    [
      ['session.timeoutMinutes', N ? '30' : '60', 'セッションの有効期限（分）'],
      ['api.pageSize', '100', '一覧の 1 ページの件数'],
      ['api.maxRows', '10000', '一覧に表示する最大件数'],
      ['retry.max', '3', '再試行の上限'],
      ['retry.backoffMs', '500', '再試行の初回待ち時間'],
      ['external.timeoutSec', '5', '外部接続のタイムアウト'],
      ['audit.retentionYears', '10', '監査ログの保管年数'],
      ['report.archiveYears', '7', '帳票の保管年数'],
      ...(N ? [['auth.mfaRequired', 'outside', '多要素認証を求める範囲（outside：社外からの接続）']] : []),
    ],
    'apx.conf',
  );
  if (N) chg.tables += 2;
  out('### 付録 C. 図の一覧', '');
  table(['図の種類', '数'], [...kinds.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, String(v)]), 'apx.kinds');

  return { text: L.join('\n'), chg, kinds };

  // ============================================================ 図・表・コードを作る関数（乱数は使わない）
  function useCase(s: Sub): string[] {
    const lines = ['flowchart LR'];
    s.actors.forEach((a, i) => lines.push(`  A${i}@{ shape: stadium, label: "👤 ${a}" }`));
    lines.push(`  subgraph SYS["${s.ja}サブシステム"]`, '    direction TB');
    s.usecases.forEach((u, i) => lines.push(`    U${i}(["${u}"])`));
    lines.push('  end');
    s.exts.forEach((x, i) => lines.push(`  X${i}[["«system» ${x}"]]`));
    s.usecases.forEach((_, i) => lines.push(`  A${i % s.actors.length} --- U${i}`));
    lines.push(`  A0 --- U${Math.min(2, s.usecases.length - 1)}`);
    lines.push(`  U1 -. "«include»" .-> U${Math.min(4, s.usecases.length - 1)}`);
    lines.push(`  U${Math.min(6, s.usecases.length - 1)} -. "«extend»" .-> U1`);
    lines.push(`  U${Math.min(3, s.usecases.length - 1)} -. "«include»" .-> U${Math.min(5, s.usecases.length - 1)}`);
    s.exts.forEach((_, i) => lines.push(`  U${(i * 3 + 1) % s.usecases.length} --- X${i}`));
    lines.push('  classDef actor fill:#ffffff,stroke:#605e5c', `  class ${s.actors.map((_, i) => `A${i}`).join(',')} actor`, '  classDef ext fill:#f5f5f5,stroke:#8a8886,stroke-dasharray:4 2', `  class ${s.exts.map((_, i) => `X${i}`).join(',')} ext`);
    return lines;
  }

  function classDiagram(s: Sub): string[] {
    const m = s.ents[s.main];
    const lines = ['classDiagram', '  direction LR', `  namespace ${s.en}Domain {`];
    for (const e of s.ents) {
      lines.push(`    class ${e.ja} {`, `      <<${e === m ? 'AggregateRoot' : 'Entity'}>>`);
      for (const a of e.attrs) lines.push(`      ${a.pk ? '+' : '-'}${TYPE_CLASS[a.type]} ${a.name}`);
      lines.push('      +検証() bool');
      if (e === m) {
        const sig = s.code === 'ACC' && N ? '+承認(承認者 String, コメント String) Result~Journal~' : '+承認(承認者 String) void';
        lines.push(`      ${sig}`, '      +取消(理由 String) void', `      +状態を変える(次 ${m.en}Status) void`);
      } else lines.push(`      +${hpick(e.en, ['変更', '複製', '集計', '照合'])}() void`);
      lines.push('    }');
    }
    lines.push(`    class ${m.en}Status {`, '      <<enumeration>>', ...s.states.map((x) => `      ${x}`), '    }');
    lines.push('  }');
    lines.push(`  namespace ${s.en}Application {`);
    lines.push(`    class ${s.en}Controller {`, '      +list(query) Page', '      +get(id) Dto', '      +create(cmd) Id', '      +update(id, cmd) void', '    }');
    lines.push(`    class ${s.en}Service {`, '      <<service>>', `      -${m.en}Repository repo`, '      -EventPublisher publisher', `      +register(cmd) ${m.en}Id`, '      +approve(id) void', '      +cancel(id, reason) void', '    }');
    lines.push(`    class ${m.en}Repository {`, '      <<interface>>', `      +findById(id) ${m.en}`, `      +save(e ${m.en}) void`, '      +search(cond) List', '    }');
    lines.push(`    class Pg${m.en}Repository`);
    lines.push('    class EventPublisher {', '      <<interface>>', '      +publish(event) void', '    }');
    lines.push('  }');
    lines.push(`  ${s.en}Controller --> ${s.en}Service : 委譲`);
    lines.push(`  ${s.en}Service --> ${m.en}Repository`);
    lines.push(`  ${s.en}Service --> EventPublisher`);
    lines.push(`  ${m.en}Repository <|.. Pg${m.en}Repository`);
    lines.push(`  ${s.en}Service ..> ${m.ja} : 生成・更新`);
    lines.push(`  ${m.ja} --> ${m.en}Status`);
    for (const r of s.rels) {
      const mult = MULT[r.card];
      const arrow = r.card.includes('|{') ? '*--' : r.card.includes('..') ? '..>' : r.card.startsWith('}') ? 'o--' : '-->';
      lines.push(`  ${r.a} "${mult[0]}" ${arrow} "${mult[1]}" ${r.b} : ${r.label}`);
    }
    lines.push(`  note for ${s.en}Service "トランザクションの境界。1 回の呼び出しで 1 つの集約だけを更新する"`);
    return lines;
  }

  function objectDiagram(s: Sub): string[] {
    const lines = ['classDiagram', '  direction LR'];
    const objs = s.ents.slice(0, 4);
    objs.forEach((e, i) => {
      lines.push(`  class o${i}["${e.en.toLowerCase()}${i + 1} : ${e.ja}"] {`);
      for (const a of e.attrs.slice(0, 5)) lines.push(`    ${a.name} = ${sample(s, a, i)}`);
      lines.push('  }');
    });
    for (const r of s.rels) {
      const a = objs.findIndex((e) => e.ja === r.a);
      const b = objs.findIndex((e) => e.ja === r.b);
      if (a >= 0 && b >= 0) lines.push(`  o${a} --> o${b} : ${r.label}`);
    }
    lines.push(`  note for o0 "${s.ja}の典型的な 1 件（2026-12-07 時点）"`);
    return lines;
  }

  function er(s: Sub): string[] {
    const lines = ['erDiagram'];
    for (const r of s.rels) lines.push(`  ${r.a} ${r.card} ${r.b} : ${r.label}`);
    for (const e of s.ents) {
      lines.push(`  ${e.ja} {`);
      for (const a of e.attrs) {
        const keys = [a.pk ? 'PK' : '', a.fk ? 'FK' : ''].filter(Boolean).join(', ');
        const t = s.code === 'ACC' && N && a.type === 'decimal' ? 'numeric' : a.type;
        lines.push(`    ${t} ${a.name}${keys ? ` ${keys}` : ''}${a.pk ? ' "主キー"' : ''}`);
      }
      lines.push('  }');
    }
    return lines;
  }

  function seqRegister(s: Sub): string[] {
    const m = s.ents[s.main];
    const lines = [
      'sequenceDiagram',
      '  autonumber',
      '  box rgb(235, 243, 252) 利用者側',
      `    actor U as ${s.actors[0]}`,
      `    participant W as ${m.ja}詳細画面`,
      '  end',
      `  box rgb(245, 245, 245) ${s.ja}`,
      `    participant C as ${s.en}Controller`,
      `    participant S as ${s.en}Service`,
      `    participant R as ${m.en}Repository`,
      '  end',
      `  participant D as ${s.ja}DB`,
      '  participant Q as イベント基盤',
      `  participant X as ${s.exts[0]}`,
      `  U->>W: ${s.usecases[1]}`,
      '  W->>W: 入力チェック',
      `  W->>+C: POST /api/v1/${s.res}`,
      '  C->>C: 冪等キーを確認',
      '  C->>+S: register(cmd)',
      `  S->>+R: findById(${m.attrs[0].name})`,
      '  R->>+D: SELECT',
      '  D-->>-R: 結果',
      '  R-->>-S: 既存データ',
      '  alt 入力に不備がある',
      '    S-->>C: ValidationError',
      '    C-->>W: 400 Bad Request',
      '    W-->>U: 項目ごとのエラーを表示',
      '  else 既に登録済み',
      '    S-->>C: Conflict',
      '    C-->>W: 409 Conflict',
      '  else 正常',
      `    loop ${s.ents[(s.main + 1) % s.ents.length].ja}ごと`,
      '      S->>S: 金額・数量を計算',
      '    end',
    ];
    if (N && s.code === 'ORD') lines.push('    opt 合計金額が 300 万円以上', '      S->>S: 保留理由「大口」を設定', '      S-)Q: OrderHeld', '    end');
    if (N && s.code === 'AUT') lines.push('    opt 社外からの接続', '      S->>X: ワンタイムコードを検証', '      X-->>S: 検証結果', '    end');
    lines.push(
      `    S->>X: ${s.nouns[1]}を照会`,
      '    X-->>S: 照会結果',
      '    critical 保存',
      '      S->>R: save(entity)',
      '      R->>D: INSERT',
      '    option 一意制約違反',
      '      S->>S: ロールバック',
      '    end',
      '    par イベント発行',
      `      S-)Q: ${m.en}Created`,
      '    and 監査',
      '      S->>D: 監査ログを書く',
      '    end',
      '  end',
      `  S-->>-C: ${m.attrs[0].name}`,
      '  C-->>-W: 201 Created',
      '  W-->>U: 完了を表示',
      `  Note over U,W: 画面は ${m.attrs[0].name} を受け取り詳細画面へ移る`,
      `  Note right of Q: 購読先は ${SUBS[(SUBS.indexOf(SUBS.find((x) => x.code === s.code)!) + 1) % SUBS.length].ja}`,
    );
    return lines;
  }

  function seqApprove(s: Sub): string[] {
    const m = s.ents[s.main];
    return [
      'sequenceDiagram',
      `  actor A as ${s.actors[s.actors.length - 1]}`,
      '  participant W as 承認画面',
      `  participant S as ${s.en}Service`,
      '  participant WF as 承認ワークフロー',
      `  participant D as ${s.ja}DB`,
      '  participant N as 通知基盤',
      `  A->>W: 承認待ちの${m.ja}を開く`,
      `  W->>S: GET ${m.en}`,
      `  S->>D: SELECT ${m.ja}`,
      '  D-->>S: 結果',
      '  S-->>W: 詳細',
      '  rect rgb(255, 244, 206)',
      '    A->>W: 承認する',
      '    W->>S: approve(id, version)',
      '    S->>WF: 次の承認者を判定',
      '    alt 最終承認',
      `      WF-->>S: 承認完了`,
      `      S->>D: 状態を「${s.states[3]}」に更新`,
      '    else 次の承認者がいる',
      '      WF-->>S: 次の承認者',
      '      S->>N: 承認依頼を通知',
      '    end',
      '  end',
      '  break 版が古い（他の人が更新済み）',
      '    S-->>W: 409 Conflict',
      '    W-->>A: 最新を読み直すよう表示',
      '  end',
      '  opt 取消する場合',
      '    A->>W: 取消（理由を入力）',
      '    W->>S: cancel(id, reason)',
      `    S->>D: 状態を「${s.states[s.states.length - 1]}」に更新`,
      `    S-)N: ${m.en}Cancelled`,
      '  end',
      `  Note over A,N: 承認の履歴は${s.ja}DB の監査ログに残す`,
    ];
  }

  function seqExternal(s: Sub): string[] {
    const ext = s.exts[0];
    const lines = [
      'sequenceDiagram',
      '  autonumber',
      '  participant B as バッチ基盤',
      `  participant S as ${s.en}Service`,
      '  participant G as 外部接続ゲートウェイ',
      `  participant X as ${ext}`,
      ...(s.exts.slice(1).map((x, i) => `  participant Y${i} as ${x}`)),
      '  participant L as 監査ログ',
      `  B->>S: 夜間の${s.nouns[0]}連携を開始`,
      '  S->>G: 接続先の承認を確認',
      '  G-->>S: 承認済み',
      `  loop 100 件ずつ`,
      `    S->>G: ${s.nouns[0]}を送信`,
      `    G->>X: HTTPS POST`,
      '    alt 成功',
      '      X-->>G: 200 OK',
      '      G-->>S: 送信済み',
      '    else 一時的な障害',
      '      X--xG: 503',
      '      G-->>S: 再試行',
      '      S->>S: 待ってから再送（最大 3 回）',
      '    end',
      '    G->>L: 送信先・件数・結果を記録',
      '  end',
    ];
    s.exts.slice(1).forEach((x, i) => lines.push(`  S-)Y${i}: 結果を通知（${x}）`));
    lines.push(`  S-->>B: 完了（件数・失敗件数）`, `  Note over G,X: 送るのは${s.nouns[0]}の業務データだけ。認証情報はゲートウェイで付与する`);
    return lines;
  }

  function communication(s: Sub): string[] {
    const m = s.ents[s.main];
    const re = N && s.code === 'EXT';
    return [
      'flowchart LR',
      `  U(("：${s.actors[0]}"))`,
      `  W["：${m.ja}詳細画面"]`,
      `  C["：${s.en}Controller"]`,
      `  S["：${s.en}Service"]`,
      `  R["：${m.en}Repository"]`,
      `  D[("：${s.ja}DB")]`,
      `  X[["：${s.exts[0]}"]]`,
      '  Q>"：イベント基盤"]',
      `  U -- "1: ${s.usecases[1]}" --> W`,
      `  W -- "2: POST /${s.res}" --> C`,
      '  C -- "3: register(cmd)" --> S',
      `  S -- "3.1: findById()" --> R`,
      '  R -- "3.1.1: SELECT" --> D',
      ...(re ? ['  S -- "3.2: スキーマ検証" --> S', `  S -- "3.3: 照会" --> X`, '  S -- "3.4: save()" --> R', '  R -- "3.4.1: INSERT" --> D', '  S -- "3.5: publish()" --> Q'] : [`  S -- "3.2: 照会" --> X`, '  S -- "3.3: save()" --> R', '  R -- "3.3.1: INSERT" --> D', '  S -- "3.4: publish()" --> Q']),
      '  C -. "4: 201 Created" .-> W',
    ];
  }

  function stateMachine(s: Sub): string[] {
    const st = s.states;
    const n = st.length;
    const last = n - 1;
    const lines = ['stateDiagram-v2'];
    st.forEach((x, i) => {
      if (i !== 3 && i !== 4) lines.push(`  state "${x}" as st${i}`);
    });
    lines.push(`  [*] --> st0`, `  st0 --> st1 : ${hpick(s.code + 'e1', ['提出', '登録', '受付'])}`);
    lines.push('  state judge <<choice>>', '  st1 --> judge', `  judge --> st2 : 条件を満たす`, `  judge --> st0 : ${N && s.code === 'NTF' ? '宛先不正で戻す' : '差戻し'}`);
    lines.push(`  state "${st[3]}" as st3 {`, '    [*] --> sub1', '    state "受付" as sub1', '    state "処理中" as sub2', '    state "確認" as sub3', '    sub1 --> sub2', '    sub2 --> sub3', '    sub3 --> sub2 : やり直し', '    sub3 --> [*]', '  }');
    lines.push(`  st2 --> st3 : ${hpick(s.code + 'e2', ['承認', '確定', '開始'])}`);
    lines.push('  state fork1 <<fork>>', '  state join1 <<join>>', '  st3 --> fork1', '  fork1 --> st4', '  fork1 --> side', '  state "通知・記録" as side');
    lines.push(`  state "${st[4]}" as st4 {`, '    [*] --> r1', '    state "記録" as r1', '    r1 --> [*]', '    --', '    [*] --> r2', '    state "連携" as r2', '    r2 --> [*]', '  }');
    lines.push('  st4 --> join1', '  side --> join1', `  join1 --> st5`);
    for (let i = 5; i < last - 1; i++) lines.push(`  st${i} --> st${i + 1}`);
    lines.push(`  st${last - 1} --> [*]`);
    [0, 1, 2].forEach((i) => lines.push(`  st${i} --> st${last} : ${N && s.code === 'NTF' && i === 2 ? '送信失敗（3 回）' : '取消'}`));
    lines.push(`  st${last} --> [*]`);
    if (N && s.code === 'ORD') lines.push('  state "保留" as hold', '  st2 --> hold : 保留指示', '  hold --> st2 : 保留解除', `  hold --> st${last} : 保留期限切れ`);
    lines.push(`  note right of st1`, `    ${st[1]}の間は内容を変更できない`, '    期限を過ぎると自動で差し戻す', '  end note');
    lines.push('  classDef done fill:#dff6dd,stroke:#107c10', '  classDef bad fill:#fde7e9,stroke:#d13438', `  class st${last - 1} done`, `  class st${last} bad`);
    return lines;
  }

  function activity(s: Sub): string[] {
    const u = s.usecases;
    const lines = [
      'flowchart TB',
      '  start(["開始"])',
      `  subgraph LN0["${s.lanes[0]}"]`,
      '    direction TB',
      `    a1["${u[0]}"]`,
      `    a2{"${s.nouns[0]}に不備はないか"}`,
      '    a3["内容を修正する"]',
      '  end',
      `  subgraph LN1["${s.lanes[1]}"]`,
      '    direction TB',
      `    a4["${u[1]}"]`,
      '    f1@{ shape: fork }',
      `    a5["${u[2]}"]`,
      `    a6["${u[3]}"]`,
      ...(N && s.code === 'INV' ? ['    a6b["ロットを引き当てる（先入れ先出し）"]'] : []),
      '    j1@{ shape: fork }',
      `    a7{"${N && s.code === 'RPT' ? '承認者と出力形式は正しいか' : '承認するか'}"}`,
      '  end',
      `  subgraph LN2["${s.lanes[2]}"]`,
      '    direction TB',
      `    a8["${u[4]}"]`,
      `    a9["${u[5]}"]`,
      `    a10[/"${s.nouns[2]}を記録"/]`,
      '  end',
      '  done((("終了")))',
      '  start --> a1 --> a2',
      '  a2 -->|"不備あり"| a3 --> a1',
      '  a2 -->|"なし"| a4 --> f1',
      '  f1 --> a5',
      '  f1 --> a6',
      '  a5 --> j1',
      ...(N && s.code === 'INV' ? ['  a6 --> a6b --> j1'] : ['  a6 --> j1']),
      '  j1 --> a7',
      '  a7 -->|"差戻し"| a1',
      '  a7 -->|"承認"| a8 --> a9 --> a10 --> done',
      '  a9 -.->|"失敗したら再実行"| a8',
      '  classDef lane fill:#fafafa,stroke:#c8c6c4',
      '  class LN0,LN1,LN2 lane',
    ];
    if (N && s.code === 'PUR') lines.splice(lines.indexOf('  done((("終了")))'), 0, '  note1>"10 件以上は一括承認できる"]', '  a7 -.- note1');
    return lines;
  }

  function component(s: Sub): string[] {
    const m = s.ents[s.main];
    return [
      'C4Component',
      `  title ${s.ja}のコンポーネント構成`,
      `  Container(web, "${m.ja}画面", "Svelte", "利用者が操作する")`,
      `  Container_Boundary(api, "${s.ja} API") {`,
      `    Component(ctl, "${s.en}Controller", "axum", "HTTP を受け付ける")`,
      `    Component(svc, "${s.en}Service", "Rust", "業務ルールを実行する")`,
      `    Component(dom, "ドメインモデル", "Rust", "${s.ents.map((e) => e.ja).join('・')}")`,
      `    Component(repo, "${m.en}Repository", "sqlx", "永続化")`,
      '    Component(pub, "イベント発行", "rdkafka", "変更を通知する")',
      ...(N && s.code === 'EXT' ? ['    Component(schema, "スキーマ検証", "jsonschema", "受信電文の形式を検証する")'] : []),
      '  }',
      `  ContainerDb(db, "${s.ja}DB", "PostgreSQL 17")`,
      '  ContainerQueue(q, "イベント基盤", "Kafka")',
      ...s.exts.map((x, i) => `  System_Ext(x${i}, "${x}")`),
      '  Rel(web, ctl, "呼び出す", "JSON/HTTPS")',
      '  Rel(ctl, svc, "委譲")',
      '  Rel(svc, dom, "操作")',
      '  Rel(svc, repo, "保存")',
      '  Rel(repo, db, "読み書き", "SQL")',
      '  Rel(svc, pub, "発行")',
      '  Rel(pub, q, "送信")',
      ...(N && s.code === 'EXT' ? ['  Rel(ctl, schema, "検証")'] : []),
      ...s.exts.map((_, i) => `  Rel(svc, x${i}, "${i === 0 ? '照会' : '通知'}", "HTTPS")`),
      '  UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")',
    ];
  }

  function apiList(s: Sub): string[][] {
    const m = s.ents[s.main];
    const sub = s.ents.find((e, i) => i !== s.main)!;
    const role = `${s.code.toLowerCase()}:write`;
    const list = [
      ['GET', `/api/v1/${s.res}`, `${m.ja}を検索する`, `${s.code.toLowerCase()}:read`, '－'],
      ['POST', `/api/v1/${s.res}`, `${m.ja}を登録する`, role, '○'],
      ['GET', `/api/v1/${s.res}/{id}`, `${m.ja}を取得する`, `${s.code.toLowerCase()}:read`, '－'],
      ['PUT', `/api/v1/${s.res}/{id}`, `${m.ja}を変更する`, role, '○'],
      ['DELETE', `/api/v1/${s.res}/{id}`, `${m.ja}を削除する（論理削除）`, role, '○'],
      ['POST', `/api/v1/${s.res}/{id}/approve`, `${m.ja}を承認する`, `${s.code.toLowerCase()}:approve`, '○'],
      ['POST', `/api/v1/${s.res}/{id}/cancel`, `${m.ja}を取り消す`, role, '○'],
      ['GET', `/api/v1/${s.res}/{id}/history`, '変更履歴を取得する', `${s.code.toLowerCase()}:read`, '－'],
      ['GET', `/api/v1/${kebab(sub.en)}s`, `${sub.ja}を検索する`, `${s.code.toLowerCase()}:read`, '－'],
      ['POST', `/api/v1/${kebab(sub.en)}s`, `${sub.ja}を登録する`, role, '○'],
    ];
    if (N && s.code === 'ORD') list.splice(7, 0, ['POST', '/api/v1/orders/{id}/hold', '受注を保留する（理由を指定）', 'ord:write', '○'], ['POST', '/api/v1/orders/{id}/release', '受注の保留を解除する', 'ord:approve', '○']);
    if (N && s.code === 'PUR') list.splice(6, 0, ['POST', '/api/v1/purchase-orders/approve-bulk', '発注を一括承認する（最大 100 件）', 'pur:approve', '○']);
    if (N && (s.code === 'ORD' || s.code === 'PUR')) chg.tables++;
    return list;
  }

  function errors(s: Sub): string[][] {
    const m = s.ents[s.main];
    const C = s.code;
    const rows = [
      [`${C}-E001`, `${m.ja}が見つかりません`, '指定した ID が存在しない、または削除済み', '一覧から選び直す'],
      [`${C}-E002`, `${m.ja}は他の人が更新しました`, '楽観ロックの版が古い', '画面を読み直してからやり直す'],
      [`${C}-E003`, `この状態の${m.ja}は変更できません`, `状態が「${s.states[3]}」以降`, '取消してから登録し直す'],
      [`${C}-E004`, `${m.attrs[1].name}を入力してください`, '必須項目が空', '入力する'],
      [`${C}-E005`, `${m.attrs[1].name}の形式が正しくありません`, '桁数・文字種の誤り', '形式を確認する'],
      [`${C}-E006`, `${s.exts[0]}に接続できません`, '外部の障害・タイムアウト', 'しばらくしてから再実行する'],
      [`${C}-E007`, '権限がありません', `${C.toLowerCase()}:write の権限がない`, '管理者に権限を依頼する'],
      [`${C}-E008`, '同じ要求を処理中です', '冪等キーが処理中', '完了を待つ'],
      [`${C}-E009`, `${s.nouns[1]}の上限を超えています`, '設定値の上限を超過', '上長の承認を得る'],
      [`${C}-E010`, '予期しないエラーが発生しました', '想定外の例外', '管理者に連絡する（障害番号を伝える）'],
    ];
    if (N && C === 'BIL') {
      rows[1] = [rows[1][0], `${m.ja}は他の担当者が更新しました。最新の内容を確認してください`, rows[1][2], rows[1][3]];
      rows[5] = [rows[5][0], `${s.exts[0]}に接続できません（自動で 3 回再試行しました）`, rows[5][2], rows[5][3]];
      rows.push([`${C}-E011`, '適格請求書の登録番号が正しくありません', '登録番号が T + 13 桁でない', '国税庁の公表サイトで確認する']);
    }
    return rows;
  }

  function jsonBody(s: Sub, m: Ent): string[] {
    const attrs = m.attrs.filter((a) => !a.pk || a.fk);
    const lines = ['{'];
    attrs.forEach((a, i) => lines.push(`  "${keyName(a)}": ${jsonValue(s, a)}${i < attrs.length - 1 ? ',' : ''}`));
    lines.push('}');
    return lines;
  }

  function ddl(s: Sub): string[] {
    const lines: string[] = [];
    for (const e of s.ents.slice(0, 3)) {
      lines.push(`-- ${e.ja}`, `CREATE TABLE ${s.code.toLowerCase()}.${snake(e.en)} (`);
      e.attrs.forEach((a) => {
        const t = { string: 'varchar(40)', int: 'integer', decimal: s.code === 'ACC' && N ? 'numeric(18,2)' : 'numeric(15,2)', date: 'date', datetime: 'timestamptz', boolean: 'boolean' }[a.type];
        lines.push(`  ${snake(keyName(a))} ${t}${a.pk ? ' NOT NULL' : ''}, -- ${a.name}`);
      });
      lines.push('  version integer NOT NULL DEFAULT 1,', '  created_at timestamptz NOT NULL DEFAULT now(),', '  updated_at timestamptz NOT NULL DEFAULT now(),');
      lines.push(`  PRIMARY KEY (${e.attrs.filter((a) => a.pk).map((a) => snake(keyName(a))).join(', ')})`, ');', '');
    }
    lines.push(`CREATE INDEX ix_${snake(s.ents[s.main].en)}_updated ON ${s.code.toLowerCase()}.${snake(s.ents[s.main].en)} (updated_at DESC);`);
    return lines;
  }

  function describe(s: Sub, e: Ent, a: Attr): string {
    if (a.pk && !a.fk) return `${e.ja}を一意に識別する`;
    if (a.fk) return `${a.name.replace(/(コード|番号|ID)$/, '')}への参照`;
    if (a.name === '状態') return s.states.slice(0, 4).join('・') + ' など';
    return { date: '日付（JST）', datetime: '日時（JST、秒まで）', decimal: '金額・数量（税抜）', int: '0 以上の整数', boolean: 'はい／いいえ', string: `${a.name}` }[a.type];
  }

  function sample(s: Sub, a: Attr, i: number): string {
    switch (a.type) {
      case 'int':
        return String(1 + ((i * 7 + a.name.length) % 20));
      case 'decimal':
        return `${(12800 + i * 4300).toLocaleString('en-US')}.00`;
      case 'date':
        return `2026-12-${String(1 + i).padStart(2, '0')}`;
      case 'datetime':
        return `2026-12-0${1 + i}T10:1${i}`;
      case 'boolean':
        return i % 2 ? 'false' : 'true';
      default:
        return a.pk || a.fk ? `${s.code}-${String(100 + i * 11).padStart(6, '0')}` : a.name === '状態' ? s.states[i % s.states.length] : `${a.name}${i + 1}`;
    }
  }

  function jsonValue(s: Sub, a: Attr): string {
    const v = sample(s, a, 0);
    if (a.type === 'int' || a.type === 'boolean') return v;
    if (a.type === 'decimal') return v.replace(/,/g, '');
    return `"${v}"`;
  }
}

const MULT: Record<string, [string, string]> = {
  '||--o{': ['1', '0..*'],
  '||--|{': ['1', '1..*'],
  '}o--||': ['0..*', '1'],
  '|o--o|': ['0..1', '0..1'],
  '||--||': ['1', '1'],
  '||--o|': ['1', '0..1'],
  '}|..|{': ['1..*', '1..*'],
};
const KEYS: Record<string, string> = {};
const keyName = (a: Attr) => KEYS[a.name] ?? (KEYS[a.name] = romanize(a.name));
const lowerFirst = (s: string) => s[0].toLowerCase() + s.slice(1);
const kebab = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

/** 項目名から JSON・SQL 用の英語名を作る（よく使う語を置き換え、残りは連番） */
const WORDS: [string, string][] = [
  ['コード', 'Code'], ['番号', 'No'], ['ID', 'Id'], ['日時', 'At'], ['日', 'Date'], ['金額', 'Amount'], ['額', 'Amount'], ['名', 'Name'], ['数', 'Qty'], ['状態', 'status'],
  ['顧客', 'customer'], ['見積', 'quote'], ['受注', 'order'], ['商品', 'product'], ['与信', 'credit'], ['倉庫', 'warehouse'], ['在庫', 'stock'], ['出荷指示', 'shipOrder'], ['配送', 'delivery'], ['梱包', 'package'],
  ['送り状', 'waybill'], ['仕入先', 'supplier'], ['発注', 'po'], ['入荷', 'receipt'], ['依頼', 'request'], ['請求', 'invoice'], ['入金', 'payment'], ['消込', 'matching'], ['督促', 'dunning'], ['科目', 'account'],
  ['仕訳', 'journal'], ['社員', 'employee'], ['部門', 'dept'], ['利用者', 'user'], ['ロール', 'role'], ['権限', 'permission'], ['テンプレート', 'template'], ['宛先', 'recipient'], ['通知', 'notice'], ['帳票', 'report'],
  ['要求', 'job'], ['ファイル', 'file'], ['モデル', 'model'], ['予測', 'forecast'], ['連携', 'interface'], ['取引先', 'partner'], ['実行', 'run'], ['メッセージ', 'message'], ['担当者', 'staff'], ['起票者', 'author'], ['操作者', 'operator'],
  ['行', 'line'], ['期限', 'expiry'], ['有効', 'active'], ['備考', 'note'], ['区分', 'type'], ['登録', 'registration'], ['保留理由', 'holdReason'], ['理由', 'reason'],
  ['サイズ', 'size'], ['スケジュール', 'schedule'], ['チャネル', 'channel'], ['ハッシュ', 'hash'], ['レイアウト', 'layout'], ['版', 'version'], ['ログイン', 'login'], ['ロケーション', 'location'], ['ロック', 'locked'], ['上位', 'parent'], ['限度', 'limit'], ['数量', 'qty'], ['件数', 'count'], ['作成', 'created'], ['借方', 'debit'], ['貸方', 'credit'], ['入社', 'joined'], ['方法', 'method'], ['出力', 'output'], ['形式', 'format'], ['出勤', 'clockIn'], ['退勤', 'clockOut'], ['時刻', 'time'], ['予定', 'planned'], ['勤務', 'work'], ['区画', 'zone'], ['取引', 'trade'], ['開始', 'start'], ['終了', 'end'], ['合計', 'total'], ['名称', 'name'], ['学習', 'trained'], ['実績', 'actual'], ['容量', 'capacity'], ['対象', 'target'], ['年月', 'yearMonth'], ['機能', 'feature'], ['希望', 'requested'], ['納期', 'dueDate'], ['引当', 'allocated'], ['所在地', 'address'], ['接続', 'connection'], ['方式', 'method'], ['摘要', 'summary'], ['操作', 'operation'], ['支払', 'payment'], ['サイト', 'terms'], ['方向', 'direction'], ['更新', 'updated'], ['最終', 'last'], ['本文', 'body'], ['段', 'level'], ['氏名', 'fullName'], ['消費税', 'tax'], ['温度', 'temperature'], ['管理', 'control'], ['税率', 'taxRate'], ['精度', 'accuracy'], ['結果', 'result'], ['締め', 'closing'], ['計上', 'posting'], ['証明書', 'cert'], ['評価', 'rating'], ['ランク', 'rank'], ['説明', 'description'], ['貸借', 'side'], ['送信', 'sent'], ['配信', 'delivery'], ['配送先', 'destination'], ['重量', 'weight'], ['集計', 'aggregate'], ['雇用', 'employment'], ['内容', 'content'], ['種別', 'kind'], ['判定', 'judgement'], ['残高', 'balance'], ['単位', 'unit'], ['標準', 'standard'], ['単価', 'unitPrice'], ['課税', 'taxable'], ['製造', 'manufactured'], ['使用', 'use'], ['品質', 'quality'], ['帳簿', 'book'], ['実数', 'counted'], ['差異', 'diff'], ['履歴', 'history'], ['発生', 'occurred'], ['伝票', 'slip'], ['実施', 'done'], ['住所', 'address'], ['電話', 'phone'], ['時間', 'hours'], ['発令', 'effective'], ['旧', 'old'], ['新', 'new'], ['取得', 'acquired'], ['価額', 'cost'], ['耐用年数', 'usefulLife'], ['期間', 'period'], ['メールアドレス', 'email'], ['可否', 'allowed'], ['予約', 'schedule'], ['条件', 'condition'], ['項目', 'item'], ['値', 'value'], ['元', 'source'], ['先', 'target'], ['変換', 'convert'], ['式', 'expr'], ['マッピング', 'mapping'], ['目標', 'goal'], ['検品', 'inspection'], ['遵守', 'compliance'], ['価格', 'price'], ['API', 'api'], ['要求者', 'requester'], ['タイムスタンプ', 'timestamp'], ['保存', 'archive'], ['出荷', 'shipping'], ['KPI', 'kpi'], ['見積', 'quote'], ['ロット', 'lot'], ['商品', 'product'], ['棚卸', 'stocktake'], ['入出庫', 'stockMove'], ['与信', 'credit'], ['ログ', 'log'], ['セッション', 'session'], ['ファイル', 'file'],
];
let unnamed = 0;
WORDS.sort((x, y) => y[0].length - x[0].length);
function romanize(name: string): string {
  let rest = name;
  const parts: string[] = [];
  while (rest) {
    const w = WORDS.find(([ja]) => rest.startsWith(ja));
    if (w) {
      parts.push(w[1]);
      rest = rest.slice(w[0].length);
    } else {
      parts.push(`field${++unnamed}`);
      break;
    }
  }
  const s = parts.map((p, i) => (i === 0 ? p[0].toLowerCase() + p.slice(1) : p[0].toUpperCase() + p.slice(1))).join('');
  return s;
}

export interface DesignPair {
  old: string;
  new: string;
  /** 新版に入れた変更の内訳 */
  changes: { text: number; added: number; removed: number; tables: number; code: number; sections: number; diagramsChanged: number; diagramsRemoved: number };
  /** 旧版の図の種類ごとの数 */
  kinds: Record<string, number>;
  /** 旧版の図の数 */
  diagrams: number;
}

export const mermaidBlocks = (md: string) => [...md.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);

export function generateDesignPair(): DesignPair {
  const a = buildDesignDoc('old');
  const b = buildDesignDoc('new');
  // 図の変更数は、旧版・新版の図を突き合わせて数える
  const oldSet = new Set(mermaidBlocks(a.text));
  const newSet = new Set(mermaidBlocks(b.text));
  const { diagrams: _d, ...chg } = b.chg;
  return {
    old: a.text,
    new: b.text,
    changes: { ...chg, diagramsChanged: [...newSet].filter((x) => !oldSet.has(x)).length, diagramsRemoved: [...oldSet].filter((x) => !newSet.has(x)).length },
    kinds: Object.fromEntries(a.kinds),
    diagrams: [...a.kinds.values()].reduce((x, y) => x + y, 0),
  };
}
