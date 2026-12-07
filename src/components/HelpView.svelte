<script lang="ts">
  /**
   * 使い方（ヘルプ）。動画やアニメーションは使わず、静的な図と短い文章で説明する（低スペック PC 向け）。
   */
  import { app } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import GraphCell from './GraphCell.svelte';
  import type { IconName } from '../lib/icons';
  import { branchKind, graphColor, layoutGraph } from '../lib/gitGraph';
  import { changeKind, changeLabel } from '../lib/gitlabCsv';
  import { SAMPLE_COMMITS, SAMPLE_FILE_HISTORY, SAMPLE_HEADS, SAMPLE_MR_DETAIL, SAMPLE_MRS } from '../lib/gitlabSample';

  let { onTour, onSample, initialTab = 'start' }: { onTour: () => void; onSample?: () => void; initialTab?: string } = $props();

  const tabs = [
    { id: 'start', label: 'はじめに' },
    { id: 'read', label: '差分の見方' },
    { id: 'comment', label: 'コメント' },
    { id: 'gitlab', label: 'GitLab' },
    { id: 'keys', label: 'ショートカット' },
    { id: 'faq', label: 'よくある質問' },
  ] as const;
  type TabId = (typeof tabs)[number]['id'];
  let cur = $state<TabId>('start');
  // 開いたときのページ（［ヘルプ］→［ショートカット一覧］ならショートカット）
  $effect(() => {
    const t = tabs.find((x) => x.id === initialTab);
    cur = t ? t.id : 'start';
  });

  const keys: [string, string][][] = [
    [
      ['Alt + ↓ / Alt + ↑', '次の差分 / 前の差分'],
      ['Alt + Home / Alt + End', '最初の差分 / 最後の差分'],
      ['Alt + Enter', '現在の差分へ移動'],
      ['Alt + → / Alt + ←', '右へコピー / 左へコピー（編集モード）'],
      ['Ctrl + Alt + → / ←', 'コピーして次の差分へ（編集モード）'],
      ['F5', '再読み込み（再比較）'],
      ['F4', '行内差異（変わった文字）を選択'],
      ['Ctrl + F2 / F2 / Shift + F2', 'ブックマークの設定・解除 / 次 / 前'],
      ['Ctrl + Shift + F2', 'すべてのブックマークを解除'],
      ['Ctrl + J', '下のプレビュー差分を開く / 閉じる'],
      ['Ctrl + 1 / 2 / 3', '表示の切り替え（比較：テキストのみ / 並列 / 見え消し、1 ファイル：プレビュー / ソース / 分割）'],
    ],
    [
      ['Ctrl + M', 'コメントを追加（カーソル位置）'],
      ['Ctrl + Shift + E', 'コメント一覧を Markdown で書き出し'],
      ['Ctrl + F', '検索（ダイアログ）'],
      ['F3 / Shift + F3', '次を検索 / 前を検索'],
      ['Ctrl + H / Ctrl + R', '置換（編集モード）'],
      ['Ctrl + G', '指定行へ移動'],
      ['Ctrl + S', '保存（編集モード）'],
    ],
    [
      ['Ctrl + ホイール', '文字サイズの拡大・縮小'],
      ['Ctrl + = / Ctrl + -', '文字サイズの拡大 / 縮小'],
      ['Ctrl + 0', '文字サイズを元に戻す'],
      ['Ctrl + O / Ctrl + N', 'ファイルまたはフォルダーを選択して比較'],
      ['Ctrl + Shift + G', 'GitLab から開く（版の比較・マージリクエスト）'],
      ['Alt + F / E / V / T / H', 'メニュー（ファイル / 編集 / 表示 / ツール / ヘルプ）'],
      ['Ctrl + Shift + P', 'プレビューを別ウィンドウで開く'],
      ['Ctrl + B / Ctrl + Shift + M', 'フォルダーツリー / コメント一覧の表示切替'],
      ['Ctrl + W / Ctrl + Tab', 'タブを閉じる / 次のタブ'],
      ['Ctrl + ,', '設定'],
      ['F1', 'この使い方'],
    ],
  ];

  // GitLab の説明に出すサンプル画面（ブランチの流れ）
  const sampleGraph = layoutGraph(SAMPLE_COMMITS, SAMPLE_HEADS);
  const sampleRows = sampleGraph.rows;
  const sampleTouch = new Set(SAMPLE_FILE_HISTORY.map((c) => c.id));
  const sampleLeft = SAMPLE_FILE_HISTORY[1].id;
  const sampleRight = SAMPLE_FILE_HISTORY[0].id;

  const faq: { title: string; icon: IconName; cls: string; items: [string, string][] }[] = [
    {
      title: '安心して使うために',
      icon: 'shield',
      cls: 'g1',
      items: [
        ['ファイルを書き換えてしまうことは？', '既定は閲覧専用なので書き換えません。編集したいときだけ 設定 → 一般 →「編集モード」をオンにします。'],
        ['資料の内容がインターネットへ送られることは？', 'ありません。通信するのは、確認で許可した社内 GitLab だけです（文書の内容は送りません）。外部リンクも、許可したときだけブラウザーで開きます。'],
      ],
    },
    {
      title: 'Windows との連携',
      icon: 'windows',
      cls: 'g2',
      items: [
        ['エクスプローラーの右クリックに出てきません', '設定 →「Windows 連携」で右クリックメニューを追加します。Windows 11 では「その他のオプションを確認」（Shift+F10）の中に出ます。'],
        ['タスクバーにピン留めできません', 'スタートメニューのアイコン、または起動中のタスクバーのアイコンを右クリック →「タスクバーにピン留めする」を選んでください。'],
      ],
    },
    {
      title: 'コメント・過去の指摘',
      icon: 'comment',
      cls: 'g1',
      items: [
        ['前回の指摘が直ったか確かめたい', '旧と新を比較し、コメント一覧の取り込みボタンで前回の書き出し md を読み込みます。新（右）に付けると、直った箇所を見ながら対応済みにできます。'],
        ['書き出した md をどこに置くか決めたい', '設定 →「過去の指摘」で保存・検索するフォルダーを指定します。開いたときに自動で探すこともできます。'],
      ],
    },
    {
      title: 'GitLab',
      icon: 'branch',
      cls: 'g2',
      items: [
        ['履歴のハッシュで「この版に…ありません」と出る', 'そのコミットではファイルが削除・名前変更されているか、別ブランチのコミットです。● の付いたコミットを選んでください。'],
        ['ブランチの流れが、どのファイルでも同じ', '流れはリポジトリ全体の図です。選んだファイルを変えたコミットだけ ● で示します。'],
        ['変更ファイルが 1000 件で止まる？', '止まりません。GitLab の差分が「1000+」で打ち切られたときは、ファイル一覧から全件を求めます。'],
        ['取得に時間がかかる', '件数と残り時間がバーで出ます。［中止］で止められます。'],
        ['もっと大きな一覧・ファイルを扱いたい', 'メモリ 16GB 以上の PC なら、設定 →「メモリ」を大容量にすると上限が増えます。'],
      ],
    },
    {
      title: '表示・動作',
      icon: 'eye',
      cls: 'g3',
      items: [
        ['図（Mermaid）が表示されません', '自動補正でも直せない書き方のときは、エラーと元の記述を表示します。設定 →「Mermaid 図」で自動補正を切り替えられます。'],
        ['エラーの詳しい内容を見たい', '設定 →「バージョン情報」の「エラーログ」から開けます。PC 内に残すだけで送信しません。'],
        ['動作が重いときは', '点滅を「点滅しない」に、「同じ行を折りたたむ」をオンにすると軽くなります。図は画面に出ている分だけ描きます。'],
      ],
    },
  ];

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      app.overlay = 'none';
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="overlay" onkeydown={onKey}>
  <div class="panel card" role="dialog" aria-modal="true" aria-label="使い方">
    <header>
      <Icon name="help" size={24} />
      <h2>使い方</h2>
      <nav>
        {#each tabs as t}
          <button class:on={cur === t.id} onclick={() => (cur = t.id)}>{t.label}</button>
        {/each}
      </nav>
      <span class="sp"></span>
      <button class="btn primary" onclick={onTour}><Icon name="sparkle" size={16} />画面ツアーを開始</button>
      <button class="btn subtle icon" title="閉じる (Esc)" onclick={() => (app.overlay = 'none')}><Icon name="close" /></button>
    </header>

    <div class="body">
      {#if cur === 'start'}
        <p class="lead">Markdown の資料を<b>見た目のまま比較</b>し、<b>コメント</b>を付けて<b>書き出す</b>アプリです。3 ステップで使えます。</p>
        <div class="flow">
          <div class="fstep card">
            <span class="no">1</span>
            <span class="big"><Icon name="folderOpen" size={28} /></span>
            <h3>開く</h3>
            <div class="mini">
              <div class="mrow"><Icon name="fileMd" size={14} />仕様書_v1.md</div>
              <div class="mrow"><Icon name="fileMd" size={14} />仕様書_v2.md</div>
              <div class="drop">ここへドラッグ＆ドロップ</div>
            </div>
            <p>ドラッグ＆ドロップ（1 つ＝読む、2 つ＝比較）か、左上の［開く］</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={24} /></span>
          <div class="fstep card">
            <span class="no">2</span>
            <span class="big"><Icon name="compare" size={28} /></span>
            <h3>比べる</h3>
            <div class="mini two">
              <div><span class="ln">メモリ 4GB</span><span class="ln del">10MB まで</span></div>
              <div><span class="ln">メモリ <span class="ins">8GB</span></span><span class="ln chg">50MB まで</span></div>
            </div>
            <p>変わった所が色付きで出ます。<kbd>Alt</kbd>+<kbd>↓</kbd> で次の差分へ</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={24} /></span>
          <div class="fstep card">
            <span class="no">3</span>
            <span class="big"><Icon name="commentAdd" size={28} /></span>
            <h3>コメントして書き出す</h3>
            <div class="mini">
              <div class="mrow"><span class="cat" style="background:#D13438">指摘</span>推奨と必須の違いは？</div>
              <div class="mrow"><span class="cat" style="background:#0F6CBD">質問</span>上限を上げた理由は？</div>
              <div class="mrow exp"><Icon name="export" size={14} />Markdown で書き出し</div>
            </div>
            <p>右クリック →「コメントを追加」。一覧から書き出し</p>
          </div>
        </div>

        <h3 class="sub">画面の見方</h3>
        <div class="layout">
          <div class="col l"><b><span class="dot">①</span>フォルダーツリー</b><span>ダブルクリックで開く。右クリックで「左側として選択」→「比較」</span></div>
          <div class="col c">
            <b><span class="dot">②</span>比較・プレビュー</b>
            <div class="cstack"><span class="cbox">上：テキスト比較</span><span class="cbox pv">下：プレビュー差分（Ctrl+J で開閉）</span></div>
          </div>
          <div class="col r"><b><span class="dot">③</span>コメント一覧</b><span>クリックで該当箇所へ。書き出しもここ</span></div>
        </div>

        <div class="tips">
          <div class="tip card">
            <Icon name="filter" size={20} />
            <div>
              <b>絞り込み</b>
              <span>ツリー・フォルダー比較・GitLab の一覧は、<b>拡張子</b>と<b>名前</b>（例: <code>仕様*.md</code>）で絞り込めます。</span>
            </div>
          </div>
          <div class="tip card">
            <Icon name="sparkle" size={20} />
            <div>
              <b>画面ツアー</b>
              <span>サンプル資料を開いて、実際の画面で 1 つずつ案内します（終わると閉じます）。</span>
            </div>
          </div>
          <div class="tip card">
            <Icon name="help" size={20} />
            <div>
              <b>いつでも <kbd>F1</kbd></b>
              <span>この使い方は <kbd>F1</kbd> か右上の「使い方」で開けます。</span>
              {#if onSample}<button class="btn small" onclick={onSample}><Icon name="book" size={16} />サンプルで試す</button>{/if}
            </div>
          </div>
        </div>
      {:else if cur === 'read'}
        <p class="lead">Markdown の記号をそのまま比べても分かりにくいため、<b>プレビュー上で変化点に色を付けて</b>表示します。</p>
        <div class="legend">
          <div class="lg card">
            <h3><Icon name="code" />テキスト（WinMerge 形式）</h3>
            <p><span class="hl-y">黄色の行</span>＝差分のある行、<span class="hl-r">赤色の行</span>＝いま選択中の差分。左端の縦バーは差分の位置（クリックで移動）。</p>
          </div>
          <div class="lg card">
            <h3><Icon name="columns" />並列</h3>
            <p>旧（左）と新（右）のプレビューを段落ごとに横に並べます。変わった段落は<b class="red">左に赤い線</b>、変わった文字は<span class="ins">赤字＋下線</span>、消えた文字は<span class="del">赤の取消線</span>。左右の境目をドラッグすると幅を変えられます（ダブルクリックで半分ずつ）。</p>
          </div>
          <div class="lg card">
            <h3><Icon name="strike" />見え消し</h3>
            <p>新しい文書 1 枚の中に、削除された文字を<span class="del">取消線</span>で残して表示します。紙の「見え消し修正」と同じ読み方です。</p>
          </div>
          <div class="lg card">
            <h3><Icon name="diagram" />Mermaid 図</h3>
            <div class="mmdemo" aria-hidden="true">
              <span class="mmbox m-add">追加した図形</span>
              <span class="mmbox m-del">削除した図形</span>
              <span class="mmbox m-chg"><span class="del">課</span><span class="ins">部</span>長が承認</span>
            </div>
            <p><b>変わった文字だけ</b>に下線・取消線。文字が変わった図形は<b class="orange">橙の枠</b>。見え消しでは<b>図をクリック</b>で変更前の図、右上の［拡大］で大きく表示。</p>
          </div>
          <div class="lg card">
            <h3><Icon name="bookmark" />ブックマーク</h3>
            <div class="bmdemo" aria-hidden="true">
              <div class="bmrow"><span class="bmg"></span><span class="bmno">11</span><span>- 立替経費精算</span></div>
              <div class="bmrow on"><span class="bmg"><Icon name="bookmark" size={12} /></span><span class="bmno">12</span><span>## 3. 承認フロー</span></div>
            </div>
            <p><b>行番号の左をクリック</b>（<kbd>Ctrl</kbd>+<kbd>F2</kbd>）で印。<kbd>F2</kbd> で次の印へ。ツールバーの［ブックマーク］で一覧から移動。</p>
          </div>
        </div>
      {:else if cur === 'comment'}
        <p class="lead">気になる箇所に<b>コメント</b>を付け、最後に<b>表にして書き出し</b>ます。</p>
        <div class="flow four">
          <div class="fstep card">
            <span class="no">1</span>
            <h3>右クリック</h3>
            <div class="mini menu">
              <div class="mrow">コピー</div>
              <div class="mrow hit"><Icon name="commentAdd" size={14} />コメントを追加</div>
              <div class="mrow">左側として選択</div>
            </div>
            <p>行・段落を右クリック（<kbd>Ctrl</kbd>+<kbd>M</kbd>）。範囲を選んでおくと「該当箇所」になります</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card">
            <span class="no">2</span>
            <h3>分類を選んで書く</h3>
            <div class="mini">
              <div class="chips">
                <span class="cat" style="background:#D13438">指摘</span><span class="cat off">質問</span><span class="cat off">提案</span><span class="cat off">誤字脱字</span>
              </div>
              <div class="txt">推奨と必須の違いを書いてください。</div>
            </div>
            <p><kbd>Alt</kbd>+<kbd>1</kbd>〜<kbd>9</kbd> で分類、<kbd>Ctrl</kbd>+<kbd>Enter</kbd> で保存</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card">
            <span class="no">3</span>
            <h3>一覧で確認</h3>
            <div class="mini">
              <div class="mrow"><span class="cat" style="background:#D13438">指摘</span>8 行目</div>
              <div class="mrow done"><span class="cat" style="background:#0F6CBD">質問</span>15 行目<Icon name="check" size={14} /></div>
            </div>
            <p>クリックで該当箇所へ、✓ で対応済み。ダブルクリックで<b>対応内容</b>を記入</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card">
            <span class="no">4</span>
            <h3>書き出す</h3>
            <div class="mini mdtable">
              <div class="tr th"><span>分類</span><span>コメント</span><span>対応</span></div>
              <div class="tr"><span>指摘</span><span>推奨と必須…</span><span>追記済</span></div>
              <div class="tr"><span>質問</span><span>上限を上げ…</span><span></span></div>
            </div>
            <p>「Markdown で書き出し」で表にして保存（<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>）。コピーもできます</p>
          </div>
        </div>
        <div class="tips">
          <div class="tip card"><Icon name="save" size={20} /><div><b>自動で保存</b><span>同じファイル（同じ組み合わせ）を開くと復元します。保存先はこの PC の中だけです。</span></div></div>
          <div class="tip card"><Icon name="user" size={20} /><div><b>記入者名</b><span>既定は Windows のログイン名です（設定 → 一般 → ユーザー名）。</span></div></div>
          <div class="tip card"><Icon name="import" size={20} /><div><b>過去の指摘を取り込む</b><span>書き出した md を一覧の <Icon name="import" size={12} /> から読み戻し。表で直した状態・対応も反映。</span></div></div>
          <div class="tip card"><Icon name="tag" size={20} /><div><b>分類は自由に</b><span>指摘・質問・提案・誤字脱字・要確認。設定で名前と色を変えられます。</span></div></div>
        </div>
      {:else if cur === 'gitlab'}
        <p class="lead">社内 GitLab のファイルを<b>clone せずに</b>比較できます。［ファイル］→［GitLab から開く］（<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>）。</p>
        <div class="flow">
          <div class="fstep card small-step">
            <span class="no">1</span>
            <span class="big"><Icon name="settings" size={24} /></span>
            <h3>接続設定</h3>
            <p>GitLab の URL と、<b>アクセストークン</b>（スコープ <code>read_api</code>）か <b>ID とパスワード</b></p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card small-step">
            <span class="no">2</span>
            <span class="big"><Icon name="shield" size={24} /></span>
            <h3>通信を許可</h3>
            <p>最初だけ確認が出ます。許可中はステータスバーが「外部通信: GitLab のみ許可中」</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card small-step">
            <span class="no">3</span>
            <span class="big"><Icon name="folderOpen" size={24} /></span>
            <h3>プロジェクトを開く</h3>
            <p><code>group/repo</code> を入れて［開く］</p>
          </div>
        </div>

        <h3 class="sub">読み込むと、こう表示されます（サンプル）</h3>
        <div class="glshots">
          <figure class="shot card">
            <figcaption><Icon name="compare" size={16} /><b>ファイルを比較</b><span class="muted">ファイルを選ぶ → 版を 2 つ選ぶ →［比較］</span></figcaption>
            <div class="scr">
              <div class="stree">
                <div class="mrow"><Icon name="folderOpen" size={14} />docs</div>
                <div class="mrow in sel"><Icon name="fileMd" size={14} />製品仕様書.md</div>
                <div class="mrow in"><Icon name="fileMd" size={14} />運用手順.md</div>
                <div class="mrow"><Icon name="fileMd" size={14} />README.md</div>
              </div>
              <div class="sgraph">
                {#each sampleRows as r, i}
                  <div class="grow" class:touch={sampleTouch.has(SAMPLE_COMMITS[i].id)}>
                    <span class="lr">{SAMPLE_COMMITS[i].id === sampleLeft ? '左' : SAMPLE_COMMITS[i].id === sampleRight ? '右' : ''}</span>
                    <GraphCell row={r} width={sampleGraph.maxWidth} h={22} mark={sampleTouch.has(SAMPLE_COMMITS[i].id)} />
                    {#each SAMPLE_HEADS[SAMPLE_COMMITS[i].id] ?? [] as b}<span class="brl" style="background:{graphColor(branchKind(b))}">{b}</span>{/each}
                    <span class="gt">{SAMPLE_COMMITS[i].title}</span>
                  </div>
                {/each}
              </div>
            </div>
            <p class="cap">右の<b>ブランチの流れ</b>で枝分かれとマージが分かります。● は選んだファイルを変えたコミットです。ブランチは一覧から選びます（上の欄で絞り込み）。ハッシュの直接入力、［手元のファイルと比較…］もできます。</p>
          </figure>
          <figure class="shot card">
            <figcaption><Icon name="merge" size={16} /><b>マージリクエスト</b><span class="muted">選ぶ → 変更ファイルをダブルクリック</span></figcaption>
            <div class="scr">
              <div class="stree">
                {#each SAMPLE_MRS as m, i}
                  <div class="mrrow" class:sel={i === 0}><b>!{m.iid}</b> {m.title}<span class="muted">{m.sourceBranch} → {m.targetBranch}</span><span class="muted mrwho"><Icon name="user" size={12} />{m.author.name} @{m.author.username}・作成 {m.createdAt?.slice(5, 10).replace('-', '/')}・更新 {m.updatedAt.slice(5, 10).replace('-', '/')}</span></div>
                {/each}
              </div>
              <div class="schanges">
                <div class="scount muted">全 {SAMPLE_MR_DETAIL.changes.length} 件</div>
                {#each SAMPLE_MR_DETAIL.changes as ch, i}
                  <div class="mrow"><span class="sno">{i + 1}</span><span class="kind k-{changeKind(ch)}">{changeKind(ch)}</span>{changeLabel(ch)}</div>
                {/each}
              </div>
            </div>
            <p class="cap">一覧には作成者と作成日・更新日（マージ済みはマージ日）が出ます。変更ファイルは番号と「追加・変更・削除・名前変更」の印付きで並び、件数も出ます。ダブルクリックで「マージ先 ⇔ 変更後」を比較、［CSV に書き出す…］で一覧を保存できます。</p>
          </figure>
          <figure class="shot card fshot">
            <figcaption><Icon name="folderCompare" size={16} /><b>フォルダー比較</b><span class="muted">マージリクエスト、または版を 2 つ選んで［フォルダー比較］</span></figcaption>
            <div class="scr">
              <div class="schanges">
                <div class="mrow"><Icon name="folder" size={14} />廃止<span class="kind fst k-削除">左側のみ</span></div>
                <div class="mrow"><Icon name="fileMd" size={14} />旧資料.md<span class="kind fst k-削除">左側のみ</span></div>
                <div class="mrow"><Icon name="fileMd" size={14} />追加資料.md<span class="kind fst k-追加">右側のみ</span></div>
                <div class="mrow"><Icon name="fileMd" size={14} />要件定義書.md<span class="kind fst k-変更">テキストが異なる</span></div>
              </div>
            </div>
            <p class="cap">2 つの版の同じフォルダーを比べます。<b>消えたフォルダー・増えたフォルダーは 1 行</b>で出て、ダブルクリックで中身を確認できます。</p>
          </figure>
          <figure class="shot card fshot">
            <figcaption><Icon name="swap" size={16} /><b>左右を個別に指定</b><span class="muted">左右それぞれ ブランチ → ファイル → 版</span></figcaption>
            <div class="scr">
              <div class="schanges">
                <div class="mrow"><span class="kind fst k-変更">左</span><Icon name="branch" size={14} />release/1.0<code>a1b2c3d4</code><Icon name="fileMd" size={14} />docs/仕様.md</div>
                <div class="mrow"><span class="kind fst k-追加">右</span><Icon name="branch" size={14} />feature/x<code>d4e5f6a7</code><Icon name="fileMd" size={14} />docs/新仕様.md</div>
              </div>
            </div>
            <p class="cap">ブランチ・版・ファイルが<b>左右で違っても</b>比べられます。すべて一覧から選びます。</p>
          </figure>
        </div>
        <div class="tips">
          <div class="tip card"><Icon name="lock" size={20} /><div><b>読み取り専用</b><span>GitLab のファイルは書き換えません。コメント・書き出しは手元のファイルと同じです。</span></div></div>
          <div class="tip card"><Icon name="shield" size={20} /><div><b>送るのは最小限</b><span>プロジェクト名・パス・ハッシュと認証情報だけ。資料の内容やコメントは送りません。</span></div></div>
          <div class="tip card"><Icon name="columns" size={20} /><div><b>欄の幅を変える</b><span>左右の境目をドラッグすると、長いブランチ名も見える幅にできます（ダブルクリックで戻す）。</span></div></div>
          <div class="tip card">
            <Icon name="eye" size={20} />
            <div>
              <b>サンプル画面で試す</b>
              <span>接続していなくても、読み込んだときの画面を操作して見られます（通信しません）。</span>
              <button class="btn small" onclick={() => { app.overlay = 'none'; app.openGitLabSample('file'); }}><Icon name="branch" size={16} />サンプルを開く</button>
            </div>
          </div>
        </div>
      {:else if cur === 'keys'}
        <p class="muted">差分移動・コピーのキーは WinMerge と同じです。</p>
        <div class="keys">
          {#each keys as group}
            <table>
              <tbody>
                {#each group as [k, d]}
                  <tr><th>{#each k.split(' ') as part}{#if part === '+' || part === '/'}<span class="op">{part}</span>{:else}<kbd>{part}</kbd>{/if}{/each}</th><td>{d}</td></tr>
                {/each}
              </tbody>
            </table>
          {/each}
        </div>
      {:else}
        <div class="faqgrid">
          {#each faq as g}
            <section class="fgroup card {g.cls}">
              <h3><Icon name={g.icon} size={20} />{g.title}</h3>
              {#each g.items as [q, a]}
                <details class="qa">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              {/each}
            </section>
          {/each}
        </div>
        <p class="muted small">質問をクリックすると答えが開きます。</p>
      {/if}
    </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 700;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.3);
  }
  .panel {
    width: min(1100px, calc(100vw - 48px));
    height: min(800px, calc(100vh - 48px));
    display: flex;
    flex-direction: column;
    padding: 0;
    overflow: hidden;
    box-shadow: var(--shadow64);
    border-radius: var(--radius-xl);
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--stroke2);
    color: var(--brand-fg);
  }
  h2 {
    margin: 0 12px 0 0;
    font-size: 20px;
    color: var(--fg1);
  }
  nav {
    display: flex;
    gap: 2px;
  }
  nav button {
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg2);
    position: relative;
  }
  nav button:hover {
    background: var(--bg-hover);
  }
  nav button.on {
    color: var(--fg1);
    font-weight: 600;
  }
  nav button.on::after {
    content: '';
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 0;
    height: 3px;
    border-radius: 2px;
    background: var(--brand);
  }
  .sp {
    flex: 1;
  }
  .body {
    flex: 1;
    overflow: auto;
    padding: 20px 28px 40px;
    line-height: 1.75;
  }
  .lead {
    font-size: 15px;
    margin: 0 0 18px;
  }
  .lg h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 6px;
    font-size: 16px;
    color: var(--brand-fg);
  }
  .no {
    position: absolute;
    top: -10px;
    right: 14px;
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
    font-weight: 700;
  }
  .sub {
    margin: 24px 0 8px;
    font-size: 16px;
  }
  .layout {
    display: grid;
    grid-template-columns: 1fr 2.2fr 1.2fr;
    gap: 6px;
    padding: 6px;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-l);
    background: var(--bg3);
    min-height: 130px;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    border-radius: var(--radius-m);
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    font-size: 13px;
  }
  .col span {
    color: var(--fg3);
    font-size: 12px;
  }
  .col.c {
    border-color: var(--brand-stroke);
  }
  .col.r {
    border-color: #f2610c;
  }
  .small {
    font-size: 12px;
  }
  .legend {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .lg {
    padding: 14px 18px;
  }
  .lg p {
    margin: 0;
  }
  .hl-y {
    background: var(--diff-line);
    padding: 0 4px;
  }
  .hl-r {
    background: var(--diff-cur-line);
    padding: 0 4px;
  }
  .red {
    color: var(--chg);
  }
  .orange {
    color: var(--mmchg);
  }
  .mmdemo {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 4px 0 8px;
    font-size: 12px;
  }
  .bmdemo {
    margin: 4px 0 8px;
    border: 1px solid var(--stroke2);
    border-radius: 4px;
    font: 12px/22px var(--font-mono, monospace);
    background: var(--bg1);
  }
  .bmrow {
    display: flex;
    gap: 6px;
  }
  .bmrow.on {
    background: var(--bg3);
  }
  .bmg {
    width: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--brand);
  }
  .bmno {
    width: 20px;
    text-align: right;
    color: var(--fg3);
  }
  .mmbox {
    padding: 4px 10px;
    border: 2.5px solid var(--stroke1);
    border-radius: 4px;
    background: var(--bg1);
  }
  .mmbox.m-add {
    border-color: var(--ins);
  }
  .mmbox.m-del {
    border-color: var(--del);
    border-style: dashed;
  }
  .mmbox.m-chg {
    border-color: var(--mmchg);
  }
  .ins {
    color: var(--ins);
    text-decoration: underline 2px;
  }
  .del {
    color: var(--del);
    text-decoration: line-through 2px;
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 16px;
    align-items: start;
  }
  .keys table {
    border-collapse: collapse;
    width: 100%;
  }
  .keys th,
  .keys td {
    padding: 5px 6px;
    border-bottom: 1px solid var(--stroke3);
    text-align: left;
    font-size: 13px;
    font-weight: 400;
    vertical-align: top;
  }
  .keys th {
    white-space: nowrap;
  }
  .op {
    margin: 0 3px;
    color: var(--fg3);
  }
  /* ---- 手順の図（はじめに・コメント・GitLab） */
  .flow {
    display: flex;
    align-items: stretch;
    gap: 6px;
  }
  .fstep {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 16px 14px 12px;
    text-align: center;
  }
  .fstep h3 {
    margin: 0;
    font-size: 16px;
    color: var(--brand-fg);
  }
  .fstep p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--fg2);
  }
  .big {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: var(--brand-bg, var(--bg-selected));
    color: var(--brand-fg);
  }
  .small-step .big {
    width: 40px;
    height: 40px;
  }
  .arrow {
    align-self: center;
    color: var(--fg3);
    flex: none;
  }
  .flow.four .fstep {
    padding-top: 14px;
  }
  .mini {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-m);
    background: var(--bg2);
    font-size: 12px;
    text-align: left;
  }
  .mrow {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mrow.hit {
    background: var(--bg-selected);
    border-radius: 4px;
    font-weight: 700;
    padding: 0 4px;
    margin: 0 -4px;
  }
  .mrow.exp {
    justify-content: center;
    color: var(--brand-fg);
    font-weight: 600;
    border-top: 1px dashed var(--stroke1);
    padding-top: 4px;
  }
  .mrow.done {
    opacity: 0.6;
  }
  .mini.menu {
    box-shadow: var(--shadow8);
    background: var(--bg1);
  }
  .drop {
    margin-top: 2px;
    padding: 4px;
    border: 1.5px dashed var(--brand-stroke, var(--stroke1));
    border-radius: 6px;
    text-align: center;
    color: var(--brand-fg);
  }
  .mini.two {
    flex-direction: row;
    gap: 6px;
  }
  .mini.two > div {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .ln {
    padding: 0 4px;
    border-radius: 3px;
    background: var(--bg1);
  }
  .ln.del {
    background: var(--diff-line);
  }
  .ln.chg {
    background: var(--diff-line);
    color: var(--chg);
    font-weight: 700;
  }
  .cat {
    display: inline-block;
    flex: none;
    padding: 0 6px;
    border-radius: 9px;
    font-size: 11px;
    line-height: 18px;
    color: #fff;
  }
  .cat.off {
    background: var(--bg5);
    color: var(--fg2);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .txt {
    padding: 4px 6px;
    border: 1px solid var(--stroke1);
    border-radius: 4px;
    background: var(--bg1);
  }
  .mdtable {
    gap: 0;
    padding: 0;
    overflow: hidden;
  }
  .mdtable .tr {
    display: grid;
    grid-template-columns: 3em 2em 1fr;
    gap: 4px;
    padding: 2px 6px;
    border-bottom: 1px solid var(--stroke2);
    white-space: nowrap;
  }
  .mdtable .th {
    background: var(--bg5);
    font-weight: 700;
  }
  .dot {
    color: var(--brand-fg);
    margin-right: 4px;
  }
  .cstack {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .cbox {
    flex: 1;
    padding: 6px;
    display: grid;
    place-items: center;
    border: 1px dashed var(--stroke1);
    border-radius: 6px;
    font-size: 12px;
    color: var(--fg2);
  }
  .cbox.pv {
    background: var(--diff-line);
  }
  /* ---- ちょっとした情報（色の付いた小さなカード） */
  .tips {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
    margin-top: 18px;
  }
  .tip {
    display: flex;
    gap: 10px;
    padding: 12px 14px;
    color: var(--brand-fg);
    border-left: 4px solid var(--brand);
  }
  .tip > div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: flex-start;
    color: var(--fg1);
    font-size: 13px;
    line-height: 1.6;
  }
  .tip span {
    color: var(--fg2);
  }
  /* ---- GitLab のサンプル画面 */
  .glshots {
    display: grid;
    grid-template-columns: 1.25fr 1fr;
    gap: 14px;
  }
  .fshot {
    grid-column: 1 / -1;
  }
  .fst {
    margin-left: auto;
  }
  .shot {
    margin: 0;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .shot figcaption {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    color: var(--brand-fg);
  }
  .shot figcaption b {
    color: var(--fg1);
  }
  .shot figcaption .muted {
    font-size: 12px;
  }
  .scr {
    display: flex;
    gap: 6px;
    padding: 6px;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-m);
    background: var(--bg3);
    font-size: 12px;
  }
  .stree {
    flex: 0 0 38%;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border-radius: 6px;
    background: var(--bg1);
    min-width: 0;
  }
  .stree .in {
    padding-left: 14px;
  }
  .stree .sel,
  .mrrow.sel {
    background: var(--bg-selected);
    border-radius: 4px;
  }
  .sgraph,
  .schanges {
    flex: 1;
    min-width: 0;
    padding: 4px 6px;
    border-radius: 6px;
    background: var(--bg1);
  }
  .schanges {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .grow {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    white-space: nowrap;
    overflow: hidden;
  }
  .grow .lr {
    width: 14px;
    flex: none;
    font-weight: 700;
    color: var(--brand-fg);
  }
  .grow.touch .gt {
    font-weight: 700;
  }
  .gt {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brl {
    flex: none;
    padding: 0 5px;
    border-radius: 8px;
    font-size: 10.5px;
    line-height: 16px;
    color: #1b1b1b;
    font-weight: 600;
  }
  .mrrow {
    display: flex;
    flex-direction: column;
    padding: 4px 6px;
  }
  .mrrow .muted {
    font-size: 11px;
  }
  .mrwho {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .kind {
    flex: none;
    padding: 0 6px;
    border-radius: 4px;
    font-size: 11px;
    line-height: 18px;
    background: var(--bg5);
  }
  .scount {
    font-size: 11px;
    text-align: right;
  }
  .sno {
    flex: none;
    min-width: 12px;
    text-align: right;
    color: var(--fg2);
    font-variant-numeric: tabular-nums;
  }
  .k-追加 {
    background: #dff6dd;
    color: #0e700e;
  }
  .k-削除 {
    background: #fde7e9;
    color: #b10e1c;
  }
  .k-変更 {
    background: #fff4ce;
    color: #8a5a00;
  }
  .cap {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--fg2);
  }
  /* ---- よくある質問 */
  .faqgrid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14px;
    align-items: start;
  }
  .fgroup {
    padding: 14px 16px;
    border-top: 4px solid var(--brand);
  }
  .fgroup.g2 {
    border-top-color: #0f6cbd;
  }
  .fgroup.g3 {
    border-top-color: #ca5010;
  }
  .fgroup h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px;
    font-size: 15px;
  }
  .qa {
    border-top: 1px solid var(--stroke2);
    padding: 8px 0;
  }
  .qa summary {
    cursor: pointer;
    font-weight: 600;
    font-size: 13.5px;
  }
  .qa p {
    margin: 6px 0 0;
    font-size: 13px;
    line-height: 1.65;
    color: var(--fg2);
  }

</style>
