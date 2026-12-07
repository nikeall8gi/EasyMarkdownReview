<script lang="ts">
  /** 設定画面（ユーザー名・コメント分類・編集モード・フォント・比較・Mermaid・Windows 連携・セキュリティ・バージョン） */
  import { onMount } from 'svelte';
  import { api } from '../lib/api';
  import { app } from '../lib/state/app.svelte';
  import { DEFAULT_CATEGORIES, DEFAULT_FONTS, FONT_CHOICES, type Category } from '../lib/settings';
  import { MERMAID_VERSION, clearMermaidCache } from '../lib/mermaid/engine';
  import { blockedRequests } from '../lib/security/netguard';
  import type { AppInfo, IntegrationStatus, NetworkStatus } from '../lib/types';
  import Icon from './Icon.svelte';

  let { initialSection = 'general' }: { initialSection?: string } = $props();

  const sections = [
    { id: 'general', label: '一般', icon: 'user' },
    { id: 'categories', label: 'コメント分類', icon: 'tag' },
    { id: 'reviews', label: '過去の指摘', icon: 'import' },
    { id: 'display', label: '表示・フォント', icon: 'font' },
    { id: 'compare', label: '比較', icon: 'compare' },
    { id: 'mermaid', label: 'Mermaid 図', icon: 'diagram' },
    { id: 'windows', label: 'Windows 連携', icon: 'windows' },
    { id: 'security', label: 'セキュリティ', icon: 'shield' },
    { id: 'about', label: 'バージョン情報', icon: 'info' },
  ] as const;

  let current = $state<string>('general');
  let info = $state<AppInfo | null>(null);
  let integ = $state<IntegrationStatus | null>(null);
  let net = $state<NetworkStatus | null>(null);
  let busy = $state(false);
  let pinNote = $state('');
  let defaultUser = $state('');
  let content: HTMLDivElement;

  const s = app.settings;

  onMount(() => {
    current = initialSection;
    queueMicrotask(() => scrollTo(initialSection));
    api.appInfo().then((v) => (info = v)).catch(() => {});
    api.integrationStatus().then((v) => (integ = v)).catch(() => {});
    api.networkStatus().then((v) => (net = v)).catch(() => {});
    api.defaultUserName().then((v) => (defaultUser = v)).catch(() => {});
  });

  /** 分類のページを切り替える（1 ページに 1 分類だけを表示） */
  function scrollTo(id: string) {
    current = id;
    if (content) content.scrollTop = 0;
  }

  const save = () => app.saveSettingsSoon();

  async function pickReviewFolder() {
    const [d] = await api.pickPaths(true, false, 'レビュー md を保存・検索するフォルダーを選択');
    if (d) app.update('reviewFolder', d);
  }

  /** データの保存先をエクスプローラーで開く（settings.json を選んだ状態。まだ無ければフォルダー自体を選ぶ） */
  async function openDataDir() {
    const dir = info?.dataDir;
    if (!dir) return;
    try {
      await api.revealInExplorer(`${dir}\\settings.json`);
    } catch {
      await api.revealInExplorer(dir).catch((e) => app.toast(String(e), 'error'));
    }
  }

  /** エラーログのフォルダー、またはログファイルを開く */
  function openLog(target: 'folder' | 'file') {
    api.openLog(target).catch((e) => app.toast(String(e), 'error'));
  }

  // ---- コメント分類
  function addCategory() {
    const palette = ['#D13438', '#0F6CBD', '#107C10', '#CA5010', '#8764B8', '#038387', '#C239B3', '#986F0B'];
    s.categories.push({ id: `cat-${Date.now().toString(36)}`, name: '新しい分類', color: palette[s.categories.length % palette.length] });
    save();
  }
  function removeCategory(c: Category) {
    if (s.categories.length <= 1) return app.toast('分類は 1 つ以上必要です', 'warning');
    s.categories = s.categories.filter((x) => x.id !== c.id);
    save();
  }
  function moveCategory(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= s.categories.length) return;
    const list = [...s.categories];
    [list[i], list[j]] = [list[j], list[i]];
    s.categories = list;
    save();
  }

  // ---- Windows 連携
  async function run(fn: () => Promise<IntegrationStatus>) {
    busy = true;
    try {
      integ = await fn();
    } catch (e) {
      app.toast(String(e), 'error', 6000);
    } finally {
      busy = false;
    }
  }
  async function pin() {
    busy = true;
    try {
      const r = await api.pinTaskbar();
      pinNote =
        r === 'pinned'
          ? 'タスクバーにピン留めしました。'
          : 'Windows の制限で、自動ではピン留めできません。スタートメニューかタスクバーの「EasyMarkdownReview」を右クリック →「タスクバーにピン留めする」を選んでください。';
      integ = await api.integrationStatus();
    } catch (e) {
      app.toast(String(e), 'error', 6000);
    } finally {
      busy = false;
    }
  }

  function setMermaid<K extends 'mermaidAutoFix' | 'mermaidLook'>(k: K, v: (typeof s)[K]) {
    app.update(k, v);
    clearMermaidCache();
  }

  function resetFonts() {
    s.uiFontFamily = DEFAULT_FONTS.ui;
    s.uiFontSize = 14;
    s.codeFontFamily = DEFAULT_FONTS.code;
    s.codeFontSize = 15;
    s.previewFontFamily = DEFAULT_FONTS.preview;
    s.previewFontSize = 16;
    app.codeZoom = 100;
    app.previewZoom = 100;
    save();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      app.overlay = 'none';
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="overlay" onkeydown={onKey}>
  <div class="panel card" role="dialog" aria-modal="true" aria-label="設定">
    <aside>
      <h2><Icon name="settings" />設定</h2>
      <nav>
        {#each sections as sec}
          <button class:on={current === sec.id} onclick={() => scrollTo(sec.id)}><Icon name={sec.icon} size={16} />{sec.label}</button>
        {/each}
      </nav>
      <div class="ver muted">Version {info?.appVersion ?? __APP_VERSION__}</div>
    </aside>

    <div class="content" bind:this={content}>
      <button class="btn subtle icon closebtn" title="閉じる (Esc)" onclick={() => (app.overlay = 'none')}><Icon name="close" /></button>

      <!-- 一般 -->
      {#if current === 'general'}
      <section id="set-general">
        <h3>一般</h3>
        <div class="row">
          <div class="lbl"><strong>ユーザー名</strong><span>コメントの記入者として記録されます。既定は Windows のログイン名です。</span></div>
          <div class="ctl">
            <input class="input" bind:value={s.userName} oninput={save} placeholder={defaultUser} maxlength="64" />
            <button class="btn small" disabled={!defaultUser || s.userName === defaultUser} onclick={() => app.update('userName', defaultUser)}>ログイン名に戻す</button>
          </div>
        </div>
        <div class="row">
          <div class="lbl">
            <strong>編集モード</strong>
            <span>既定は<b>閲覧専用</b>です。オンにすると、テキスト比較・ソース表示で編集・差分のコピー・置換・保存ができます。</span>
          </div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" bind:checked={s.editMode} onchange={save} /><span>{s.editMode ? '編集可能' : '閲覧専用'}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>テーマ</strong><span>既定はライトです。ダーク、または Windows の設定に合わせることもできます。</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.theme} onchange={() => ((s.themeChosen = true), save())}>
              <option value="light">ライト（既定）</option>
              <option value="system">システム設定に合わせる</option>
              <option value="dark">ダーク</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl">
            <strong>メモリ</strong>
            <span>
              既定は<b>標準（8GB）</b>です。大容量にすると、開けるファイルの大きさ（64MB → 256MB）と GitLab の一覧の件数（30 万 → 200 万件）が増えます。メモリ 16GB 以上の PC だけ選べます。
              {#if info}この PC：{info.memoryGb ? `${info.memoryGb} GB` : '不明'}・いまは{info.largeMemory ? '大容量' : '標準'}で動作中{/if}
            </span>
          </div>
          <div class="ctl">
            <select
              class="select"
              bind:value={s.memoryMode}
              onchange={async () => {
                // すぐ保存して、実際に有効になったモードを表示し直す
                await api.saveSettings($state.snapshot(app.settings)).catch(() => {});
                info = await api.appInfo().catch(() => info);
              }}
            >
              <option value="standard">標準（8GB）</option>
              <option value="large" disabled={!info?.largeMemoryAvailable}>大容量（16GB 以上）{info && !info.largeMemoryAvailable ? '：この PC では使えません' : ''}</option>
            </select>
          </div>
        </div>
      </section>
      {/if}

      <!-- コメント分類 -->
      {#if current === 'categories'}
      <section id="set-categories">
        <h3>コメント分類</h3>
        <p class="desc">コメントを付けるときに選ぶ分類です。名前と色は自由に変更できます（Alt+1〜9 で選択）。書き出す Markdown にも分類ごとの件数が出力されます。</p>
        <div class="cats">
          {#each s.categories as c, i (c.id)}
            <div class="cat">
              <span class="num">{i + 1}</span>
              <input type="color" bind:value={c.color} onchange={save} title="色" />
              <input class="input" bind:value={c.name} oninput={save} maxlength="24" aria-label="分類名" />
              <button class="btn subtle icon small" title="上へ" disabled={i === 0} onclick={() => moveCategory(i, -1)}><Icon name="up" size={14} /></button>
              <button class="btn subtle icon small" title="下へ" disabled={i === s.categories.length - 1} onclick={() => moveCategory(i, 1)}><Icon name="down" size={14} /></button>
              <button class="btn subtle icon small" title="削除" onclick={() => removeCategory(c)}><Icon name="trash" size={14} /></button>
            </div>
          {/each}
        </div>
        <div class="acts">
          <button class="btn" onclick={addCategory}><Icon name="plus" size={16} />分類を追加</button>
          <button class="btn subtle" onclick={() => app.update('categories', DEFAULT_CATEGORIES.map((c) => ({ ...c })))}>既定に戻す</button>
        </div>
      </section>
      {/if}

      <!-- 過去の指摘 -->
      {#if current === 'reviews'}
      <section id="set-reviews">
        <h3>過去の指摘</h3>
        <p class="desc">書き出したコメント一覧（<code>名前_レビュー_日付.md</code>）を取り込み、前回の指摘が直っているか確認できます。</p>
        <div class="row">
          <div class="lbl"><strong>開いたときに探す</strong><span>過去の指摘が見つかると、コメント一覧に「取り込む」を表示します。</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.reviewImportAuto} onchange={save} /><span>{s.reviewImportAuto ? 'オン' : 'オフ'}</span></label></div>
        </div>
        <div class="row">
          <div class="lbl"><strong>保存・検索するフォルダー</strong><span>空欄なら文書と同じフォルダー。書き出しの保存先にもなります。</span></div>
          <div class="ctl dirctl">
            <input class="input" bind:value={s.reviewFolder} onchange={save} placeholder="文書と同じフォルダー" spellcheck="false" />
            <button class="btn small" onclick={pickReviewFolder}><Icon name="folderOpen" size={14} />参照</button>
            <button class="btn subtle small" disabled={!s.reviewFolder} onclick={() => app.update('reviewFolder', '')}>クリア</button>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>比較のときに付ける側</strong><span>右（新）に付けると、直ったかを新しい版で確かめられます。</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.reviewImportSide} onchange={save}>
              <option value="left">左（旧）に付ける</option>
              <option value="right">右（新）に付ける</option>
            </select>
          </div>
        </div>
      </section>
      {/if}

      <!-- 表示 -->
      {#if current === 'display'}
      <section id="set-display">
        <h3>表示・フォント</h3>
        <p class="desc"><kbd>Ctrl</kbd>+ホイール、<kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> / <kbd>Ctrl</kbd>+<kbd>0</kbd> でも拡大縮小できます。</p>
        {#each [{ k: 'ui', label: '画面（メニュー・一覧）', fam: 'uiFontFamily', size: 'uiFontSize', min: 10, max: 28 }, { k: 'code', label: 'テキスト比較・ソース', fam: 'codeFontFamily', size: 'codeFontSize', min: 8, max: 40 }, { k: 'preview', label: 'プレビュー本文', fam: 'previewFontFamily', size: 'previewFontSize', min: 8, max: 40 }] as const as f}
          <div class="row">
            <div class="lbl"><strong>{f.label}</strong><span style="font-family:{s[f.fam]}">あいうえお 漢字 ABC abc 0123 -> =></span></div>
            <div class="ctl">
              <select class="select" bind:value={s[f.fam]} onchange={save}>
                {#each FONT_CHOICES[f.k] as o}<option value={o.value}>{o.label}</option>{/each}
                {#if !FONT_CHOICES[f.k].some((o) => o.value === s[f.fam])}<option value={s[f.fam]}>（カスタム）</option>{/if}
              </select>
              <input class="input num" type="number" min={f.min} max={f.max} bind:value={s[f.size]} onchange={save} aria-label="文字サイズ" /><span class="muted">px</span>
            </div>
          </div>
        {/each}
        <div class="row">
          <div class="lbl"><strong>右端で折り返す</strong><span>テキスト比較・ソース表示で長い行を折り返します。</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.wordWrap} onchange={save} /><span>{s.wordWrap ? 'オン' : 'オフ'}</span></label></div>
        </div>
        <div class="row">
          <div class="lbl"><strong>改行をそのまま表示</strong><span>Markdown の 1 行改行をプレビューでも改行として表示します（GitLab 風）。</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.markdownBreaks} onchange={save} /><span>{s.markdownBreaks ? 'オン' : 'オフ'}</span></label></div>
        </div>
        <div class="row">
          <div class="lbl"><strong>テキスト比較の表示</strong><span>メニューの［表示］からも切り替えられます。</span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.showLineNumbers} onchange={save} />行番号を表示</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showWhitespace} onchange={save} />空白（スペース・タブ）を表示</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showEol} onchange={save} />改行（CR / LF）を表示</label>
            <label class="chk"><input type="checkbox" bind:checked={s.inlineDiff} onchange={save} />行内差異（変わった文字）を表示</label>
            <label class="chk"><input type="checkbox" bind:checked={s.syntaxHighlight} onchange={save} />シンタックス ハイライト（Markdown）</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showLocationPane} onchange={save} />ロケーション ペイン（差分の位置）を表示</label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>画面の構成</strong><span>非表示にしたメニュー バーは Alt+F などで再表示できます。</span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.showMenuBar} onchange={save} />メニュー バー</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showToolbar} onchange={save} />ツール バー</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showTabBar} onchange={save} />タブ バー</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showStatusBar} onchange={save} />ステータス バー</label>
          </div>
        </div>
        <div class="acts"><button class="btn subtle" onclick={resetFonts}>フォント設定を既定に戻す</button></div>
      </section>
      {/if}

      <!-- 比較 -->
      {#if current === 'compare'}
      <section id="set-compare">
        <h3>比較</h3>
        <div class="row">
          <div class="lbl"><strong>比較を開いたときの表示</strong><span>開いた後も Ctrl+J で下のプレビュー差分を開閉できます。</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.defaultCompareView} onchange={save}>
              <option value="text">テキスト比較のみ（WinMerge 形式）</option>
              <option value="side">テキスト比較＋プレビュー差分（並列）</option>
              <option value="inline">テキスト比較＋プレビュー差分（見え消し）</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>変化点の点滅</strong><span>プレビュー差分で、変わった文字や図形を点滅させて目立たせます。</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.blinkMode} onchange={save}>
              <option value="off">点滅しない（既定）</option>
              <option value="finite">表示したときに数回点滅</option>
              <option value="infinite">点滅し続ける</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>変化点の色</strong><span>追加は下線、削除は取消線で表示します。</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.diffColors} onchange={save}>
              <option value="red">赤（追加・削除とも赤）</option>
              <option value="redgreen">追加＝緑 / 削除＝赤</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>空白の扱い</strong><span>テキスト比較で空白の違いを差分としないようにできます。</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.ignoreWhitespace} onchange={save}>
              <option value="none">比較する</option>
              <option value="change">空白の変更を無視</option>
              <option value="all">空白をすべて無視</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>そのほか</strong><span></span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.ignoreCase} onchange={save} />大文字・小文字を無視</label>
            <label class="chk"><input type="checkbox" bind:checked={s.ignoreBlankLines} onchange={save} />空行を無視</label>
            <label class="chk"><input type="checkbox" bind:checked={s.collapseUnchanged} onchange={save} />同じ行を折りたたむ</label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>Diff コンテキスト</strong><span>「同じ行を折りたたむ」がオンのとき、差分の前後に残す行数（0〜20）。</span></div>
          <div class="ctl"><input class="input num" type="number" min="0" max="20" bind:value={s.diffContext} onchange={save} disabled={!s.collapseUnchanged} aria-label="Diff コンテキストの行数" /><span class="muted">行</span></div>
        </div>
        <div class="row">
          <div class="lbl"><strong>フォルダー比較</strong><span>比較するファイルの種類と改行コードの扱い。</span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.folderMarkdownOnly} onchange={save} />Markdown（.md など）のみ比較</label>
            <label class="chk"><input type="checkbox" bind:checked={s.folderIgnoreEol} onchange={save} />改行コード（CRLF/LF）の違いを無視</label>
          </div>
        </div>
      </section>
      {/if}

      <!-- Mermaid -->
      {#if current === 'mermaid'}
      <section id="set-mermaid">
        <h3>Mermaid 図</h3>
        <p class="desc">
          図は Mermaid に対応しています（内蔵 <b>{MERMAID_VERSION}</b>。外部から読み込みません）。
        </p>
        <div class="row">
          <div class="lbl"><strong>構文を自動補正して表示</strong><span>古い書き方や書き間違いを直して表示し、直した内容を図の上に示します（ファイルは変えません）。</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" checked={s.mermaidAutoFix} onchange={(e) => setMermaid('mermaidAutoFix', e.currentTarget.checked)} /><span>{s.mermaidAutoFix ? 'オン' : 'オフ'}</span></label></div>
        </div>
        <div class="row">
          <div class="lbl"><strong>図の見た目</strong><span>classic は従来の Mermaid と同じ見た目で、描画も軽量です。</span></div>
          <div class="ctl">
            <select class="select" value={s.mermaidLook} onchange={(e) => setMermaid('mermaidLook', e.currentTarget.value as 'classic' | 'neo')}>
              <option value="classic">classic（標準・軽量）</option>
              <option value="neo">neo</option>
            </select>
          </div>
        </div>
      </section>
      {/if}

      <!-- Windows -->
      {#if current === 'windows'}
      <section id="set-windows">
        <h3>Windows 連携</h3>
        {#if !app.isTauri}<p class="desc warnline">ブラウザーでの動作確認中のため、この項目は実際には反映されません。</p>{/if}
        <div class="row">
          <div class="lbl">
            <strong>エクスプローラーの右クリックメニュー</strong>
            <span>右クリックに「左側として選択」「比較」「プレビューで開く」を追加します（管理者権限は不要）。Windows 11 では「その他のオプションを確認」の中に出ます。</span>
          </div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" checked={integ?.contextMenu ?? false} disabled={busy || !integ} onchange={(e) => run(() => api.setContextMenu(e.currentTarget.checked))} /><span>{integ?.contextMenu ? '追加済み' : '未追加'}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>スタートメニューに追加</strong><span>スタートメニューにショートカットを作成します。</span></div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" checked={integ?.startMenu ?? false} disabled={busy || !integ} onchange={(e) => run(() => api.setStartMenu(e.currentTarget.checked))} /><span>{integ?.startMenu ? '追加済み' : '未追加'}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>デスクトップにショートカット</strong><span>ショートカットにファイルをドロップしてもプレビューで開けます。</span></div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" checked={integ?.desktop ?? false} disabled={busy || !integ} onchange={(e) => run(() => api.setDesktopShortcut(e.currentTarget.checked))} /><span>{integ?.desktop ? '作成済み' : '未作成'}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>タスクバーにピン留め</strong><span>{integ?.taskbar ? 'ピン留め済みです。' : 'ボタンを押すとピン留めを試みます。できない場合は手順を表示します。'}</span></div>
          <div class="ctl"><button class="btn" disabled={busy || !integ} onclick={pin}><Icon name="pin" size={16} />タスクバーにピン留め</button></div>
        </div>
        {#if pinNote}<p class="note card"><Icon name="info" size={16} />{pinNote}</p>{/if}
      </section>
      {/if}

      <!-- セキュリティ -->
      {#if current === 'security'}
      <section id="set-security">
        <h3>セキュリティ（外部通信）</h3>
        <div class="secbox card">
          <Icon name="shield" size={28} />
          <div>
            <strong>開いた資料の内容が外部へ送られることはありません。</strong>
            <ul>
              <li>アプリが通信するのは、承認した <b>GitLab の 1 か所だけ</b>です。自動更新・利用統計・エラー送信はありません。</li>
              <li>GitLab へ送るのはプロジェクト名・パス・ブランチ名などと認証情報だけで、文書の内容やコメントは送りません。トークンは Windows の資格情報マネージャーに保存します。</li>
              <li>画面からの通信は二重に遮断しています。Markdown 内の外部画像・スクリプトは読み込みません。</li>
              <li>設定・コメントはこの PC の <code>{info?.dataDir ?? '%LOCALAPPDATA%\\EasyMarkdownReview'}</code> にだけ保存します。エラーログも同じ場所の <code>logs</code> に残すだけで、送信しません。</li>
            </ul>
          </div>
        </div>
        {#if net}
          <table class="kv">
            <tbody>
              <tr><th>アプリ内蔵の通信機能</th><td>{net.httpClient}</td></tr>
              <tr><th>自動的な外部通信</th><td>{net.automaticNetworkAccess ? 'あり' : 'なし'}</td></tr>
              <tr><th>外部リンクを開くとき</th><td>{net.approvalRequired ? '毎回ユーザーの承認が必要' : '—'}</td></tr>
              <tr><th>GitLab へ接続するとき</th><td>アプリの起動ごと・接続先ごとに承認が必要</td></tr>
              <tr><th>画面からの通信先（CSP connect-src）</th><td><code>{net.cspConnectSrc}</code></td></tr>
              <tr><th>このセッションで遮断した通信</th><td>{blockedRequests.length} 件</td></tr>
            </tbody>
          </table>
        {/if}
      </section>
      {/if}

      <!-- バージョン -->
      {#if current === 'about'}
      <section id="set-about">
        <h3>バージョン情報</h3>
        <div class="about">
          <img src="/app-icon.svg" alt="" width="56" height="56" />
          <div>
            <div class="big">EasyMarkdownReview <b>{info?.appVersion ?? __APP_VERSION__}</b></div>
            <div class="muted">Markdown 比較・レビューコメント</div>
          </div>
        </div>
        <table class="kv">
          <tbody>
            <tr><th>アプリ</th><td>{info?.appVersion ?? __APP_VERSION__}</td></tr>
            <tr><th>Mermaid（内蔵）</th><td>{MERMAID_VERSION}</td></tr>
            <tr><th>Tauri</th><td>{info?.tauriVersion ?? '-'}</td></tr>
            <tr><th>WebView2</th><td>{info?.webviewVersion ?? '-'}</td></tr>
            <tr><th>OS</th><td>{info?.os ?? '-'}</td></tr>
            <tr>
              <th>データの保存先</th>
              <td class="dir">
                <code>{info?.dataDir ?? '-'}</code>
                <button class="btn small" disabled={!info?.dataDir} onclick={openDataDir}><Icon name="folderOpen" size={14} />フォルダーを開く</button>
              </td>
            </tr>
            <tr>
              <th>エラーログ</th>
              <td class="dir">
                <code>{info?.logFile ?? '-'}</code>
                <button class="btn small" onclick={() => openLog('folder')}><Icon name="folderOpen" size={14} />フォルダーを開く</button>
                <button class="btn small" onclick={() => openLog('file')}><Icon name="file" size={14} />ファイルを開く</button>
              </td>
            </tr>
            <tr><th>実行ファイル</th><td><code>{info?.exePath ?? '-'}</code></td></tr>
          </tbody>
        </table>
      </section>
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
    position: relative;
    width: min(1080px, calc(100vw - 48px));
    height: min(820px, calc(100vh - 48px));
    display: flex;
    overflow: hidden;
    padding: 0;
    box-shadow: var(--shadow64);
    border-radius: var(--radius-xl);
  }
  aside {
    width: 230px;
    flex: none;
    display: flex;
    flex-direction: column;
    padding: 18px 10px;
    background: var(--bg2);
    border-right: 1px solid var(--stroke2);
  }
  aside h2 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 8px 14px;
    font-size: 20px;
    font-weight: 600;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  nav button {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--fg2);
    text-align: left;
    position: relative;
  }
  nav button:hover {
    background: var(--bg-hover);
  }
  nav button.on {
    background: var(--bg-selected);
    color: var(--fg1);
    font-weight: 600;
  }
  nav button.on::before {
    content: '';
    position: absolute;
    left: 0;
    top: 9px;
    bottom: 9px;
    width: 3px;
    border-radius: 2px;
    background: var(--brand);
  }
  .ver {
    margin-top: auto;
    padding: 0 10px;
    font-size: 12px;
  }
  .content {
    flex: 1;
    overflow: auto;
    padding: 8px 36px 32px;
  }
  .closebtn {
    position: sticky;
    top: 8px;
    float: right;
    z-index: 2;
  }
  section {
    padding: 18px 0 8px;
  }
  h3 {
    margin: 4px 0 10px;
    font-size: 17px;
    font-weight: 600;
  }
  .desc {
    margin: 0 0 12px;
    color: var(--fg2);
    line-height: 1.7;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 24px;
    padding: 12px 16px;
    margin-bottom: 6px;
    background: var(--bg2);
    border: 1px solid var(--stroke3);
    border-radius: var(--radius-l);
  }
  .lbl {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .lbl span {
    font-size: 12.5px;
    color: var(--fg3);
    line-height: 1.6;
  }
  .ctl {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
  }
  .ctl.col {
    flex-direction: column;
    align-items: flex-start;
  }
  .ctl .input {
    width: 220px;
  }
  .ctl .select {
    min-width: 240px;
  }
  .input.num {
    width: 72px !important;
  }
  .chk {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .cats {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .cat {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: var(--bg2);
    border: 1px solid var(--stroke3);
    border-radius: var(--radius-l);
  }
  .cat .input {
    flex: 1;
    max-width: 320px;
  }
  .num {
    width: 18px;
    text-align: center;
    color: var(--fg3);
    font-size: 12px;
  }
  input[type='color'] {
    width: 32px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-m);
    background: none;
  }
  .acts {
    display: flex;
    gap: 8px;
    margin: 10px 0;
  }
  .note {
    display: flex;
    gap: 8px;
    padding: 10px 14px;
    line-height: 1.7;
    background: var(--brand-bg2);
    border: 1px solid var(--brand-stroke);
  }
  .warnline {
    color: var(--warning);
  }
  .secbox {
    display: flex;
    gap: 14px;
    padding: 14px 18px;
    color: var(--success);
    background: var(--success-bg);
    border: 1px solid color-mix(in srgb, var(--success) 40%, transparent);
  }
  .secbox strong {
    color: var(--fg1);
  }
  .secbox ul {
    margin: 6px 0 0;
    padding-left: 1.2em;
    color: var(--fg2);
    line-height: 1.8;
  }
  .kv {
    width: 100%;
    margin: 12px 0;
    border-collapse: collapse;
  }
  .kv th,
  .kv td {
    text-align: left;
    padding: 6px 10px;
    border-bottom: 1px solid var(--stroke3);
    font-size: 13px;
    vertical-align: top;
  }
  .dirctl {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .dirctl .input {
    width: 280px;
    min-width: 0;
  }
  .kv td.dir {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .kv th {
    width: 260px;
    color: var(--fg3);
    font-weight: 400;
  }
  code {
    font-family: var(--code-font);
    font-size: 12px;
    word-break: break-all;
  }
  .about {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .big {
    font-size: 18px;
  }
</style>
