<script lang="ts">
  /**
   * 使い方（ヘルプ）。動画やアニメーションは使わず、静的な図と短い文章で説明する（低スペック PC 向け）。
   */
  import { app } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import StatusMark from './StatusMark.svelte';
  import GraphCell from './GraphCell.svelte';
  import SettingsArt from './SettingsArt.svelte';
  import type { IconName } from '../lib/icons';
  import { graphColor, labelColor, layoutGraph } from '../lib/gitGraph';
  import { changeKind, changeKindLabel, changeLabel } from '../lib/gitlabCsv';
  import { SAMPLE_COMMITS, SAMPLE_FILE_HISTORY, SAMPLE_HEADS, SAMPLE_MR_DETAIL, SAMPLE_MRS, sampleMrNotes } from '../lib/gitlabSample';
  import { noteText } from '../lib/commitNotes';
  import { tl } from '../lib/i18n.svelte';

  let { onTour, onSample, initialTab = 'start' }: { onTour: () => void; onSample?: () => void; initialTab?: string } = $props();

  const tabs = $derived([
    { id: 'start', label: tl('はじめに') },
    { id: 'read', label: tl('差分の見方') },
    { id: 'comment', label: tl('コメント') },
    { id: 'gitlab', label: 'GitLab' },
    { id: 'keys', label: tl('ショートカット') },
    { id: 'faq', label: tl('よくある質問') },
  ] as const);
  type TabId = (typeof tabs)[number]['id'];
  let cur = $state<TabId>('start');
  // 開いたときのページ（［ヘルプ］→［ショートカット一覧］ならショートカット）
  $effect(() => {
    const t = tabs.find((x) => x.id === initialTab);
    cur = t ? t.id : 'start';
  });

  // ページを替えたら、一番上から見せる
  let body = $state<HTMLDivElement>();
  $effect(() => {
    void cur;
    body?.scrollTo(0, 0);
  });

  const keys: [string, string][][] = $derived([
    [
      ['Alt + ↓ / Alt + ↑', tl('次の差分 / 前の差分')],
      ['Alt + Home / Alt + End', tl('最初の差分 / 最後の差分')],
      ['Alt + Enter', tl('現在の差分へ移動')],
      ['Alt + B', tl('見え消しの図を変更前 / 変更後に切り替え')],
      ['Alt + → / Alt + ←', tl('右へコピー / 左へコピー（編集モード）')],
      ['Ctrl + Alt + → / ←', tl('コピーして次の差分へ（編集モード）')],
      ['F5', tl('再読み込み（再比較）')],
      ['F4', tl('行内差異（変わった文字）を選択')],
      ['Ctrl + F2 / F2 / Shift + F2', tl('ブックマークの設定・解除 / 次 / 前')],
      ['Ctrl + Shift + F2', tl('すべてのブックマークを解除')],
      ['Ctrl + J', tl('下のプレビュー差分を開く / 閉じる（Markdown 以外は閉じて開く）')],
      ['Ctrl + 1 / 2 / 3 / 4', tl('表示の切り替え（比較：テキストのみ / 並列 / 見え消し / 新のみ、1 ファイル：プレビュー / ソース / 分割）')],
    ],
    [
      ['Ctrl + M', tl('コメントを追加（カーソル位置）')],
      ['Ctrl + Shift + E', tl('コメント一覧を Markdown で書き出し')],
      [tl('Ctrl / Shift + クリック'), tl('コメントを複数選択（一覧）')],
      ['Ctrl + A', tl('コメントをすべて選択（一覧）')],
      ['Delete', tl('選んだコメントを削除（一覧）')],
      ['Ctrl + F', tl('検索（ダイアログ）')],
      ['F3 / Shift + F3', tl('次を検索 / 前を検索')],
      ['Ctrl + H / Ctrl + R', tl('置換（編集モード）')],
      ['Ctrl + G', tl('指定行へ移動')],
      ['Backspace', tl('親フォルダ（フォルダ比較）')],
      ['Ctrl + S', tl('保存（編集モード）')],
      ['Tab / Shift + Tab', tl('選んだ行を字下げ / 戻す（編集モード）')],
      [tl('Alt + ドラッグ'), tl('矩形選択（各行にカーソル）')],
    ],
    [
      [tl('Ctrl + ホイール'), tl('文字と図の拡大・縮小')],
      ['Ctrl + = / Ctrl + -', tl('文字と図の拡大 / 縮小')],
      ['Ctrl + 0', tl('文字サイズを元に戻す')],
      ['Ctrl + O / Ctrl + N', tl('ファイルまたはフォルダを選択して比較')],
      ['Ctrl + Shift + G', tl('GitLab から開く（コミットの比較・マージリクエスト）')],
      ['Ctrl + Shift + F', tl('フォルダの中を検索')],
      ['Alt + F / E / V / T / H', tl('メニュー（ファイル / 編集 / 表示 / ツール / ヘルプ）')],
      ['Ctrl + Shift + P', tl('プレビューを別ウィンドウで開く')],
      ['Ctrl + B / Ctrl + Shift + M', tl('フォルダツリー / コメント一覧の表示切替')],
      ['Ctrl + W / Ctrl + Tab', tl('タブを閉じる / 次のタブ')],
      ['Ctrl + ,', tl('設定')],
      ['F1', tl('この使い方')],
    ],
  ]);

  // GitLab の説明に出すサンプル画面（ブランチの流れ）
  const sampleGraph = layoutGraph(SAMPLE_COMMITS, SAMPLE_HEADS);
  const sampleRows = sampleGraph.rows;
  const sampleTouch = new Set(SAMPLE_FILE_HISTORY.map((c) => c.id));
  const sampleLeft = SAMPLE_FILE_HISTORY[1].id;
  const sampleRight = SAMPLE_FILE_HISTORY[0].id;

  const faq: { title: string; icon: IconName; items: [string, string][] }[] = $derived([
    {
      title: tl('安心して使うために'),
      icon: 'shield',
      items: [
        [tl('ファイルを書き換えてしまうことは？'), tl('既定は閲覧専用で書き換えない、右上の［閲覧専用］を押すと編集モード')],
        [tl('資料の内容がインターネットへ送られることは？'), tl('送らない、通信は許可した社内 GitLab だけ（内容は送らない）')],
      ],
    },
    {
      title: tl('Windows との連携'),
      icon: 'windows',
      items: [
        [tl('エクスプローラーの右クリックに出てきません'), tl('設定 →「Windows 連携」で追加、Windows 11 は「その他のオプションを確認」の中')],
        [tl('タスクバーにピン留めできません'), tl('スタートメニューの「EasyMarkdownReview」を右クリック →［タスクバーにピン留めする］')],
      ],
    },
    {
      title: tl('コメント・過去の指摘'),
      icon: 'comment',
      items: [
        [tl('前回の指摘が直ったか確かめたい'), tl('旧と新を比較し、一覧の取り込みボタンで前回の md を読み込む')],
        [tl('コメントをまとめて対応済みにしたい'), tl('一覧で Ctrl か Shift を押しながら選び、上の ✓ を押す')],
        [tl('選んだコメントだけ書き出したい'), tl('複数選んで右クリック →［選んだコメントを Markdown で書き出し］')],
        [tl('全文書の指摘を 1 つの表にまとめたい'), tl('ツールの［レビュー結果の一覧表］で集めて、CSV に出力')],
        [tl('表記ゆれを見つけたい'), tl('コメント一覧の［表記チェック］、押すとその文字へ移動')],
        [tl('リンクや画像の切れを見つけたい'), tl('［表記チェック］にリンク切れも出る、ファイルと見出しを確かめる')],
        [tl('社内の言い換えを登録したい'), tl('表記チェックの［辞書］で「誤」「正」を入れて［辞書に追加］ 本文を選んで右クリックでも')],
        [tl('表記チェックをやり直したい'), tl('表記チェックの欄の ↻（調べ直す）を押す')],
        [tl('社内の用語集で確かめたい'), tl('設定の［表記チェック］→［用語集（CSV）］でファイルを選ぶ')],
        [tl('用語集の書き方が分からない'), tl('［テンプレート作成…］で見本入りの CSV を作り、Excel で書き足す')],
        [tl('文体や長い文を見直したい'), tl('［表記チェック］に文体の混在・長い文・二重否定も出る')],
        [tl('書き出した md をどこに置くか決めたい'), tl('設定 →「過去の指摘」で保存・検索するフォルダを指定')],
        [tl('差分を patch で渡したい'), tl('ツール バーの下矢印（差分を patch で出力）、▾ で β の機能')],
      ],
    },
    {
      title: tl('GitLab：履歴と比較'),
      icon: 'branch',
      items: [
        [tl('履歴で「このコミットに…ありません」と出る'), tl('削除・名前変更されたか別ブランチのコミット、● の付いたものを選ぶ')],
        [tl('ブランチの流れを見たい'), tl('［ブランチの流れ］：全ブランチを新しい順に、● は選択中のファイルの変更')],
        [tl('差異のあるファイルだけ見たい'), tl('ツール バーの目のアイコン［表示］で、［同一の項目］を外す')],
        [tl('フォルダをまとめて開閉したい'), tl('［表示］の［サブフォルダの展開］、差異があるフォルダだけを開くことも可能')],
        [tl('フォルダ比較で親フォルダへ戻りたい'), tl('［親フォルダ］か Backspace、上の欄にフォルダを入力しても可')],
        [tl('自分のブランチを追いやすくしたい'), tl('「〇〇 を左端に固定」で一番左の線に、「選択中のブランチのみ」で絞る')],
        [tl('コミットを日時・作成者で探したい'), tl('一覧の 2 行目の欄で絞り込む、読み込んだ分から探す')],
        [tl('MR のコメントを見たい'), tl('［コメント取得］で並べて表示、ファイル名を押すと比較のその行へ')],
        [tl('どのコミットで変えたか知りたい'), tl('一覧の［コミットメッセージ］の列・差分の上・カーソルの行に件名（プレビュー右上の［GitLens］で切替）')],
        [tl('左の指定を右にも使いたい'), tl('左右個別指定の［右へ］［左へ］、ブランチとファイルを別々にコピー')],
        [tl('GitLab の別々のフォルダを比べたい'), tl('左右個別指定の一覧でフォルダの［選択］、左右ともフォルダならフォルダ比較')],
        [tl('自分のブランチの変更だけ比べたい'), tl('左右個別指定で、左に main、右に main を取り込んだ自分のブランチ')],
        [tl('［基準］をどう選ぶか迷う'), tl('［基準］の横の「？」を押すと、使い分けが図で出る')],
        [tl('履歴に main の変更も出したい'),tl('［このブランチのみ］を外す、付けると基準（main など）に無い分だけ')],
        [tl('GitLab の MR の画面を見たい'), tl('変更ファイルの上の MR のタイトルを押す、既定のブラウザーで開く')],
        [tl('消えたフォルダのファイルを見たい'), tl('行の ▸ で開く、Git が無ければ［ファイルを表示］で取得')],
        [tl('新しいファイルに昔の履歴が出る'), tl('同じパスに前にあったファイルの履歴、Git はパスで履歴をたどる')],
      ],
    },
    {
      title: tl('GitLab：待ち時間'),
      icon: 'refresh',
      items: [
        [tl('取得に時間がかかる'), tl('中央のウィンドウと画面下のバーに進み具合、［中止］ですぐ止まる')],
        [tl('フォルダ比較は遅くない？'), tl('Git で一覧だけをまとめて受け取る、5 万ファイルでも要求は数回')],
        [tl('API と Git の使い分けは？'), tl('ブランチ・フォルダ・中身・流れは Git、履歴と MR は API')],
        [tl('GitLab の取得が速くならない'), tl('設定 →「サーバーデータ」で、Git の有無と使えない理由を確認')],
        [tl('「GitLab が混んでいます」と出る'), tl('指示された秒数だけアプリ全体で待って続ける、1 分を超えるときは知らせる')],
        [tl('GitLab の取得をもっと速くしたい'), tl('設定 →「サーバーデータ」のバーで、同時に送る要求を 3 本まで増やす')],
        [tl('PC に残ったデータを消したい'), tl('設定 →「サーバーデータ」の［削除］、いつでも消せる')],
        [tl('一度開いた MR をまた開くのが遅い'), tl('2 回目からは PC に保存した一覧を使う')],
        [tl('MR のプレビューが遅い'), tl('上から順に先読み、選んだファイルは最優先、済みは緑の丸')],
        [tl('一覧を並べ替えたい'), tl('MR の変更ファイル・フォルダ比較の見出しを押す、もう一度で逆の順')],
        [tl('MR の差分を続けて見たい'), tl('最後の差分で Alt+↓ は次のファイル、最初の差分で Alt+↑ は前のファイルへ')],
        [tl('左右のコミットメッセージが出るのが遅い'), tl('MR の先読みで受け取る、件名の左の丸が緑なら済み')],
        [tl('フォルダ比較・検索・先読みをもっと速くしたい'), tl('設定 →「一般」の「使用 Core」を増やす（既定 4・ファイルは 2 倍の本数で読む）')],
        [tl('「差分の上限を超えた」と出る'), tl('GitLab は件数・行数・大きさで打ち切る、全件を求め直すので漏れはない')],
        [tl('もっと大きな一覧・ファイルを扱いたい'), tl('16GB 以上の PC なら 設定 →「メモリ」を大容量に')],
      ],
    },
    {
      title: tl('表示・動作'),
      icon: 'eye',
      items: [
        [tl('図（Mermaid）が表示されません'), tl('直せない書き方はエラーと元の記述を表示、自動補正は 設定 →「Mermaid 図」')],
        [tl('エラーの詳しい内容を見たい'), tl('設定 →「バージョン情報」の「エラーログ」（PC 内だけ、送信しない）')],
        [tl('タブの並びを変えたい'), tl('タブをドラッグ、右クリックの［左へ移動］［右へ移動］でも')],
        [tl('動作が重いときは'), tl('点滅を「点滅しない」に、「同じ行を折りたたむ」をオンに')],
        [tl('フォルダの中の文字を探したい'), tl('左の欄の［検索］（Ctrl+Shift+F）、押すとその場所が開く')],
        [tl('2 人が別々に直した資料を見比べたい'), tl('開く →［3 者比較］で元・自分・相手を並べる')],
        [tl('画面を英語にしたい'), tl('表示 →「言語（Language）」、設定の「一般」でも選べる')],
        [tl('ほかの言語を足したい'), tl('設定 →「言語パック」の［ひな形作成…］を訳して［言語パックを追加…］')],
      ],
    },
  ]);
  /** よくある質問を 3 列に分ける（順に、いちばん短い列へ）。質問を開いても、ほかの列の箱は動かない */
  const faqCols = $derived.by(() => {
    const cols: (typeof faq)[] = [[], [], []];
    const h = [0, 0, 0];
    for (const g of faq) {
      const i = h.indexOf(Math.min(...h));
      cols[i].push(g);
      h[i] += g.items.length + 2;
    }
    return cols;
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      app.overlay = 'none';
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="overlay" onkeydown={onKey}>
  <div class="panel card" role="dialog" aria-modal="true" aria-label={tl('使い方')}>
    <header>
      <Icon name="help" size={24} />
      <h2>{tl('使い方')}</h2>
      <nav>
        {#each tabs as t}
          <button class:on={cur === t.id} onclick={() => (cur = t.id)}>{t.label}</button>
        {/each}
      </nav>
      <span class="sp"></span>
      <button class="btn primary" onclick={onTour}><Icon name="sparkle" size={16} />{tl('画面ツアーを開始')}</button>
      <button class="btn subtle icon" title={tl('閉じる (Esc)')} onclick={() => (app.overlay = 'none')}><Icon name="close" /></button>
    </header>

    <div class="body" bind:this={body}>
      {#if cur === 'start'}
        <p class="lead">{tl('Markdown を見た目のまま比較して、コメントを書き出すアプリ')}</p>
        <div class="flow">
          <div class="fstep card">
            <span class="no">1</span>
            <span class="big"><Icon name="folderOpen" size={28} /></span>
            <h3>{tl('開く')}</h3>
            <div class="mini">
              <div class="mrow"><Icon name="fileMd" size={14} />{tl('仕様書_v1.md')}</div>
              <div class="mrow"><Icon name="fileMd" size={14} />{tl('仕様書_v2.md')}</div>
              <div class="drop">{tl('ここへドラッグ＆ドロップ')}</div>
            </div>
            <p>{tl('1 つなら読む、2 つなら比較')}</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={24} /></span>
          <div class="fstep card">
            <span class="no">2</span>
            <span class="big"><Icon name="compare" size={28} /></span>
            <h3>{tl('比べる')}</h3>
            <div class="mini two">
              <div><span class="ln">{tl('メモリ 4GB')}</span><span class="ln del">{tl('10MB まで')}</span></div>
              <div><span class="ln">{tl('メモリ')} <span class="ins">8GB</span></span><span class="ln chg">{tl('50MB まで')}</span></div>
            </div>
            <p>{tl('変わった所に色、')}<kbd>Alt</kbd>+<kbd>↓</kbd> {tl('で次へ')}</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={24} /></span>
          <div class="fstep card">
            <span class="no">3</span>
            <span class="big"><Icon name="commentAdd" size={28} /></span>
            <h3>{tl('コメントして書き出す')}</h3>
            <div class="mini">
              <div class="mrow"><span class="cat" style="background:#D13438">{tl('指摘')}</span>{tl('推奨と必須の違いは？')}</div>
              <div class="mrow"><span class="cat" style="background:#0F6CBD">{tl('質問')}</span>{tl('上限を上げた理由は？')}</div>
              <div class="mrow exp"><Icon name="export" size={14} />{tl('Markdown で書き出し')}</div>
            </div>
            <p>{tl('右クリック →「コメントを追加」')}</p>
          </div>
        </div>

        <h3 class="sub">{tl('画面の見方')}</h3>
        <div class="layout">
          <div class="col l"><span class="ttl"><span class="dot">①</span>{tl('フォルダツリー')}</span><span>{tl('ダブルクリックで開く')}</span></div>
          <div class="col c">
            <span class="ttl"><span class="dot">②</span>{tl('比較・プレビュー')}</span>
            <div class="cstack"><span class="cbox">{tl('上：テキスト比較')}</span><span class="cbox pv">{tl('下：プレビュー差分 (Ctrl+J)')}</span></div>
          </div>
          <div class="col r"><span class="ttl"><span class="dot">③</span>{tl('コメント一覧')}</span><span>{tl('クリックで該当箇所へ')}</span></div>
        </div>

        <div class="tips">
          <div class="tip card">
            <Icon name="filter" size={20} />
            <div>
              <span class="ttl">{tl('絞り込み')}</span>
              <span>{tl('ツリー・フォルダ比較・GitLab の一覧は、拡張子と名前（')}<code>{tl('仕様*.md')}</code>{tl('）で絞り込める')}</span>
            </div>
          </div>
          <div class="tip card">
            <Icon name="search" size={20} />
            <div>
              <span class="ttl">{tl('フォルダの中を検索')}</span>
              <span>{tl('左の欄の［検索］で md を文字で探す（')}<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>）</span>
            </div>
          </div>
          <div class="tip card">
            <Icon name="sparkle" size={20} />
            <div>
              <span class="ttl">{tl('画面ツアー')}</span>
              <span>{tl('サンプル資料で、実際の画面を 1 つずつ案内')}</span>
            </div>
          </div>
          <div class="tip card">
            <Icon name="help" size={20} />
            <div>
              <span class="ttl">{tl('いつでも')} <kbd>F1</kbd></span>
              <span>{tl('右上の「使い方」からも開ける')}</span>
              {#if onSample}<button class="btn small" onclick={onSample}><Icon name="book" size={16} />{tl('サンプルで試す')}</button>{/if}
            </div>
          </div>
        </div>
      {:else if cur === 'read'}
        <p class="lead">{tl('記号のままではなく、プレビューの上で変わった所に色を付ける')}</p>
        <div class="legend">
          <div class="lg card">
            <h3><Icon name="code" />{tl('テキスト（WinMerge 形式）')}</h3>
            <div class="lgrow">
              <SettingsArt name="view-text" />
              <ul class="pts">
                <li><span class="hl-y">{tl('黄色')}</span> {tl('差分のある行')}</li>
                <li><span class="hl-r">{tl('赤')}</span> {tl('いま選んでいる差分')}</li>
                <li>{tl('左端のバーをクリックで移動')}</li>
              </ul>
            </div>
          </div>
          <div class="lg card">
            <h3><Icon name="code" />{tl('コードの色分け')}</h3>
            <div class="csample" aria-hidden="true"><span class="s-kw">def</span> total(rows): <span class="s-cm"># {tl('合計')}</span><br />&nbsp;&nbsp;<span class="s-kw">return</span> <span class="s-st">"ok"</span></div>
            <ul class="pts">
              <li>{tl('拡張子で言語を自動で選ぶ（140 以上）')}</li>
              <li>{tl('無い言語は JSON を置いて追加（設定）')}</li>
            </ul>
          </div>
          <div class="lg card">
            <h3><Icon name="columns" />{tl('並列')}</h3>
            <div class="lgrow">
              <SettingsArt name="view-side" />
              <ul class="pts">
                <li><span class="ins">{tl('赤字＋下線')}</span> {tl('増えた文字')}</li>
                <li><span class="del">{tl('取消線')}</span> {tl('消えた文字')}</li>
                <li>{tl('左右の境目をドラッグで幅を変更')}</li>
                <li>{tl('拡大した図の横スクロールは左右で連動')}</li>
              </ul>
            </div>
          </div>
          <div class="lg card">
            <h3><Icon name="strike" />{tl('見え消し')}</h3>
            <div class="lgrow">
              <SettingsArt name="view-inline" />
              <ul class="pts">
                <li>{tl('新しい文書 1 枚に、消えた文字を')}<span class="del">{tl('取消線')}</span>{tl('で残す')}</li>
                <li>{tl('紙の見え消し修正と同じ読み方')}</li>
              </ul>
            </div>
          </div>
          <div class="lg card">
            <h3><Icon name="fileMd" />{tl('新のみ')}</h3>
            <div class="nsample" aria-hidden="true">{tl('申請から')}<span class="ins">{tl('5営業日')}</span>{tl('以内に承認')}</div>
            <ul class="pts">
              <li>{tl('新しい文書だけを表示')}</li>
              <li><span class="ins">{tl('赤字＋下線')}</span> {tl('変わった字句')}</li>
            </ul>
          </div>
          <div class="lg card">
            <h3><Icon name="diagram" />{tl('Mermaid 図')}</h3>
            <div class="mmdemo" aria-hidden="true">
              <span class="mmbox m-add">{tl('追加した図形')}</span>
              <span class="mmbox m-del">{tl('削除した図形')}</span>
              <span class="mmbox m-chg"><span class="del">{tl('課')}</span><span class="ins">{tl('部')}</span>{tl('長が承認')}</span>
            </div>
            <ul class="pts">
              <li>{tl('変わった文字だけに下線・取消線、図形は')}<span class="orange">{tl('橙の枠')}</span></li>
              <li>{tl('図をクリックで拡大、見え消しは Alt+B で変更前の図')}</li>
              <li>{tl('拡大画面はホイールで移動、Ctrl+ホイールで拡大・縮小')}</li>
            </ul>
          </div>
          <div class="lg card">
            <h3><Icon name="bookmark" />{tl('ブックマーク')}</h3>
            <div class="bmdemo" aria-hidden="true">
              <div class="bmrow"><span class="bmg"></span><span class="bmno">11</span><span>{tl('- 立替経費精算')}</span></div>
              <div class="bmrow on"><span class="bmg"><Icon name="bookmark" size={12} /></span><span class="bmno">12</span><span>{tl('## 3. 承認フロー')}</span></div>
            </div>
            <ul class="pts">
              <li>{tl('行番号の左をクリックで印（')}<kbd>Ctrl</kbd>+<kbd>F2</kbd>）</li>
              <li><kbd>F2</kbd> {tl('で次の印、［ブックマーク］で一覧')}</li>
            </ul>
          </div>
          <div class="lg card">
            <h3><Icon name="merge" />{tl('3 者比較')}</h3>
            <div class="m3demo" aria-hidden="true">
              <span class="m3c" style="--c:#0f6cbd">{tl('自分')}</span><span class="m3c" style="--c:#616161">{tl('元')}</span><span class="m3c" style="--c:#107c10">{tl('相手')}</span>
            </div>
            <ul class="pts">
              <li><span class="m3k" style="--c:#0f6cbd">{tl('青')}</span>{tl('自分だけ・')}<span class="m3k" style="--c:#107c10">{tl('緑')}</span>{tl('相手だけ・')}<span class="m3k" style="--c:#d13438">{tl('赤')}</span>{tl('衝突')}</li>
              <li>{tl('衝突は使う側を選び、［マージ結果］で保存')}</li>
            </ul>
          </div>
          <div class="lg card">
            <h3><Icon name="columns" />{tl('ソースと並べる')}</h3>
            <div class="lgrow">
              <SettingsArt name="sync" />
              <ul class="pts">
                <li>{tl('1 ファイルの「分割」で、ソースとプレビューを並べる（境目のドラッグで幅を変更）')}</li>
                <li>{tl('片方を動かすと、もう片方も同じ箇所へ')}</li>
                <li>{tl('［横いっぱい］のオン・オフで、本文の幅を切り替え')}</li>
                <li>{tl('別ウィンドウのプレビューもついてくる')}</li>
              </ul>
            </div>
          </div>
        </div>
      {:else if cur === 'comment'}
        <p class="lead">{tl('気になる所にコメントを付けて、表にして書き出す')}</p>
        <div class="flow four">
          <div class="fstep card">
            <span class="no">1</span>
            <h3>{tl('右クリック')}</h3>
            <div class="mini menu">
              <div class="mrow">{tl('コピー')}</div>
              <div class="mrow hit"><Icon name="commentAdd" size={14} />{tl('コメントを追加')}</div>
              <div class="mrow">{tl('左側として選択')}</div>
            </div>
            <p>{tl('または')} <kbd>Ctrl</kbd>+<kbd>M</kbd></p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card">
            <span class="no">2</span>
            <h3>{tl('分類を選んで書く')}</h3>
            <div class="mini">
              <div class="chips">
                <span class="cat" style="background:#D13438">{tl('指摘')}</span><span class="cat off">{tl('質問')}</span><span class="cat off">{tl('提案')}</span><span class="cat off">{tl('誤字脱字')}</span>
              </div>
              <div class="txt">{tl('推奨と必須の違いを書いてください')}</div>
            </div>
            <p><kbd>Alt</kbd>+<kbd>1</kbd>〜<kbd>9</kbd> {tl('で分類、')}<kbd>Ctrl</kbd>+<kbd>Enter</kbd> {tl('で保存')}</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card">
            <span class="no">3</span>
            <h3>{tl('一覧で確認')}</h3>
            <div class="mini">
              <div class="mrow"><span class="cat" style="background:#D13438">{tl('指摘')}</span>{tl('8 行目')}</div>
              <div class="mrow done"><span class="cat" style="background:#0F6CBD">{tl('質問')}</span>{tl('15 行目')}<Icon name="check" size={14} /></div>
            </div>
            <p>{tl('クリックで該当箇所へ、✓ で対応済み')}</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card">
            <span class="no">4</span>
            <h3>{tl('書き出す')}</h3>
            <div class="mini mdtable">
              <div class="tr th"><span>{tl('分類')}</span><span>{tl('コメント')}</span><span>{tl('対応')}</span></div>
              <div class="tr"><span>{tl('指摘')}</span><span>{tl('推奨と必須…')}</span><span>{tl('追記済')}</span></div>
              <div class="tr"><span>{tl('質問')}</span><span>{tl('上限を上げ…')}</span><span></span></div>
            </div>
            <p>{tl('表にして保存（').slice(0, -1)}<span class="nw">{tl('表にして保存（').slice(-1)}<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>）</span></p>
          </div>
        </div>
        <div class="tips">
          <div class="tip card"><Icon name="save" size={20} /><div><span class="ttl">{tl('自動で保存')}</span><span>{tl('同じファイルを開くと復元（この PC の中だけ）')}</span></div></div>
          <div class="tip card"><Icon name="user" size={20} /><div><span class="ttl">{tl('記入者名')}</span><span>{tl('既定は Windows のログイン名')}</span></div></div>
          <div class="tip card"><Icon name="import" size={20} /><div><span class="ttl">{tl('過去の指摘を取り込む')}</span><span>{tl('書き出した md を一覧の')} <span class="ii"><Icon name="import" size={12} /></span> {tl('から読み戻す')}</span></div></div>
          <div class="tip card"><Icon name="check" size={20} /><div><span class="ttl">{tl('まとめて操作')}</span><span><kbd>Ctrl</kbd>・<kbd>Shift</kbd>{tl('+クリックで選び、対応済み・書き出し・削除')}</span></div></div>
          <div class="tip card"><Icon name="table" size={20} /><div><span class="ttl">{tl('一覧表にまとめる')}</span><span>{tl('全文書の指摘を一覧の')} <span class="ii"><Icon name="table" size={12} /></span> {tl('から表にし CSV に出力')}</span></div></div>
          <div class="tip card"><Icon name="notation" size={20} /><div><span class="ttl">{tl('表記チェック')}</span><span>{tl('表記ゆれ・文体・長い文・リンク切れを見つけてコメントに')}</span></div></div>
          <div class="tip card"><Icon name="tag" size={20} /><div><span class="ttl">{tl('分類は自由に')}</span><span>{tl('名前と色は設定で変えられる')}</span></div></div>
        </div>
      {:else if cur === 'gitlab'}
        <p class="lead">{tl('社内 GitLab のファイルを clone せずに比較（')}<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>）</p>
        <div class="flow">
          <div class="fstep card small-step">
            <span class="no">1</span>
            <span class="big"><Icon name="settings" size={24} /></span>
            <h3>{tl('接続設定')}</h3>
            <p>{tl('URL と、トークン（')}<code>read_api</code>{tl('・')}<code>read_repository</code>{tl('）か ID・パスワード')}</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card small-step">
            <span class="no">2</span>
            <span class="big"><Icon name="shield" size={24} /></span>
            <h3>{tl('通信を許可')}</h3>
            <p>{tl('最初だけ確認、許可中は下に「GitLab のみ許可中」')}</p>
          </div>
          <span class="arrow" aria-hidden="true"><Icon name="chevronRight" size={22} /></span>
          <div class="fstep card small-step">
            <span class="no">3</span>
            <span class="big"><Icon name="folderOpen" size={24} /></span>
            <h3>{tl('プロジェクトを開く')}</h3>
            <p>{tl('［一覧］から選んで［開く］')}</p>
          </div>
        </div>

        <h3 class="sub">{tl('読み込むと、こう表示されます（サンプル）')}</h3>
        <div class="glshots">
          <figure class="shot card fshot">
            <figcaption><Icon name="compare" size={16} /><span class="ttl">{tl('ファイル比較')}</span><span class="muted">{tl('ファイル → コミットを 2 つ →［比較］')}</span></figcaption>
            <div class="scr">
              <div class="stree">
                <div class="mrow"><Icon name="folderOpen" size={14} class="ic-folder" />docs</div>
                <div class="mrow in sel"><Icon name="fileMd" size={14} />{tl('製品仕様書.md')}</div>
                <div class="mrow in"><Icon name="fileMd" size={14} />{tl('運用手順.md')}</div>
                <div class="mrow"><Icon name="fileMd" size={14} />README.md</div>
              </div>
              <div class="sgraph">
                {#each sampleRows as r, i}
                  <div class="grow" class:touch={sampleTouch.has(SAMPLE_COMMITS[i].id)}>
                    <span class="lr">{SAMPLE_COMMITS[i].id === sampleLeft ? tl('左') : SAMPLE_COMMITS[i].id === sampleRight ? tl('右') : ''}</span>
                    <GraphCell row={r} width={sampleGraph.maxWidth} h={22} mark={sampleTouch.has(SAMPLE_COMMITS[i].id)} />
                    {#each SAMPLE_HEADS[SAMPLE_COMMITS[i].id] ?? [] as b}<span class="brl" style="--c:{graphColor(labelColor(sampleGraph, i, b))}">{b}</span>{/each}
                    <span class="gt">{SAMPLE_COMMITS[i].title}</span>
                  </div>
                {/each}
              </div>
            </div>
            <p class="cap">{tl('新しい順に表示、● は選択中のファイルを変更したコミット')}</p>
          </figure>
          <!-- MR は［コミットメッセージ］の列まで読めるよう、横いっぱいに -->
          <figure class="shot card fshot">
            <figcaption><Icon name="merge" size={16} /><span class="ttl">{tl('マージリクエスト')}</span><span class="muted">{tl('選ぶ → 変更ファイルをクリックでプレビュー')}</span></figcaption>
            <div class="scr">
              <div class="stree">
                {#each SAMPLE_MRS as m, i}
                  <div class="mrrow" class:sel={i === 0}>!{m.iid} {m.title}<span class="muted">{m.sourceBranch} → {m.targetBranch}</span><span class="muted mrwho"><Icon name="user" size={12} />{tl('{name} @{username}・作成 {created}・更新 {updated}', { name: m.author.name, username: m.author.username, created: m.createdAt?.slice(5, 10).replace('-', '/') ?? '', updated: m.updatedAt.slice(5, 10).replace('-', '/') })}</span></div>
                {/each}
              </div>
              <div class="schanges">
                <div class="slink">!{SAMPLE_MR_DETAIL.mr.iid} {SAMPLE_MR_DETAIL.mr.title}<Icon name="external" size={12} /></div>
                <div class="scount muted">{tl('全 {length} 件', { length: SAMPLE_MR_DETAIL.changes.length })}</div>
                <!-- ファイル名のすぐ横に［コミットメッセージ］の列（アプリの一覧と同じ） -->
                <div class="mrow shead"><span class="sno"></span><span class="skind"></span><span class="sico"></span><span class="sname">{tl('ファイル')}</span><span class="snote">{tl('コミットメッセージ')}</span></div>
                {#each SAMPLE_MR_DETAIL.changes as ch, i}
                  {@const c = sampleMrNotes().get(ch.deletedFile ? ch.oldPath : ch.newPath)}
                  <div class="mrow"><span class="sno">{i + 1}</span><span class="skind s-{changeKind(ch)}">{changeKindLabel(changeKind(ch))}</span><Icon name={ch.newPath.endsWith('.md') ? 'fileMd' : 'file'} size={14} /><span class="sname">{changeLabel(ch)}</span><span class="snote">{#if c}<span class="sdot" class:on={i < 2}></span>{/if}{c ? noteText(c) : ''}</span></div>
                {/each}
              </div>
            </div>
            <p class="cap">{tl('1 クリックで下にプレビュー（↑↓で次へ）、ダブルクリックで「マージ先 ⇔ 変更後」を比較')}</p>
            <p class="cap">{tl('件名の左の緑の丸：左右の件名を先読み済み')}</p>
          </figure>
          <figure class="shot card fshot">
            <figcaption><Icon name="folderCompare" size={16} /><span class="ttl">{tl('フォルダ比較')}</span><span class="muted">{tl('コミットを 2 つ選んで［フォルダ比較］')}</span></figcaption>
            <div class="scr">
              <div class="schanges">
                <div class="mrow"><Icon name="chevronDown" size={12} /><StatusMark status="leftOnly" dir size={16} />{tl('廃止')}<span class="kind fst k-削除">{tl('左のみ')}</span><span class="kind fst">{tl('2 ファイル')}</span></div>
                <div class="mrow"><StatusMark status="leftOnly" size={16} />{tl('旧資料.md')}<span class="kind fst k-削除">{tl('左のみ')}</span></div>
                <div class="mrow"><StatusMark status="rightOnly" size={16} />{tl('追加資料.md')}<span class="kind fst k-追加">{tl('右のみ')}</span></div>
                <div class="mrow"><StatusMark status="different" size={16} />{tl('要件定義書.md')}<span class="kind fst k-変更">{tl('差異あり')}</span></div>
                <div class="mrow"><StatusMark status="identical" dir size={16} />{tl('画像')}<span class="kind fst">{tl('フォルダ内はすべて同一')}</span></div>
              </div>
            </div>
            <p class="cap">{tl('ダブルクリックで開閉、ツール バーの目のアイコン［表示］で出す項目を選ぶ')}</p>
          </figure>
          <figure class="shot card fshot">
            <figcaption><Icon name="swap" size={16} /><span class="ttl">{tl('左右個別指定')}</span><span class="muted">{tl('左右それぞれ ブランチ → ファイル（またはフォルダ）→ コミット')}</span></figcaption>
            <div class="scr">
              {#each [[tl('左'), 'main', tl('docs/仕様.md'), 'a1b2c3d4'], [tl('右'), 'feature/x', tl('docs/新仕様.md'), 'd4e5f6a7']] as [lr, ref, file, sha]}
                <div class="schanges">
                  <div class="mrow"><span class="lrb">{lr}</span></div>
                  <div class="mrow"><span class="flab">{tl('ブランチ')}</span><Icon name="branch" size={14} />{ref}<span class="kind fst">{lr === tl('左') ? tl('右へ →') : tl('← 左へ')}</span></div>
                  <div class="mrow"><span class="flab">{tl('ファイル')}</span><Icon name="fileMd" size={14} />{file}<span class="kind fst">{lr === tl('左') ? tl('右へ →') : tl('← 左へ')}</span></div>
                  <div class="mrow"><span class="flab">{tl('基準')}</span><Icon name="branch" size={14} />main</div>
                  <div class="mrow"><span class="flab">{tl('コミット')}</span><span class="rd"></span><code>{sha}</code></div>
                </div>
              {/each}
            </div>
            <p class="cap">{tl('［右へ］［左へ］で反対側にコピー、［基準］に入っていないコミットだけが並ぶ')}</p>
          </figure>
          <figure class="shot card fshot">
            <figcaption><Icon name="branch" size={16} /><span class="ttl">{tl('通信を減らすしくみ')}</span><span class="muted">{tl('フォルダ比較')}</span></figcaption>
            <div class="scr">
              <div class="schanges">
                <div class="mrow"><Icon name="folder" size={14} class="ic-folder" />{tl('ファイル名と ID の一覧')}<span class="kind fst k-変更">{tl('受け取る')}</span></div>
                <div class="mrow done"><Icon name="folder" size={14} class="ic-folder" />{tl('ファイルの中身')}<span class="kind fst">{tl('受け取らない')}</span></div>
                <div class="mrow done"><Icon name="folder" size={14} class="ic-folder" />{tl('過去の履歴')}<span class="kind fst">{tl('受け取らない')}</span></div>
              </div>
            </div>
            <p class="cap">{tl('ID が同じなら同じファイル、Git が無ければ変わったフォルダだけ読む')}</p>
          </figure>
        </div>
        <div class="tips">
          <div class="tip card"><Icon name="lock" size={20} /><div><span class="ttl">{tl('読み取り専用')}</span><span>{tl('GitLab のファイルは書き換えない')}</span></div></div>
          <div class="tip card"><Icon name="shield" size={20} /><div><span class="ttl">{tl('送るのは最小限')}</span><span>{tl('パス・ハッシュ・認証情報だけ、資料の内容は送らない')}</span></div></div>
          <div class="tip card"><Icon name="columns" size={20} /><div><span class="ttl">{tl('欄・列の幅を変える')}</span><span>{tl('境目や見出しの右端をドラッグ、ダブルクリックで戻す')}</span></div></div>
          <div class="tip card"><Icon name="filter" size={20} /><div><span class="ttl">{tl('履歴を絞り込む')}</span><span>{tl('2 行目の欄で日時・作成者・内容、通信しない')}</span></div></div>
          <div class="tip card"><Icon name="pin" size={20} /><div><span class="ttl">{tl('今のブランチを左端に')}</span><span>{tl('流れの一番左の線を、今のブランチにする')}</span></div></div>
          <div class="tip card"><Icon name="refresh" size={20} /><div><span class="ttl">{tl('［更新］で取り直す')}</span><span>{tl('新しいコミットを読む、自動では取り直さない')}</span></div></div>
          <div class="tip card"><Icon name="folderOpen" size={20} /><div><span class="ttl">{tl('プロジェクトを一覧から')}</span><span>{tl('参加中のものを名前で絞って選ぶ')}</span></div></div>
          <div class="tip card">
            <Icon name="eye" size={20} />
            <div>
              <span class="ttl">{tl('サンプル画面で試す')}</span>
              <span>{tl('接続しなくても画面を試せる（通信しない）')}</span>
              <button class="btn small" onclick={() => { app.overlay = 'none'; app.openGitLabSample('file'); }}><Icon name="branch" size={16} />{tl('サンプルを開く')}</button>
            </div>
          </div>
        </div>
      {:else if cur === 'keys'}
        <p class="muted">{tl('差分の移動・コピーは WinMerge と同じキー')}</p>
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
          {#each faqCols as col}
          <div class="fcol">
          {#each col as g}
            <section class="fgroup card">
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
          {/each}
        </div>
        <p class="muted small">{tl('質問をクリックで答えが開く')}</p>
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
    background: var(--overlay);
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
  /* 絵＋短い箇条書き（文章で長く説明しない） */
  .lgrow {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .pts {
    margin: 0;
    padding-left: 18px;
    font-size: 13px;
    line-height: 1.7;
  }
  .pts li::marker {
    color: var(--fg3);
  }
  /* 見出し代わりの短いラベル（太字は見出しだけ） */
  .ttl {
    font-weight: 600;
    color: var(--fg1);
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
  .m3demo {
    display: flex;
    gap: 4px;
    margin: 4px 0 8px;
    font-size: 12px;
  }
  .m3c {
    flex: 1;
    padding: 4px 0;
    border-radius: 4px;
    text-align: center;
    font-weight: 600;
    color: #fff;
    background: var(--c);
  }
  .m3k {
    display: inline-block;
    margin-right: 2px;
    padding: 0 4px;
    border-radius: var(--radius-m);
    background: color-mix(in srgb, var(--c) 16%, transparent);
    color: var(--c);
    font-weight: 600;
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
  .csample {
    font-family: var(--code-font);
    font-size: 12.5px;
    line-height: 1.6;
    padding: 6px 10px;
    border: 1px solid var(--stroke2);
    border-radius: 6px;
    background: var(--bg1);
    margin-bottom: 6px;
  }
  .s-kw {
    color: var(--syn-keyword);
  }
  .s-cm {
    color: var(--syn-comment);
    font-style: italic;
  }
  .s-st {
    color: var(--syn-string);
  }
  .nsample {
    padding: 6px 10px;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-m);
    background: var(--bg1);
  }
  /* キーと説明を 2 列に流す。説明の幅を広く取り、細かく折り返さない */
  .keys {
    columns: 2 420px;
    column-gap: 28px;
  }
  .keys table {
    border-collapse: collapse;
    width: 100%;
    margin-bottom: 12px;
  }
  .keys tr {
    break-inside: avoid;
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
    width: 1%;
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
    border-radius: var(--radius-m);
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
  /* 列をそろえるため、表全体を 1 つの格子にする（行は display: contents） */
  .mdtable {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr) max-content;
  }
  .mdtable .tr {
    display: contents;
  }
  .mdtable .tr > span {
    padding: 2px 6px;
    border-bottom: 1px solid var(--stroke2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mdtable .th > span {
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
  /* 文の中のアイコン（行を分けない） */
  .ii {
    display: inline-block;
    vertical-align: -1px;
    margin: 0 2px;
  }
  .nw {
    white-space: nowrap;
  }
  /* ---- GitLab のサンプル画面 */
  .glshots {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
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
  .shot figcaption .ttl {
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
  .mrow.lv2 {
    padding-left: 18px;
  }
  .lrb {
    padding: 0 6px;
    border-radius: 4px;
    background: var(--brand-bg2);
    color: var(--brand-fg);
    font-size: 12px;
  }
  .flab {
    flex: none;
    width: 52px;
    color: var(--fg3);
    font-size: 11px;
  }
  .rd {
    flex: none;
    width: 12px;
    height: 12px;
    border: 4px solid var(--brand);
    border-radius: 50%;
    box-sizing: border-box;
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
    font-weight: 600;
    color: var(--fg1);
    background: color-mix(in srgb, var(--c) 28%, var(--bg1));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 70%, transparent);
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
  .sname {
    flex: 0 0 38%;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .snote {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 11px;
    color: var(--fg3);
  }
  .sico {
    flex: none;
    width: 14px;
  }
  .shead {
    font-size: 11px;
    color: var(--fg3);
  }
  /* コミットメッセージの先読み：緑は済み、灰色はまだ（アプリの一覧と同じ） */
  .sdot {
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 4px;
    border-radius: 50%;
    vertical-align: 1px;
    background: var(--stroke2);
  }
  .sdot.on {
    background: var(--success);
  }
  .shead .snote {
    color: var(--fg3);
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
  /* MR のタイトル（押すと GitLab の画面。実際の画面と同じ見た目） */
  .slink {
    display: flex;
    align-items: center;
    gap: 4px;
    font-weight: 600;
    color: var(--brand-fg, var(--accent));
  }
  /* MR の状態は文字の色で見分ける（実際の画面と同じ） */
  .skind {
    min-width: 5.5em;
    font-size: 11px;
    color: var(--fg2);
  }
  .s-追加 {
    color: var(--success);
  }
  .s-削除 {
    color: var(--danger);
  }
  .s-名前変更 {
    color: var(--renamed);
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
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
    align-items: start;
  }
  .fcol {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .fgroup {
    padding: 14px 16px;
    border-top: 4px solid var(--brand);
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
    font-size: 13.5px;
  }
  .qa p {
    margin: 6px 0 0;
    font-size: 13px;
    line-height: 1.65;
    color: var(--fg2);
  }

</style>
