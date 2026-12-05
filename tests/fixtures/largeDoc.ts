/**
 * 大規模な Markdown 文書（5,000〜10,000 行）の旧版・新版を生成する。
 * 実際の仕様書に近い構成（章・節・段落・箇条書き・表・コード・引用・Mermaid 図）で、
 * 新版には文言の変更・段落の追加削除・表の変更・図の変更・節の追加削除を入れる。
 * 乱数は固定シードなので、何度生成しても同じ内容になる（テストと samples/large で共用）。
 */

export interface LargePair {
  old: string;
  new: string;
  /** 新版に入れた変更の内訳 */
  changes: { modified: number; added: number; removed: number; tables: number; diagrams: number; sections: number };
  /** 旧版に含まれる Mermaid 図の数 */
  diagrams: number;
}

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

const SUBJECTS = ['申請者', '承認者', '経理担当者', 'システム管理者', '監査担当者', '部門長', '利用者', '外部委託先'];
const OBJECTS = ['経費申請', '出張旅費', '交通費', '交際費', '立替経費', '仮払金', '支払データ', '承認ルート', '勘定科目', '領収書の画像'];
const VERBS = ['登録する', '確認する', '承認する', '差し戻す', '修正する', '照会する', '出力する', '保管する', '削除する', '集計する'];
const CONDS = ['月末締めの前日までに', '申請から 3 営業日以内に', '金額が 10 万円を超える場合は', '必要に応じて', '監査の求めがあった場合は', '毎営業日の 18 時までに', '年度末には'];
const NOTES = ['この処理は画面から行う。', '結果は操作ログに記録する。', '対象外のデータは一覧に表示しない。', '入力内容に誤りがある場合はエラーを表示する。', '処理結果はメールで通知する。', '同時に複数の利用者が操作しても整合性を保つ。'];
const NAMES = ['申請', '承認', '支払', '精算', '照会', '集計', '監査', '保管', '通知', '連携'];

export function generateLargePair(seed = 20261205, chapters = 46): LargePair {
  const r = rng(seed);
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const chance = (p: number) => r() < p;
  const sentence = () => `${pick(SUBJECTS)}は、${pick(CONDS)}${pick(OBJECTS)}を${pick(VERBS)}。${pick(NOTES)}`;

  // 旧版・新版を並行して組み立てる（同じ乱数列から作るので、変更点以外は一致する）
  const A: string[] = [];
  const B: string[] = [];
  const both = (...lines: string[]) => {
    A.push(...lines);
    B.push(...lines);
  };
  const ch = { modified: 0, added: 0, removed: 0, tables: 0, diagrams: 0, sections: 0 };
  let diagrams = 0;

  /** 段落：まれに文言変更・削除・直後に追加 */
  const paragraph = () => {
    const text = `${sentence()}${sentence()}`;
    const roll = r();
    if (roll < 0.06) {
      A.push(text, '');
      B.push(text.replace(/3 営業日/, '5 営業日').replace(/10 万円/, '5 万円').replace(/。$/, '。なお、詳細は別紙を参照する。'), '');
      ch.modified++;
    } else if (roll < 0.08) {
      A.push(text, '');
      ch.removed++;
    } else if (roll < 0.1) {
      both(text, '');
      B.push(`【追記】${sentence()}`, '');
      ch.added++;
    } else both(text, '');
  };

  const bullets = (n: number, ordered: boolean) => {
    for (let i = 0; i < n; i++) {
      const head = ordered ? `${i + 1}. ` : '- ';
      const t = `${head}${pick(OBJECTS)}を${pick(VERBS)}（${pick(CONDS).replace(/は$/, '')}）`;
      if (chance(0.03)) {
        A.push(t);
        B.push(t.replace(/を/, 'および関連データを'));
        ch.modified++;
      } else both(t);
    }
    if (!ordered && chance(0.05)) {
      B.push(`- ${pick(OBJECTS)}の${pick(VERBS).replace(/する$/, '')}履歴を残す（新規）`);
      ch.added++;
    }
    both('');
  };

  const table = (rows: number) => {
    both('| No | 項目 | 担当 | 期限 | 備考 |', '| ---: | --- | --- | --- | --- |');
    let changed = false;
    for (let i = 1; i <= rows; i++) {
      const days = 1 + Math.floor(r() * 10);
      const row = `| ${i} | ${pick(OBJECTS)}の${pick(VERBS).replace(/する$/, '')} | ${pick(SUBJECTS)} | ${days} 営業日 | ${pick(['', '要承認', '任意', '月次', '自動'])} |`;
      if (chance(0.04)) {
        A.push(row);
        B.push(row.replace(/\d+ 営業日/, `${days + 2} 営業日`));
        changed = true;
      } else both(row);
    }
    if (chance(0.05)) {
      B.push(`| ${rows + 1} | 電子帳簿保存法への対応 | 経理担当者 | 5 営業日 | 新規 |`);
      changed = true;
    }
    if (changed) ch.tables++;
    both('');
  };

  const code = () => {
    const lang = pick(['yaml', 'json', 'sql']);
    both('```' + lang);
    if (lang === 'yaml') both('approval:', `  max_amount: ${Math.floor(r() * 9 + 1) * 10000}`, `  route: ${pick(['manager', 'director', 'finance'])}`, '  notify: true');
    else if (lang === 'json') both('{', `  "category": "${pick(OBJECTS)}",`, `  "limit": ${Math.floor(r() * 50) * 1000},`, '  "requiresReceipt": true', '}');
    else both('SELECT apply_no, amount, status', '  FROM expense_apply', ` WHERE status = '${pick(['open', 'approved', 'rejected'])}'`, ' ORDER BY apply_no;');
    both('```', '');
  };

  /** Mermaid 図（種類を順番に切り替える）。新版ではときどきノードやラベルを変更 */
  const diagram = (k: number) => {
    diagrams++;
    const n = (i: number) => NAMES[(k + i) % NAMES.length];
    const change = chance(0.25);
    if (change) ch.diagrams++;
    const out = (common: string[], oldOnly: string[], newOnly: string[]) => {
      A.push('```mermaid', ...common, ...(change ? oldOnly : oldOnly), '```', '');
      B.push('```mermaid', ...common, ...(change ? newOnly : oldOnly), '```', '');
    };
    switch (k % 8) {
      case 0:
        out(['flowchart LR', `  A[${n(0)}] --> B{${n(1)}の確認}`, `  B -->|OK| C[${n(2)}]`], [`  B -->|NG| A`], [`  B -->|NG| D[${n(3)}]`, '  D --> A']);
        break;
      case 1:
        out(['sequenceDiagram', `  participant U as ${pick(SUBJECTS)}`, '  participant S as システム', `  U->>S: ${n(0)}を依頼`], ['  S-->>U: 結果を返す'], ['  S->>S: 入力チェック', '  S-->>U: 結果を返す（エラー時は理由も）']);
        break;
      case 2:
        out(['classDiagram', `  class ${'C' + k} {`, '    +String 番号', '    +int 金額'], ['  }'], ['    +Date 期限', '  }']);
        break;
      case 3:
        out(['stateDiagram-v2', '  [*] --> 下書き', '  下書き --> 申請中'], ['  申請中 --> 完了', '  完了 --> [*]'], ['  申請中 --> 差戻し', '  差戻し --> 下書き', '  申請中 --> 完了', '  完了 --> [*]']);
        break;
      case 4:
        out(['erDiagram', '  社員 ||--o{ 申請 : 行う'], ['  申請 ||--|{ 明細 : 含む'], ['  申請 ||--|{ 明細 : 含む', '  明細 }o--|| 勘定科目 : 分類']);
        break;
      case 5:
        out(['gantt', `  title ${n(0)}の計画`, '  dateFormat YYYY-MM-DD', '  section 準備'], ['    設計 :a1, 2026-01-05, 10d'], ['    設計 :a1, 2026-01-05, 15d', '    レビュー :a2, after a1, 3d']);
        break;
      case 6:
        out(['pie title 申請件数の内訳'], ['  "交通費" : 50', '  "出張旅費" : 30', '  "交際費" : 20'], ['  "交通費" : 45', '  "出張旅費" : 30', '  "交際費" : 15', '  "立替経費" : 10']);
        break;
      default:
        out(['block-beta', '  columns 3'], [`  ${n(0)} ${n(1)} ${n(2)}`], [`  ${n(0)} ${n(1)} ${n(3)}`]);
    }
  };

  // ---- 文書本体
  both('# 経費精算システム 詳細仕様書（大規模サンプル）', '', '> このファイルは 5,000〜10,000 行の文書での比較・プレビュー性能を確認するために自動生成したものです。', '');
  both('## 改訂履歴', '', '| 版 | 日付 | 内容 |', '| --- | --- | --- |', '| 1.0 | 2025-04-01 | 初版 |');
  B.push('| 2.0 | 2026-12-05 | 承認フロー・帳票・データ移行を見直し |');
  both('');
  let k = 0;
  for (let c = 1; c <= chapters; c++) {
    both(`## ${c}. ${pick(OBJECTS)}に関する機能`, '');
    paragraph();
    const sections = 6 + Math.floor(r() * 3);
    for (let s = 1; s <= sections; s++) {
      const title = `### ${c}.${s} ${pick(OBJECTS)}の${pick(VERBS).replace(/する$/, '')}`;
      // 節ごとの削除・追加（まれ）
      const dropSection = c > 1 && chance(0.012);
      if (dropSection) {
        ch.sections++;
        const save = B.length;
        both(title, '');
        paragraph();
        bullets(4, false);
        B.length = save; // 新版からは削除
        continue;
      }
      both(title, '');
      paragraph();
      paragraph();
      bullets(3 + Math.floor(r() * 4), false);
      if (chance(0.5)) {
        both('#### 処理手順', '');
        bullets(4 + Math.floor(r() * 4), true);
      }
      if (chance(0.6)) table(6 + Math.floor(r() * 10));
      if (chance(0.25)) code();
      if (chance(0.2)) both(`> **注意**：${sentence()}`, '');
      if (s % 3 === 0) diagram(k++);
      paragraph();
      if (chance(0.015)) {
        ch.sections++;
        B.push(`### ${c}.${s}a ${pick(OBJECTS)}の電子化（新規）`, '', `${sentence()}${sentence()}`, '', '- 電子承認に対応する', '- 紙の申請書は廃止する', '');
      }
    }
  }
  both('## 付録：用語集', '');
  table(30);
  return { old: A.join('\n'), new: B.join('\n'), changes: ch, diagrams };
}
