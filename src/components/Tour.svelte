<script lang="ts">
  /**
   * 画面ツアー：実際の画面の部品を順番に枠で示して説明する。
   * 比較・プレビュー・GitLab 画面を開いていなくても、ツアー用のサンプル資料（メモリ上だけ）や
   * GitLab 画面を自動で開いて、必ず実際の部品を示して説明する（ツアーを終えると閉じて元の画面へ戻る）。
   * アニメーションは位置の移動だけ（CPU 負荷が小さい）。
   */
  import { untrack } from 'svelte';
  import { app } from '../lib/state/app.svelte';
  import Icon from './Icon.svelte';

  type Need = 'compare' | 'preview' | 'gitlab';
  interface Step {
    sel: string;
    title: string;
    text: string;
    need?: Need;
  }

  const steps: Step[] = [
    { sel: '[data-tour="open"]', title: 'ファイルを開く', text: 'ここから、ファイルをプレビューで開く・2 つのファイルを比較・フォルダーを比較・GitLab から開くことができます。ファイルをウィンドウへドラッグ＆ドロップしても開けます。' },
    { sel: '[data-tour="tree"]', title: 'フォルダーツリー', text: '資料のフォルダーを表示します。ダブルクリックでプレビュー、右クリックで「左側として選択」→ 別ファイルで「比較」ができます（WinMerge と同じ）。' },
    { sel: '[data-tour="tree-filter"]', title: 'ファイルの絞り込み', text: '表示するファイルを、拡張子（Markdown のみ／すべて／「md, txt, csv」のように指定）と名前で絞り込みます。名前は一部だけでよく、* と ? も使えます（例: 仕様*.md）。GitLab 画面のフォルダーツリー・変更ファイルの一覧でも同じように絞り込めます。フォルダー比較の一覧も拡張子と名前で絞り込めます。' },
    { sel: '[data-tour="bottompane"]', title: 'プレビュー差分ペイン（下に表示）', text: '比較では、上にテキスト比較（WinMerge 形式）が常に表示されます。このボタン（Ctrl+J）で、下のプレビュー差分ペインを開いたり閉じたりします。左のボタンはフォルダーツリー、右のボタンはコメント一覧の表示切替です。', need: 'compare' },
    { sel: '[data-tour="diffpane"]', title: 'プレビュー差分の表示方法', text: 'ペインの見出しで「並列／見え消し」「差分箇所のみ」「スクロールを連動」を切り替えます。上下の境目をドラッグすると高さを、左右の境目をドラッグすると旧版・新版の幅を変えられます（上のテキスト比較と下のプレビューで別々に調整でき、ダブルクリックで半分ずつに戻ります）。テキスト側をスクロールすると、この中も対応する箇所へ追従します。', need: 'compare' },
    { sel: '[data-tour="nav"]', title: '差分へ移動', text: '前後の変更箇所へ移動します。Alt+↓ で次、Alt+↑ で前の差分（WinMerge と同じキー）です。', need: 'compare' },
    { sel: '[data-tour="comment"]', title: 'コメントを追加', text: '本文を右クリック →「コメントを追加」でも追加できます。分類を選んで書き込みます。', need: 'compare' },
    { sel: '[data-tour="comments"]', title: 'コメント一覧', text: '付けたコメントがここに並びます。クリックで該当箇所へ移動、「Markdown で書き出し」でレビュー結果をファイルにできます。', need: 'compare' },
    { sel: '[data-tour="popup"]', title: 'ポップアッププレビュー', text: 'プレビューを別ウィンドウで開きます。2 画面で、片方に比較・片方にプレビューを表示できます。', need: 'compare' },
    { sel: '.cmdbar [data-tour="views"]', title: '表示の切り替え（プレビュー）', text: '1 つのファイルをプレビューで開いたときは、プレビュー・ソース・分割をここで切り替えます。Ctrl+1/2/3 でも切り替えられます。', need: 'preview' },
    { sel: '[data-tour="gitlab-project"]', title: 'GitLab の資料を比較', text: '［ファイル］→［GitLab から開く］（Ctrl+Shift+G）で、社内 GitLab のファイルの版どうしや、マージリクエストの変更を比較できます（clone 不要）。最初に［接続設定］で URL とアクセストークン（または ID とパスワード）を設定し、プロジェクトを開いてフォルダーツリーからファイルを選びます。初回の通信の前に承認ダイアログが出ます。', need: 'gitlab' },
    { sel: '[data-tour="settings"]', title: '設定', text: 'ユーザー名・コメント分類・編集モード・フォントとサイズ・右クリックメニューやスタートメニューへの追加、バージョン情報はここです。' },
    { sel: '[data-tour="help"]', title: '使い方', text: '困ったときはいつでも F1 またはこのボタンで使い方を開けます。' },
  ];

  let rect = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  /** サンプル資料（または GitLab 画面）をツアーのために開いて表示しているか */
  let sample = $state<Need | null>(null);
  const step = $derived(steps[app.tourStep]);
  let seq = 0;

  $effect(() => {
    const i = app.tourStep;
    if (i < 0) return;
    const my = ++seq;
    untrack(() => {
      // ツアー中はパネルを表示しておく
      if (!app.settings.showLeftPanel) app.settings.showLeftPanel = true;
      if (!app.settings.showRightPanel) app.settings.showRightPanel = true;
      // 部品のある画面を用意する（開いていなければサンプル資料・GitLab 画面を開く）
      const need = steps[i].need;
      sample = app.tourPrepare(need) && need ? need : null;
      // プレビュー差分ペインの説明では、閉じていれば開いて見せる
      const t = app.active;
      if (steps[i].sel.includes('diffpane') && t?.kind === 'compare' && t.view === 'text' && t.left && t.right) app.toggleDiffPane(t);
    });
    // 画面の切り替え直後は部品がまだないので、表示されるまで少し待つ
    let tries = 0;
    const find = () => {
      if (my !== seq || app.tourStep !== i) return;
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
    const W = 360;
    if (!rect) return `left:calc(50% - ${W / 2}px);top:30%`;
    const below = rect.y + rect.h + 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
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
  <div class="tour" role="dialog" aria-modal="true" aria-label="画面ツアー">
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
      {#if sample === 'gitlab'}<p class="muted small">※ 説明のため GitLab 画面を開いています（通信はしません）。ツアーを終えると閉じます。</p>
      {:else if sample}<p class="muted small">※ ツアー用のサンプル資料で表示しています（PC のファイルは開きません）。ツアーを終えると閉じて元の画面に戻ります。</p>{/if}
      <div class="ft">
        <button class="btn subtle small" onclick={finish}>終了</button>
        <span class="sp"></span>
        <button class="btn small" disabled={app.tourStep === 0} onclick={() => go(-1)}>戻る</button>
        <button class="btn primary small" onclick={() => go(1)}>{app.tourStep === steps.length - 1 ? '完了' : '次へ'}</button>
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
    width: 360px;
    padding: 14px 16px 10px;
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
    margin: 8px 0;
    line-height: 1.7;
  }
  .small {
    font-size: 12px;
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
