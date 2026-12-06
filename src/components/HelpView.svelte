<script lang="ts">
  /**
   * 使い方（ヘルプ）。動画やアニメーションは使わず、静的な図と短い文章で説明する（低スペック PC 向け）。
   */
  import { app } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';

  let { onTour, onSample }: { onTour: () => void; onSample?: () => void } = $props();

  const tabs = [
    { id: 'start', label: 'はじめに' },
    { id: 'read', label: '差分の見方' },
    { id: 'comment', label: 'コメント' },
    { id: 'gitlab', label: 'GitLab' },
    { id: 'keys', label: 'ショートカット' },
    { id: 'faq', label: 'よくある質問' },
  ] as const;
  let cur = $state<(typeof tabs)[number]['id']>('start');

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
      ['Ctrl + J', '下のプレビュー差分ペインを開く / 閉じる（テキスト比較は常に表示）'],
      ['Ctrl + 1 / 2 / 3', 'テキストのみ / 下にプレビュー差分（並列） / 下にプレビュー差分（見え消し）（プレビュータブはプレビュー / ソース / 分割）'],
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
        <p class="lead">EasyMarkdownReview は、Markdown で書かれた資料を<b>「見た目（プレビュー）のまま」比較</b>し、<b>右クリックでレビューコメント</b>を付けて、<b>コメント一覧を Markdown で書き出す</b>ためのアプリです。</p>
        <div class="steps">
          <div class="step card">
            <span class="no">1</span>
            <h3><Icon name="folderOpen" />開く</h3>
            <p>次のどれかで開きます。</p>
            <ul>
              <li>エクスプローラーでファイルを右クリック →「EasyMarkdownReview」→「プレビューで開く」</li>
              <li>ファイルをウィンドウへ<b>ドラッグ＆ドロップ</b>（1 つ＝読む、2 つ＝比較）</li>
              <li>左上の「開く」ボタン、または左のフォルダーツリーでダブルクリック</li>
            </ul>
          </div>
          <div class="step card">
            <span class="no">2</span>
            <h3><Icon name="compare" />比べる</h3>
            <p>2 つのファイルを比較するには：</p>
            <ul>
              <li>古い方を右クリック →「<b>左側として選択</b>」、新しい方を右クリック →「<b>比較</b>」（WinMerge と同じ操作）</li>
              <li>2 つ選んで右クリック →「比較」でも OK</li>
              <li>上がテキスト比較（差分ビュー）、下がプレビュー差分です。下のペインはツール バー右の「下表示」ボタン（<kbd>Ctrl</kbd>+<kbd>J</kbd>）で開閉し、見出しで「並列 / 見え消し」「差分箇所のみ」を切り替えられ、上下とも左右の境目をドラッグすると幅を変えられます（ダブルクリックで半分ずつ）。テキスト比較のスクロールに追従します。<kbd>Alt</kbd>+<kbd>↓</kbd> で次の変更へ</li>
            </ul>
          </div>
          <div class="step card">
            <span class="no">3</span>
            <h3><Icon name="commentAdd" />コメントして書き出す</h3>
            <ul>
              <li>気になる箇所を<b>右クリック →「コメントを追加」</b></li>
              <li>分類（指摘・質問など）を選んで内容を入力し <kbd>Ctrl</kbd>+<kbd>Enter</kbd></li>
              <li>右側の一覧の「<b>Markdown で書き出し</b>」でレビュー結果をファイルに保存</li>
            </ul>
          </div>
        </div>

        <h3 class="sub">画面の見方</h3>
        <div class="layout">
          <div class="col l"><b>① フォルダーツリー</b><span>資料フォルダーの一覧。右クリックで「左側として選択」「比較」など</span></div>
          <div class="col c"><b>② 比較・プレビュー</b><span>タブで複数開けます。上のバーで表示切替・差分移動</span></div>
          <div class="col r"><b>③ コメント一覧</b><span>クリックで該当箇所へ移動。書き出しもここから</span></div>
        </div>
        <p class="muted small">フォルダーツリーの上の欄で、表示するファイルを<b>拡張子</b>（Markdown のみ／すべて／「拡張子を指定…」で <code>md, txt, csv</code> のように指定）と<b>名前で絞り込み</b>（一部だけでよく、<code>*</code> と <code>?</code> も使えます。例: <code>仕様*.md</code>）できます。GitLab 画面のツリー・変更ファイルの一覧でも同じです。フォルダー比較の一覧も、上の欄で拡張子（変えると比較し直します）と名前（フォルダー名を含む相対パスでも可）で絞り込めます。</p>
        <p class="muted small">［画面ツアー］は、比較やプレビューを開いていなくても、ツアー用のサンプル資料を開いて実際の画面で案内します（終わると閉じます）。</p>
        <p class="muted small">この画面はいつでも <kbd>F1</kbd> または右上の「使い方」で開けます。</p>
        {#if onSample}
          <button class="btn" onclick={onSample}><Icon name="book" size={16} />サンプルで試す</button>
        {/if}
      {:else if cur === 'read'}
        <p class="lead">Markdown の記号をそのまま比べても分かりにくいため、<b>プレビュー上で変化点を赤く</b>表示します。</p>
        <div class="legend">
          <div class="lg card">
            <h3><Icon name="code" />テキスト（WinMerge 形式）</h3>
            <p><span class="hl-y">黄色の行</span>＝差分のある行、<span class="hl-r">赤色の行</span>＝いま選択中の差分。左端の縦バーは差分の位置（クリックで移動）。</p>
          </div>
          <div class="lg card">
            <h3><Icon name="columns" />並列</h3>
            <p>旧（左）と新（右）のプレビューを段落ごとに横に並べます。変わった段落は<b class="red">左に赤い線</b>、変わった文字は<span class="ins">赤字＋下線</span>、消えた文字は<span class="del">赤の取消線</span>。</p>
          </div>
          <div class="lg card">
            <h3><Icon name="strike" />見え消し</h3>
            <p>新しい文書 1 枚の中に、削除された文字を<span class="del">取消線</span>で残して表示します。紙の「見え消し修正」と同じ読み方です。</p>
          </div>
          <div class="lg card">
            <h3><Icon name="diagram" />Mermaid 図</h3>
            <p>図の中で追加・変更された箱や線は<b class="red">赤の太線</b>、削除されたものは<b class="red">赤の破線</b>で強調し、表示した直後に数回点滅します（設定で変更可）。図の書き間違いは自動で補正し、補正した内容を図の上に表示します。</p>
          </div>
        </div>
      {:else if cur === 'comment'}
        <ul class="plain">
          <li><b>追加</b>：テキスト比較でもプレビューでも、対象の行・段落を<b>右クリック →「コメントを追加」</b>（<kbd>Ctrl</kbd>+<kbd>M</kbd>）。範囲を選択してから右クリックすると、その文章が「該当箇所」として記録されます。</li>
          <li><b>分類</b>：指摘・質問・提案・誤字脱字・要確認（設定で自由に変更できます）。ダイアログでは <kbd>Alt</kbd>+<kbd>1</kbd>〜<kbd>9</kbd> で選べます。</li>
          <li><b>一覧</b>：右側に表示されます。クリックで該当箇所へ移動、✓ で対応済み、右クリックで編集・削除。</li>
          <li><b>書き出し</b>：「Markdown で書き出し」で、表形式の一覧（分類・ファイル・行・該当箇所・コメント・記入者・日時）を保存します。クリップボードへのコピーもできます。</li>
          <li><b>保存場所</b>：コメントは自動保存され、同じファイル（同じ組み合わせ）を開くと復元されます。保存先はこの PC 内だけです。</li>
          <li><b>記入者名</b>：既定は Windows のログイン名です（設定 → 一般 → ユーザー名）。</li>
        </ul>
      {:else if cur === 'gitlab'}
        <p class="lead">社内の GitLab にあるファイルを、<b>clone せずに</b>比較できます。［ファイル］→［GitLab から開く］（<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>）、またはスタート画面の「GitLab の資料を比較」で開きます。</p>
        <ul class="plain">
          <li><b>最初の設定</b>：［接続設定］で GitLab の URL を入れ、<b>アクセストークン</b>（スコープ <code>read_api</code>。Windows の資格情報マネージャーに保存）を保存するか、<b>ID とパスワード</b>でログインします（保存しません。アプリを閉じるまで有効）。</li>
          <li><b>承認</b>：最初に通信するとき、接続先と送る内容を示した確認ダイアログが出ます。［許可して接続］を押すと、アプリを閉じるまでその接続先だけ通信します（その間、ステータスバーは「外部通信: GitLab のみ許可中」になります）。資料の内容やコメントは送りません。</li>
          <li><b>ファイルの版を比較</b>：プロジェクト（<code>group/repo</code>）を開き、左のフォルダーツリーでファイルを選ぶと履歴が出ます。［左］［右］の列で版を選んで［比較］。ハッシュ・ブランチ・タグの直接入力、［手元のファイルと比較…］もできます。ツリーの上の欄で、拡張子（「拡張子を指定…」も可）と名前で絞り込みできます。</li>
          <li><b>マージリクエスト</b>：一覧から選ぶと変更されたファイルが並びます。ダブルクリックで「マージ先 ⇔ 変更後」の比較を開きます。変更ファイルも拡張子と名前で絞り込みできます。</li>
          <li>GitLab のファイルは<b>読み取り専用</b>です。コメント・書き出しは手元のファイルと同じように使えます。</li>
        </ul>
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
        <dl class="faq">
          <dt>ファイルを書き換えてしまうことはありますか？</dt>
          <dd>既定は<b>閲覧専用</b>のため書き換えません。編集したい場合のみ 設定 → 一般 →「編集モード」をオンにしてください。</dd>
          <dt>資料の内容がインターネットへ送られることはありますか？</dt>
          <dd>ありません。画面からの通信はすべて遮断しています。アプリが通信するのは GitLab 連携で、確認ダイアログで許可した社内 GitLab だけです（送るのはプロジェクト名・パス・ハッシュと認証情報だけ）。外部リンクをクリックしたときは、確認ダイアログで「許可して開く」を選んだ場合に既定のブラウザーで開きます。</dd>
          <dt>エクスプローラーの右クリックに出てきません</dt>
          <dd>設定 →「Windows 連携」で右クリックメニューを追加してください。Windows 11 では「その他のオプションを確認」（Shift+F10）の中に表示されます。</dd>
          <dt>タスクバーにピン留めできません</dt>
          <dd>Windows の仕様でアプリから自動でピン留めできない場合があります。スタートメニューのアイコン、または起動中のタスクバーのアイコンを右クリック →「タスクバーにピン留めする」を選んでください。</dd>
          <dt>図（Mermaid）が表示されません</dt>
          <dd>自動補正でも直せない書き方の場合、エラー内容と元の記述を表示します。設定 →「Mermaid 図」で自動補正のオン/オフを切り替えられます。</dd>
          <dt>動作が重いときは</dt>
          <dd>点滅を「点滅しない」に、同じ行の折りたたみをオンにすると軽くなります。図は画面に表示された分だけ描画しています。</dd>
        </dl>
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
  .steps {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14px;
  }
  .step {
    position: relative;
    padding: 16px 18px 12px;
  }
  .step h3,
  .lg h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 6px;
    font-size: 16px;
    color: var(--brand-fg);
  }
  .step p {
    margin: 0;
  }
  .step ul {
    margin: 4px 0 0;
    padding-left: 1.2em;
    font-size: 13px;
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
    height: 130px;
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
  .ins {
    color: var(--ins);
    text-decoration: underline 2px;
  }
  .del {
    color: var(--del);
    text-decoration: line-through 2px;
  }
  .plain {
    padding-left: 1.2em;
  }
  .plain li {
    margin-bottom: 10px;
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
  .faq dt {
    font-weight: 700;
    margin-top: 14px;
  }
  .faq dd {
    margin: 4px 0 0 1em;
    color: var(--fg2);
  }
</style>
