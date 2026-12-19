<script lang="ts">
  /**
   * 画面ツアー：実際の画面の部品を順番に枠で示して説明する。
   * 比較・プレビュー・GitLab 画面を開いていなくても、ツアー用のサンプル資料（メモリ上だけ）や
   * GitLab 画面を自動で開いて、必ず実際の部品を示して説明する（ツアーを終えると閉じて元の画面へ戻る）。
   * アニメーションは位置の移動だけ（CPU 負荷が小さい）。
   */
  import { untrack } from 'svelte';
  import { app, type TourNeed } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  type Need = TourNeed;
  interface Step {
    sel: string;
    /** この説明のあいだ開いておくパネル（狭いときは重ねて出す） */
    pane?: 'left' | 'right';
    title: string;
    text: string;
    need?: Need;
    /** ここから始まる章（見たい章へ飛べる） */
    ch?: string;
  }

  // 初めての人が読み切れるよう、1 つの説明は 1〜2 行に収める（詳しくは「使い方」へ）
  const steps: Step[] = $derived([
    { ch: tl('開く'), sel: '[data-tour="open"]', title: tl('ファイルを開く'), text: tl('比較・プレビュー・フォルダ比較・GitLab はここから。ドラッグ＆ドロップでも開けます。') },
    { sel: '[data-tour="tree"]', pane: 'left', title: tl('フォルダツリー'), text: tl('ダブルクリックでプレビュー。右クリックの「左側として選択」と「比較」で 2 つを比べます。') },
    { sel: '[data-tour="tree-filter"]', pane: 'left', title: tl('ファイルの絞り込み'), text: tl('拡張子や「仕様*.md」のような名前で絞り込めます。GitLab・フォルダ比較の一覧も同じです。') },
    { sel: '[data-tour="search"]', pane: 'left', title: tl('フォルダの中を検索'), text: tl('Ctrl+Shift+F でフォルダの md を文字で探します。押すとその場所が開きます。') },
    { ch: tl('比べる'), sel: '[data-tour="tabs"]', title: tl('タブ'), text: tl('ドラッグで並べ替えられます。右クリックで左右へ移動・閉じるもできます。'), need: 'compare' },
    { sel: '[data-tour="bottompane"]', title: tl('下のプレビュー差分'), text: tl('見た目のままの差分を下に表示します。Ctrl+J で開いたり閉じたりできます。'), need: 'compare' },
    { sel: '[data-tour="diffpane"]', title: tl('プレビュー差分'), text: tl('並列・見え消し・新のみを切替。左右の境目をドラッグで幅を変更。Ctrl+ホイールで図も拡大、図のクリックで大きく。'), need: 'compare' },
    { sel: '[data-tour="nav"]', title: tl('差分へ移動'), text: tl('Alt+↓ で次、Alt+↑ で前の差分へ移動します。'), need: 'compare' },
    { sel: '[data-tour="bookmark"]', title: tl('ブックマーク'), text: tl('行番号の左をクリックするか Ctrl+F2 で、気になる行に印を付けます。F2 で次の印へ移動します。'), need: 'compare' },
    { sel: '[data-tour="popup"]', title: tl('ポップアップ'), text: tl('プレビュー差分を別ウィンドウに出します。閉じると下に戻ります。'), need: 'compare' },
    { sel: '.cmdbar [data-tour="views"]', title: tl('表示の切り替え'), text: tl('プレビュー・ソース・分割を Ctrl+1/2/3 で切替。分割はスクロールが連動し、境目のドラッグで幅を変更。'), need: 'preview' },
    { sel: '[data-tour="pv-tools"]', title: tl('本文の幅と目次'), text: tl('広い画面では［横いっぱい］で本文の幅を切り替え。［目次］で見出しへ移動します。'), need: 'preview' },
    { sel: '[data-tour="patch"]', title: tl('差分を patch で出力'), text: tl('左から右への差分を git diff と同じ形で保存。▾ で β の機能を切り替えます。'), need: 'compare' },
    { sel: '[data-tour="merge3"]', title: tl('3 者比較'), text: tl('元・自分・相手を並べ、誰が何を変えたかを色で示します。衝突は使う側を選んで保存。'), need: 'merge3' },
    { ch: tl('コメント'), sel: '[data-tour="comment"]', title: tl('コメントを追加'), text: tl('本文を右クリック →「コメントを追加」でも書けます。'), need: 'compare' },
    { sel: '[data-tour="comments"]', pane: 'right', title: tl('コメント一覧'), text: tl('ダブルクリックで対応を記入、Ctrl・Shift+クリックで複数選んでまとめて操作。'), need: 'compare' },
    { sel: '[data-tour="comment-import"]', pane: 'right', title: tl('過去の指摘を取り込む'), text: tl('書き出した md を読み戻して、前回の指摘を旧か新に付けます。直っていたら対応済みにします。'), need: 'compare' },
    { sel: '[data-tour="notation"]', pane: 'right', title: tl('表記チェック'), text: tl('表記ゆれ・文体・長い文・リンク切れを見つけます。押すとその文字へ、まとめてコメントにも。'), need: 'compare' },
    { sel: '[data-tour="notation-dict-btn"]', pane: 'right', title: tl('表記の辞書'), text: tl('［辞書］で一覧を見て、その場で追加・修正。本文の文字を選んで右クリックでも追加できます。'), need: 'compare' },
    { sel: '[data-tour="review-table"]', title: tl('レビュー結果の一覧表'), text: tl('すべての文書のコメントを 1 つの表に。絞り込んで CSV に出力、ダブルクリックで文書へ。'), need: 'reviews' },
    { ch: 'GitLab', sel: '[data-tour="gitlab-projlist"]', title: tl('GitLab：プロジェクトを選ぶ'), text: tl('［一覧］を押すと、参加しているプロジェクトから選べます。'), need: 'gitlab-file' },
    { sel: '[data-tour="gitlab-file-area"]', title: tl('GitLab：ファイル比較'), text: tl('Ctrl+Shift+G で開き、ファイルとコミットを選んで［比較］。新しいコミットは［更新］で取得。'), need: 'gitlab-file' },
    { sel: '[data-tour="gitlab-history"]', title: tl('GitLab：履歴とブランチの流れ'), text: tl('● は選択中のファイルの変更。履歴は自分のブランチの分だけ、［このブランチのみ］を外すと全部。'), need: 'gitlab-file' },
    { sel: '[data-tour="gitlab-free-area"]', title: tl('GitLab：左右個別指定'), text: tl('左右それぞれ ブランチ → ファイル → コミットを選択。［右へ］［左へ］で反対側にコピー。'), need: 'gitlab-free' },
    { sel: '[data-tour="gitlab-free-own"]', title: tl('GitLab：自分の変更だけを見る'), text: tl('［基準］のブランチに無いコミットだけが並びます。迷ったら［基準］横の「？」で使い分けを見られます。'), need: 'gitlab-free' },
    { sel: '[data-tour="gitlab-mr-area"]', title: tl('GitLab：マージリクエスト'), text: tl('1 クリックで下にプレビュー。ダブルクリックか Enter で比較を開く。'), need: 'gitlab-mr' },
    { sel: '[data-tour="gitlab-mr-prefetch"]', title: tl('GitLab：MR の先読み'), text: tl('先読みがオンのとき、ファイル名の左に●。緑は済みですぐ開け、灰色はまだ。選んだファイルが最優先。'), need: 'gitlab-mr' },
    { sel: '[data-tour="gitlab-mr-sort"]', title: tl('GitLab：並べ替え'), text: tl('見出しを押すとその列で並べ替え、もう一度で逆の順。番号は並べ替えても変わりません。'), need: 'gitlab-mr' },
    { sel: '[data-tour="gitlab-mr-commit"]', title: tl('GitLab：コミットメッセージ'), text: tl('［コミットメッセージ］の列に最後のコミット。差分の上とカーソル行にも。左の丸が緑なら先読み済み。'), need: 'gitlab-mr' },
    { sel: '[data-tour="gitlab-mr-preview"]', title: tl('GitLab：MR のプレビュー'), text: tl('見た目とコードを右上で切替。［差分のみ］を外すと全体、［GitLens］で件名の出し方。Alt+↓ で次の差分。'), need: 'gitlab-mr' },
    { sel: '[data-tour="gitlab-mr-comments"]', title: tl('GitLab：MR のコメント'), text: tl('件数は一覧に出ます。押すと読み取り、比較の行に付けます。GitLab へは送りません。'), need: 'gitlab-mr' },
    { sel: '[data-tour="gitlab-mr-comment-list"]', title: tl('GitLab：コメントを並べて読む'), text: tl('未解決やファイルで絞り込み。ファイル名を押すと比較のその行へ。CSV にも出力。'), need: 'gitlab-mr-notes' },
    { sel: '[data-tour="folder-compare"]', title: tl('GitLab：フォルダ比較'), text: tl('フォルダはダブルクリックで開閉。ツール バーの目のアイコン［表示］で、出す項目を選択。'), need: 'gitlab-folder' },
    { sel: '[data-tour="status"]', title: tl('進み具合と中止'), text: tl('時間のかかる読み込みは、中央のウィンドウとここに進み具合と［中止］が出ます。') },
    { ch: tl('設定'), sel: '[data-tour="editmode"]', title: tl('閲覧専用と編集モード'), text: tl('［閲覧専用］を押すと編集モードになり、差分のコピーや保存ができます。') },
    { sel: '[data-tour="settings"]', title: tl('設定'), text: tl('名前・文字の大きさ・言語・追加した文字の下線などを変えます。GitLab の同時要求数とデータの削除もここ。') },
    { sel: '[data-tour="help"]', title: tl('使い方'), text: tl('困ったときは F1 またはこのボタンで、図入りの使い方を開けます。') },
  ]);

  let rect = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  /** サンプル資料（または GitLab 画面）をツアーのために開いて表示しているか */
  let sample = $state<Need | null>(null);
  const step = $derived(steps[app.tourStep]);
  /** 章と、始まりの番号 */
  const chapters = $derived(steps.flatMap((s, i) => (s.ch ? [{ name: s.ch, from: i }] : [])));
  const chapter = $derived(chapters.findLast((c) => c.from <= app.tourStep));
  let seq = 0;

  $effect(() => {
    const i = app.tourStep;
    if (i < 0) return;
    const my = ++seq;
    untrack(() => {
      // 部品のある画面を用意する（開いていなければサンプル資料・GitLab 画面を開く）
      const need = steps[i].need;
      sample = app.tourPrepare(need) && need ? need : null;
      // プレビュー差分ペインの説明では、閉じていれば開いて見せる
      const t = app.active;
      if (steps[i].sel.includes('diffpane') && t?.kind === 'compare' && t.view === 'text' && t.left && t.right) app.toggleDiffPane(t);
    });
    // 画面の切り替え直後は部品がまだないので、表示されるまで少し待つ
    let tries = 0;
    const pane = steps[i].pane;
    untrack(() => !pane && (app.peek = null));
    // 右の欄：表記チェックの手順だけ表記チェックを、ほかはコメント一覧を見せる
    if (pane === 'right') untrack(() => (app.rightView = steps[i].sel.includes('notation') ? 'notation' : 'comments'));
    // 左の欄：検索の手順だけ検索を（結果が無ければサンプルの結果を）、ほかはフォルダツリーを見せる
    if (pane === 'left')
      untrack(() => {
        const search = steps[i].sel.includes('search');
        app.leftView = search ? 'search' : 'tree';
        if (search && !app.search.result) app.showSearchDemo();
      });
    const find = () => {
      if (my !== seq || app.tourStep !== i) return;
      if (pane) app.setPane(pane, true);
      const el = document.querySelector(steps[i].sel) as HTMLElement | null;
      const r = el?.getBoundingClientRect();
      if (!el || !r || r.width === 0) {
        if (++tries < 40) return void setTimeout(find, 50);
        rect = null;
        return;
      }
      const n = { x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 };
      if (!rect || rect.x !== n.x || rect.y !== n.y || rect.w !== n.w || rect.h !== n.h) rect = n;
      // 画面を開いた直後は配置が変わることがある（接続設定欄が開くなど）ので、表示中は位置を追従する
      setTimeout(find, 300);
    };
    requestAnimationFrame(find);
  });

  function go(d: number) {
    const n = app.tourStep + d;
    if (n < 0) return;
    if (n >= steps.length) return finish();
    app.tourStep = n;
  }
  function finish() {
    app.tourStep = -1;
    sample = null;
    app.tourCleanup();
    if (!app.settings.helpSeen) app.update('helpSeen', true);
  }
  function onKey(e: KeyboardEvent) {
    if (app.tourStep < 0) return;
    if (e.key === 'Escape') finish();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  const cardPos = $derived.by(() => {
    const W = 320;
    if (!rect) return `left:calc(50% - ${W / 2}px);top:30%`;
    const below = rect.y + rect.h + 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.w > vw * 0.6 && rect.h > vh * 0.4) {
      // 画面のほとんどを示すとき（GitLab 画面）は、枠の中の左下に置く
      return `left:${Math.max(12, rect.x + 16)}px;top:${Math.max(12, rect.y + rect.h - 190)}px`;
    }
    let x = Math.min(Math.max(12, rect.x), vw - W - 12);
    if (rect.w > vw * 0.5 || rect.h > vh * 0.5) {
      // 大きな領域（ツリー・コメント一覧）は横に出す
      x = rect.x + rect.w + 12 + W < vw ? rect.x + rect.w + 12 : Math.max(12, rect.x - W - 12);
      return `left:${x}px;top:${Math.max(12, Math.min(rect.y + 40, vh - 260))}px`;
    }
    return below + 220 < vh ? `left:${x}px;top:${below}px` : `left:${x}px;top:${Math.max(12, rect.y - 230)}px`;
  });
</script>

<svelte:window onkeydowncapture={onKey} />

{#if app.tourStep >= 0 && step}
  <div class="tour" role="dialog" aria-modal="true" aria-label={tl('画面ツアー')}>
    {#if rect}
      <div class="hole" style="left:{rect.x}px;top:{rect.y}px;width:{rect.w}px;height:{rect.h}px"></div>
    {:else}
      <div class="shade"></div>
    {/if}
    <div class="callout card" style={cardPos}>
      <div class="hd">
        <Icon name="sparkle" size={16} />
        <strong>{step.title}</strong>
        <span class="muted">{app.tourStep + 1} / {steps.length}</span>
      </div>
      <p>{step.text}</p>
      <div class="chs" role="group" aria-label={tl('章')}>
        {#each chapters as c}
          <button class="ch" class:on={c === chapter} aria-pressed={c === chapter} onclick={() => (app.tourStep = c.from)}>{c.name}</button>
        {/each}
      </div>
      {#if sample}<p class="muted small note">{sample.startsWith('gitlab') ? tl('※ サンプル画面です（GitLab とは通信しません）') : tl('※ サンプル資料で表示中（終了すると閉じます）')}</p>{/if}
      <div class="ft">
        <button class="btn subtle small" onclick={finish}>{tl('終了')}</button>
        <span class="sp"></span>
        <button class="btn small" disabled={app.tourStep === 0} onclick={() => go(-1)}>{tl('戻る')}</button>
        <button class="btn primary small" onclick={() => go(1)}>{app.tourStep === steps.length - 1 ? tl('完了') : tl('次へ')}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .tour {
    position: fixed;
    inset: 0;
    z-index: 950;
  }
  .hole {
    position: fixed;
    border-radius: 8px;
    box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.45);
    outline: 3px solid #f2610c;
    transition: all 0.2s var(--ease);
    pointer-events: none;
  }
  .shade {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.45);
  }
  .callout {
    position: fixed;
    width: 320px;
    padding: 12px 14px 10px;
    box-shadow: var(--shadow28);
    border-radius: var(--radius-xl);
    transition: left 0.2s var(--ease), top 0.2s var(--ease);
  }
  .hd {
    display: flex;
    align-items: center;
    gap: 6px;
    color: #f2610c;
  }
  .hd strong {
    color: var(--fg1);
    font-size: 15px;
    flex: 1;
  }
  p {
    margin: 6px 0 8px;
    line-height: 1.6;
  }
  .note {
    margin-top: -4px;
  }
  .small {
    font-size: 12px;
  }
  /* 章：押すと、その章の最初へ飛ぶ */
  .chs {
    display: flex;
    gap: 4px;
    margin-bottom: 10px;
  }
  .ch {
    flex: 1;
    padding: 2px 0;
    border: 0;
    border-radius: var(--radius-m);
    background: var(--bg4);
    color: var(--fg2);
    font-size: 12px;
    white-space: nowrap;
  }
  .ch:hover {
    background: var(--bg-pressed);
  }
  .ch.on {
    background: var(--brand-bg2);
    color: var(--brand-fg);
    font-weight: 600;
  }
  .ft {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .sp {
    flex: 1;
  }
  @media (prefers-reduced-motion: reduce) {
    .hole,
    .callout {
      transition: none;
    }
  }
</style>
