<script lang="ts">
  /** 設定画面（ユーザー名・コメント分類・編集モード・フォント・比較・Mermaid・Windows 連携・セキュリティ・バージョン） */
  import { onMount } from 'svelte';
  import { api, type ServerData } from '../lib/api';
  import { app } from '../lib/state/app.svelte';
  import { defaultCategories, DEFAULT_FONTS, DEFAULT_FONT_SIZES, FONT_CHOICES, formatSyntaxMap, parseSyntaxMap, type Category } from '../lib/settings';
  import { languageNames, loadUserLangs, type UserLangLoad } from '../lib/editor/langFor';
  import { openGitPage } from '../lib/git';
  import { OLD_DEPTHS } from '../lib/commitNotes';
  import { MERMAID_VERSION, clearMermaidCache } from '../lib/mermaid/engine';
  import { blockedRequests } from '../lib/security/netguard';
  import type { AppInfo, IntegrationStatus, NetworkStatus } from '../lib/types';
  import Icon from './Icon.svelte';
  import FontPicker from './FontPicker.svelte';
  import SettingsArt from './SettingsArt.svelte';
  import { COMMA_LIMIT_RANGE, parseDictionary, SENTENCE_LENGTH_RANGE } from '../lib/notation';
  import { basename } from '../lib/api';
  import { i18n, tl } from '../lib/i18n.svelte';

  const NOTATION_SWITCHES = $derived([
    { k: 'variants', label: tl('表記ゆれ'), sub: tl('「サーバ」と「サーバー」が混ざっていれば、多い方に揃える') },
    { k: 'punctuation', label: tl('句読点のゆれ'), sub: tl('「、」と「，」など、句読点の書き方が混ざっているとき') },
    { k: 'fullwidthAlnum', label: tl('全角英数字'), sub: tl('「ＡＢＣ１２３」を半角に') },
    { k: 'halfwidthKana', label: tl('半角カナ'), sub: tl('「ｶﾀｶﾅ」を全角に') },
    { k: 'links', label: tl('リンクと画像の切れ'), sub: tl('リンク先のファイル・画像・見出しが無いとき（PC の中だけ見る）') },
    { k: 'style', label: tl('文体の混在'), sub: tl('「です・ます」と「だ・である」が混ざっていれば、少ない方を出す') },
    { k: 'readability', label: tl('読みにくい文'), sub: tl('長い文・読点の多い文・二重否定（ないわけではない など）') },
  ] as const);

  /** 読みにくい文の決まり（字数・読点の数） */
  function setLimit(k: 'sentenceLength' | 'commaLimit', v: number) {
    const [min, max] = k === 'sentenceLength' ? SENTENCE_LENGTH_RANGE : COMMA_LIMIT_RANGE;
    s.notation[k] = Math.min(max, Math.max(min, Math.round(Number(v) || min)));
    save();
  }

  let { initialSection = 'general' }: { initialSection?: string } = $props();

  const sections = $derived([
    { id: 'general', label: tl('一般'), icon: 'user' },
    { id: 'categories', label: tl('コメント分類'), icon: 'tag' },
    { id: 'reviews', label: tl('過去の指摘'), icon: 'import' },
    { id: 'notation', label: tl('表記チェック'), icon: 'notation' },
    { id: 'display', label: tl('表示・フォント'), icon: 'font' },
    { id: 'syntax', label: tl('コードの色分け'), icon: 'code' },
    { id: 'compare', label: tl('比較'), icon: 'compare' },
    { id: 'patch', label: 'patch', icon: 'export' },
    { id: 'mermaid', label: tl('Mermaid 図'), icon: 'diagram' },
    { id: 'gitlens', label: 'GitLens', icon: 'branch' },
    { id: 'server', label: tl('サーバーデータ'), icon: 'database' },
    { id: 'windows', label: tl('Windows 連携'), icon: 'windows' },
    { id: 'security', label: tl('セキュリティ'), icon: 'shield' },
    { id: 'about', label: tl('バージョン情報'), icon: 'info' },
  ] as const);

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
    void loadServer();
    void checkGit(false);
  });

  // ---- サーバーデータ（Git で受け取った一覧・GitLab のキャッシュ）
  let git = $state<Awaited<ReturnType<typeof api.gitlabGitStatus>> | null>(null);
  let repos = $state<ServerData[]>([]);
  let cache = $state<{ bytes: number; files: number } | null>(null);
  async function loadServer() {
    repos = await api.gitlabServerData().catch(() => []);
    cache = await api.gitlabCacheInfo().catch(() => null);
  }
  async function checkGit(retry: boolean) {
    git = await api.gitlabGitStatus(retry).catch(() => null);
    if (retry && git) app.toast(git.usable ? tl('Git を使えます') : tl('Git が見つかりません'), git.usable ? 'success' : 'warning', 3000);
  }
  /** id が null なら、キャッシュも含めてすべて消す */
  async function deleteServer(id: string | null) {
    try {
      let n = await api.gitlabServerDataDelete(id);
      if (id === null) n += await api.gitlabCacheClear();
      app.toast(tl('サーバーデータを削除しました（{mb}）', { mb: mb(n) }), 'success', 3000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
    await loadServer();
  }
  const serverBytes = $derived(repos.reduce((n, r) => n + r.bytes, 0) + (cache?.bytes ?? 0));
  // ---- GitLab のキャッシュ（PC に保存した一覧）
  const mb = (b: number) => (b < 1024 * 1024 ? `${Math.ceil(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
  async function clearCache() {
    try {
      const n = await api.gitlabCacheClear();
      cache = await api.gitlabCacheInfo();
      app.toast(tl('GitLab のキャッシュを削除しました（{mb}）', { mb: mb(n) }), 'success', 3000);
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }
  const saveNow = () => void app.saveSettingsNow();
  async function setCache(on: boolean) {
    s.gitlabCache = on;
    await app.saveSettingsNow();
  }

  /** 分類のページを切り替える（1 ページに 1 分類だけを表示） */
  function scrollTo(id: string) {
    current = id;
    if (content) content.scrollTop = 0;
  }

  const save = () => app.saveSettingsSoon();

  // コードの色分け：拡張子の割り当てと、あとから足した言語の定義
  let syntaxText = $state(formatSyntaxMap(app.settings.syntaxMap));
  let userLangs = $state<UserLangLoad | null>(null);
  let langNames = $state<string[]>([]);
  function saveSyntaxMap() {
    s.syntaxMap = parseSyntaxMap(syntaxText);
    syntaxText = formatSyntaxMap(s.syntaxMap);
    save();
  }
  async function reloadSyntax(force: boolean) {
    userLangs = await loadUserLangs(force);
    langNames = await languageNames();
    // 開いている比較にも新しい定義を使わせる（割り当てを作り直すと、比較が言語を選び直す）
    if (force) s.syntaxMap = { ...s.syntaxMap };
  }
  async function openSyntaxDir() {
    try {
      await api.openSyntaxDir();
    } catch (e) {
      app.toast(String(e), 'error');
    }
  }
  onMount(() => void reloadSyntax(false));

  async function pickReviewFolder() {
    const [d] = await api.pickPaths(true, false, tl('レビュー md を保存・検索するフォルダを選択'));
    if (d) app.update('reviewFolder', d);
  }

  /** データの保存先をエクスプローラーで開く（settings.json を選んだ状態。まだ無ければフォルダ自体を選ぶ） */
  async function openDataDir() {
    const dir = info?.dataDir;
    if (!dir) return;
    try {
      await api.revealInExplorer(`${dir}\\settings.json`);
    } catch {
      await api.revealInExplorer(dir).catch((e) => app.toast(String(e), 'error'));
    }
  }

  /** エラーログのフォルダ、またはログファイルを開く */
  function openLog(target: 'folder' | 'file') {
    api.openLog(target).catch((e) => app.toast(String(e), 'error'));
  }

  // ---- コメント分類
  function addCategory() {
    const palette = ['#D13438', '#0F6CBD', '#107C10', '#CA5010', '#8764B8', '#038387', '#C239B3', '#986F0B'];
    s.categories.push({ id: `cat-${Date.now().toString(36)}`, name: tl('新しい分類'), color: palette[s.categories.length % palette.length] });
    save();
  }
  function removeCategory(c: Category) {
    if (s.categories.length <= 1) return app.toast(tl('分類は 1 つ以上必要です'), 'warning');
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
          ? tl('タスクバーにピン留めしました')
          : tl('自動ではピン留めできません（Windows の制限）\nスタートメニューの「EasyMarkdownReview」を右クリック →［タスクバーにピン留めする］');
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
    s.uiFontSize = DEFAULT_FONT_SIZES.ui;
    s.codeFontFamily = DEFAULT_FONTS.code;
    s.codeFontSize = DEFAULT_FONT_SIZES.code;
    s.previewFontFamily = DEFAULT_FONTS.preview;
    s.previewFontSize = DEFAULT_FONT_SIZES.preview;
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

{#snippet cards(opts: { v: string; art: string; label: string; sub?: string; disabled?: boolean }[], cur: string, set: (v: string) => void, name: string)}
  <div class="cards" role="radiogroup" aria-label={name}>
    {#each opts as o (o.v)}
      <button class="cc" class:on={cur === o.v} role="radio" aria-checked={cur === o.v} disabled={o.disabled} onclick={() => set(o.v)}>
        <SettingsArt name={o.art} />
        <span class="cl">{#if cur === o.v}<Icon name="check" size={14} />{/if}{o.label}</span>
        {#if o.sub}<span class="cs">{o.sub}</span>{/if}
      </button>
    {/each}
  </div>
{/snippet}

{#snippet limitbox(k: 'sentenceLength' | 'commaLimit', range: readonly [number, number], step: number, unit: string, label: string)}
  <div class="numbox">
    <button class="nb" title={tl('小さく')} aria-label={tl('{label}を減らす', { label })} disabled={s.notation[k] <= range[0]} onclick={() => setLimit(k, s.notation[k] - step)}>−</button>
    <input type="number" min={range[0]} max={range[1]} {step} value={s.notation[k]} onchange={(e) => setLimit(k, Number(e.currentTarget.value))} aria-label={label} />
    <button class="nb" title={tl('大きく')} aria-label={tl('{label}を増やす', { label })} disabled={s.notation[k] >= range[1]} onclick={() => setLimit(k, s.notation[k] + step)}>＋</button>
    <span class="unit">{unit}</span>
  </div>
{/snippet}

{#snippet numbox(k: 'uiFontSize' | 'codeFontSize' | 'previewFontSize' | 'diffContext', min: number, max: number, unit: string, label: string, disabled = false)}
  <div class="numbox" class:dis={disabled}>
    <button class="nb" title={tl('小さく')} aria-label={tl('{label}を減らす', { label })} disabled={disabled || s[k] <= min} onclick={() => ((s[k] = Math.max(min, s[k] - 1)), save())}>−</button>
    <input type="number" {min} {max} bind:value={s[k]} onchange={() => ((s[k] = Math.min(max, Math.max(min, Math.round(Number(s[k]) || min)))), save())} aria-label={label} {disabled} />
    <button class="nb" title={tl('大きく')} aria-label={tl('{label}を増やす', { label })} disabled={disabled || s[k] >= max} onclick={() => ((s[k] = Math.min(max, s[k] + 1)), save())}>＋</button>
    <span class="unit">{unit}</span>
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="overlay" onkeydown={onKey}>
  <div class="panel card" role="dialog" aria-modal="true" aria-label={tl('設定')}>
    <aside>
      <h2><Icon name="settings" />{tl('設定')}</h2>
      <nav>
        {#each sections as sec}
          <button class:on={current === sec.id} onclick={() => scrollTo(sec.id)}><Icon name={sec.icon} size={16} />{sec.label}</button>
        {/each}
      </nav>
      <div class="ver muted">Version {info?.appVersion ?? __APP_VERSION__}</div>
    </aside>

    <button class="btn subtle icon closebtn" title={tl('閉じる (Esc)')} onclick={() => (app.overlay = 'none')}><Icon name="close" /></button>
    <div class="content" bind:this={content}>

      <!-- 一般 -->
      {#if current === 'general'}
      <section id="set-general">
        <h3>{tl('一般')}</h3>
        <div class="row">
          <div class="lbl"><strong>{tl('ユーザー名')}</strong><span>{tl('コメントの記入者名（既定は Windows のログイン名）')}</span></div>
          <div class="ctl">
            <input class="input" bind:value={s.userName} oninput={save} placeholder={defaultUser} maxlength="64" />
            <button class="btn small" disabled={!defaultUser || s.userName === defaultUser} onclick={() => app.update('userName', defaultUser)}>{tl('ログイン名に戻す')}</button>
          </div>
        </div>
        <div class="row">
          <SettingsArt name="language" />
          <div class="lbl"><strong>{tl('言語（Language）')}</strong><span>{tl('メニュー・ボタン・メッセージの言語')}</span></div>
          <div class="ctl">
            <select class="select" value={s.language} onchange={(e) => app.setLanguage(e.currentTarget.value)} aria-label={tl('言語（Language）')}>
              <option value="">{tl('Windows に合わせる')}</option>
              {#each i18n.packs as p (p.code)}<option value={p.code}>{p.name}</option>{/each}
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('言語パック')}</strong><span>{tl('JSON を追加すると選べる言語が増える')}</span></div>
          <div class="ctl">
            <button class="btn small" onclick={() => app.addLanguagePack()}><Icon name="plus" />{tl('言語パックを追加…')}</button>
            <button class="btn small" onclick={() => app.makeLanguageTemplate()}>{tl('ひな形作成…')}</button>
            <button class="btn subtle small icon" title={tl('言語パックのフォルダを開く')} aria-label={tl('言語パックのフォルダを開く')} onclick={() => api.openLanguagesDir().catch((e) => app.toast(String(e), 'error'))}><Icon name="folder" /></button>
          </div>
        </div>
        <div class="row">
          <div class="lbl">
            <strong>{tl('編集モード')}</strong>
            <span>{tl('オンにすると、テキスト比較で編集・差分のコピー・置換・保存ができます')}</span>
          </div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" bind:checked={s.editMode} onchange={save} /><span>{s.editMode ? tl('編集可能') : tl('閲覧専用')}</span></label>
          </div>
        </div>
        <div class="row stack">
          <div class="lbl"><strong>{tl('テーマ')}</strong></div>
          {@render cards(
            [
              { v: 'light', art: 'theme-light', label: tl('ライト'), sub: tl('既定') },
              { v: 'dark', art: 'theme-dark', label: tl('ダーク') },
              { v: 'system', art: 'theme-system', label: tl('Windows と同じ') },
            ],
            s.theme,
            (v) => ((s.theme = v as typeof s.theme), (s.themeChosen = true), save()),
            tl('テーマ'),
          )}
        </div>
        <div class="row stack">
          <div class="lbl">
            <strong>{tl('メモリ')}</strong>
            <span>
              {tl('大容量は、大きなファイルや件数の多い GitLab を扱うとき用')}
              {#if info}<span class="pcinfo">{tl('この PC：{p}・{p2}で動作中', { p: info.memoryGb ? `${info.memoryGb} GB` : tl('不明'), p2: info.largeMemory ? tl('大容量') : tl('標準') })}</span>{/if}
            </span>
          </div>
          {@render cards(
            [
              { v: 'standard', art: 'mem-standard', label: tl('標準'), sub: tl('既定・一覧 30 万件まで') },
              { v: 'large', art: 'mem-large', label: tl('大容量'), sub: info && !info.largeMemoryAvailable ? tl('この PC では使えません') : tl('一覧 200 万件まで'), disabled: !info?.largeMemoryAvailable },
            ],
            s.memoryMode,
            async (v) => {
              s.memoryMode = v as typeof s.memoryMode;
              // すぐ保存して、実際に有効になったモードを表示し直す
              await app.saveSettingsNow();
              info = await api.appInfo().catch(() => info);
            },
            tl('メモリ'),
          )}
        </div>
        <div class="row">
          <SettingsArt name="cores" />
          <div class="lbl">
            <strong>{tl('使用 Core')}</strong>
            <span>
              {tl('フォルダ比較・検索・MR の先読みを同時に進める数')}
              {#if info?.cpuCount}<span class="pcinfo">{tl('この PC：{n} Core', { n: info.cpuCount })}</span>{/if}
            </span>
          </div>
          <div class="ctl">
            <select class="select" aria-label={tl('使用 Core')} value={String(Math.min(s.cores, info?.cpuCount || s.cores))} onchange={(e) => ((s.cores = Number(e.currentTarget.value)), saveNow())}>
              {#each Array.from({ length: Math.max(info?.cpuCount ?? 0, s.cores, 1) }, (_, i) => i + 1) as n (n)}
                <option value={String(n)}>{n === 4 ? tl('{n}（既定）', { n }) : String(n)}</option>
              {/each}
            </select>
          </div>
        </div>
      </section>
      {/if}

      <!-- コメント分類 -->
      {#if current === 'categories'}
      <section id="set-categories">
        <h3>{tl('コメント分類')}</h3>
        <p class="desc">{tl('名前と色は自由に変えられます（コメントの入力中に')} <kbd>Alt</kbd>+<kbd>1</kbd>〜<kbd>9</kbd> {tl('で選択）')}</p>
        <div class="cats">
          {#each s.categories as c, i (c.id)}
            <div class="cat">
              <span class="idx">{i + 1}</span>
              <input type="color" bind:value={c.color} onchange={save} title={tl('色')} />
              <input class="input" bind:value={c.name} oninput={save} maxlength="24" aria-label={tl('分類名')} />
              <button class="btn subtle icon small" title={tl('上へ')} disabled={i === 0} onclick={() => moveCategory(i, -1)}><Icon name="up" size={14} /></button>
              <button class="btn subtle icon small" title={tl('下へ')} disabled={i === s.categories.length - 1} onclick={() => moveCategory(i, 1)}><Icon name="down" size={14} /></button>
              <button class="btn subtle icon small" title={tl('削除')} onclick={() => removeCategory(c)}><Icon name="trash" size={14} /></button>
            </div>
          {/each}
        </div>
        <div class="acts">
          <button class="btn" onclick={addCategory}><Icon name="plus" size={16} />{tl('分類を追加')}</button>
          <button class="btn subtle" onclick={() => app.update('categories', defaultCategories())}>{tl('既定に戻す')}</button>
        </div>
      </section>
      {/if}

      <!-- 過去の指摘 -->
      {#if current === 'reviews'}
      <section id="set-reviews">
        <h3>{tl('過去の指摘')}</h3>
        <p class="desc">{tl('書き出したコメント一覧（')}<code>{tl('名前_レビュー_日付.md')}</code>{tl('）を取り込んで、前回の指摘が直ったかを確かめます')}</p>
        <div class="row">
          <div class="lbl"><strong>{tl('開いたときに探す')}</strong><span>{tl('見つかると、コメント一覧に［取り込む］を表示')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.reviewImportAuto} onchange={save} /><span>{s.reviewImportAuto ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('保存・検索するフォルダ')}</strong><span>{tl('空欄なら文書と同じフォルダ（書き出し先も同じ）')}</span></div>
          <div class="ctl dirctl">
            <input class="input" bind:value={s.reviewFolder} onchange={save} placeholder={tl('文書と同じフォルダ')} spellcheck="false" />
            <button class="btn small" onclick={pickReviewFolder}><Icon name="folderOpen" size={14} />{tl('参照')}</button>
            <button class="btn subtle small" disabled={!s.reviewFolder} onclick={() => app.update('reviewFolder', '')}>{tl('クリア')}</button>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('比較のときに付ける側')}</strong><span>{tl('右（新）に付けると、新しい方で直ったかを確かめられます')}</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.reviewImportSide} onchange={save}>
              <option value="left">{tl('左（旧）に付ける')}</option>
              <option value="right">{tl('右（新）に付ける')}</option>
            </select>
          </div>
        </div>
      </section>
      {/if}

      <!-- 表記チェック -->
      {#if current === 'notation'}
      <section id="set-notation">
        <h3>{tl('表記チェック')}</h3>
        <p class="desc">{tl('コメント一覧の［表記チェック］で調べる項目 コードと URL は調べません')}</p>
        {#each NOTATION_SWITCHES as sw (sw.k)}
          <div class="row">
            <div class="lbl"><strong>{sw.label}</strong><span>{sw.sub}</span></div>
            <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.notation[sw.k]} onchange={save} /><span>{s.notation[sw.k] ? tl('オン') : tl('オフ')}</span></label></div>
          </div>
        {/each}
        {#if s.notation.readability}
          <div class="row child">
            <div class="lbl"><strong>{tl('長い文')}</strong><span>{tl('この字数より長い文を知らせる')}</span></div>
            <div class="ctl">{@render limitbox('sentenceLength', SENTENCE_LENGTH_RANGE, 10, tl('字'), tl('長い文の字数'))}</div>
          </div>
          <div class="row child">
            <div class="lbl"><strong>{tl('読点の多い文')}</strong><span>{tl('1 文の読点がこの数以上なら知らせる')}</span></div>
            <div class="ctl">{@render limitbox('commaLimit', COMMA_LIMIT_RANGE, 1, tl('個'), tl('読点の数'))}</div>
          </div>
        {/if}
        <div class="row stack">
          <div class="lbl"><strong>{tl('辞書')}</strong><span>{tl('1 行に「誤,正」（3 列目は説明） 文書に出れば必ず知らせます # で始まる行はメモ')}</span></div>
          <textarea class="input dict" rows="7" spellcheck="false" placeholder={tl('例）\nレビュ,レビュー\n下記,以下\nログイン,サインイン')} bind:value={s.notation.dictionary} onchange={save} aria-label={tl('表記の辞書')}></textarea>
          <span class="muted small">{tl('登録 {length} 件 表から「誤［Tab］正」で貼り付けても読める', { length: parseDictionary(s.notation.dictionary).length })}</span>
        </div>
        <div class="row">
          <div class="lbl">
            <strong>{tl('用語集（CSV）')}</strong>
            <span>{tl('1 行に「使わない書き方,正しい書き方,説明」 Excel の CSV も可')}</span>
            {#if s.notation.glossaryPath}
              <span class="gl" title={s.notation.glossaryPath}>
                <Icon name="file" size={14} />{basename(s.notation.glossaryPath)}
                {#if app.glossary.loading}<span class="muted">{tl('読み込み中…')}</span>
                {:else if app.glossary.error}<span class="err">{tl('読めません：{error}', { error: app.glossary.error })}</span>
                {:else if app.glossary.path === s.notation.glossaryPath}<span class="muted">{tl('{length} 組{p}', { length: app.glossary.pairs.length, p: app.glossary.skipped ? tl('（読めない行 {skipped}）', { skipped: app.glossary.skipped }) : '' })}</span>{/if}
              </span>
            {/if}
          </div>
          <div class="ctl">
            <button class="btn" onclick={() => app.pickGlossary()}><Icon name="folderOpen" size={16} />{tl('選択…')}</button>
            <button class="btn" title={tl('見出しと見本の行が入った CSV を保存し、そのまま用語集にする')} onclick={() => app.makeGlossaryTemplate()}><Icon name="plus" size={16} />{tl('テンプレート作成…')}</button>
            {#if s.notation.glossaryPath}
              <button class="btn" title={tl('ファイルを直したあとに読み直す')} onclick={() => app.loadGlossary(true)}><Icon name="refresh" size={16} />{tl('読み直し')}</button>
              <button class="btn subtle" title={tl('用語集を使わない')} onclick={() => app.clearGlossary()}>{tl('外す')}</button>
            {/if}
          </div>
        </div>
      </section>
      {/if}

      <!-- 表示 -->
      {#if current === 'display'}
      <section id="set-display">
        <h3>{tl('表示・フォント')}</h3>
        <p class="desc"><kbd>Ctrl</kbd>{tl('+ホイール、')}<kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>-</kbd> / <kbd>0</kbd> {tl('でも拡大・縮小できます')}</p>
        {#each [{ k: 'ui', label: tl('画面（メニュー・一覧）'), fam: 'uiFontFamily', size: 'uiFontSize', min: 10, max: 28 }, { k: 'code', label: tl('テキスト比較・ソース'), fam: 'codeFontFamily', size: 'codeFontSize', min: 8, max: 40 }, { k: 'preview', label: tl('プレビュー本文'), fam: 'previewFontFamily', size: 'previewFontSize', min: 8, max: 40 }] as const as f}
          <div class="row">
            <div class="lbl"><strong>{f.label}</strong><span class="fsample" style="font-family:{s[f.fam]};font-size:{s[f.size]}px">{tl('あいうえお 漢字 ABC abc 0123 -> =>')}</span></div>
            <div class="ctl">
              <FontPicker bind:value={s[f.fam]} choices={FONT_CHOICES[f.k]} onchange={save} label={f.label} />
              {@render numbox(f.size, f.min, f.max, 'px', tl('{label}の文字サイズ', { label: f.label }))}
            </div>
          </div>
        {/each}
        <div class="row">
          <SettingsArt name="wrap" />
          <div class="lbl"><strong>{tl('右端で折り返す')}</strong><span>{tl('テキスト比較で長い行を折り返す')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.wordWrap} onchange={save} /><span>{s.wordWrap ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row">
          <SettingsArt name="breaks" />
          <div class="lbl"><strong>{tl('改行をそのまま表示')}</strong><span>{tl('1 つだけの改行もプレビューで改行する（GitLab と同じ）')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.markdownBreaks} onchange={save} /><span>{s.markdownBreaks ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('テキスト比較の表示')}</strong><span>{tl('メニューの［表示］でも切り替えられます')}</span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.showLineNumbers} onchange={save} />{tl('行番号を表示')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showWhitespace} onchange={save} />{tl('空白（スペース・タブ）を表示')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showEol} onchange={save} />{tl('改行（CR / LF）を表示')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.inlineDiff} onchange={save} />{tl('行内差異（変わった文字）を表示')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showLocationPane} onchange={save} />{tl('ロケーション ペイン（差分の位置）を表示')}</label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('画面の構成')}</strong><span>{tl('隠したメニュー バーは')} <kbd>Alt</kbd>+<kbd>F</kbd> {tl('などで出せます')}</span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.showMenuBar} onchange={save} />{tl('メニュー バー')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showToolbar} onchange={save} />{tl('ツール バー')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showTabBar} onchange={save} />{tl('タブ バー')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.showStatusBar} onchange={save} />{tl('ステータス バー')}</label>
          </div>
        </div>
        <div class="acts"><button class="btn subtle" onclick={resetFonts}>{tl('フォント設定を既定に戻す')}</button></div>
      </section>
      {/if}

      <!-- コードの色分け -->
      {#if current === 'syntax'}
      <section id="set-syntax">
        <h3>{tl('コードの色分け')}</h3>
        <p class="desc">{tl('拡張子で言語を自動で選ぶ（140 以上の言語・bat も内蔵）')}</p>
        <div class="row">
          <div class="csample" aria-hidden="true">
            <span class="s-kw">def</span> total(rows):<br />
            &nbsp;&nbsp;<span class="s-cm"># {tl('合計')}</span><br />
            &nbsp;&nbsp;<span class="s-kw">return</span> <span class="s-st">"ok"</span>
          </div>
          <div class="lbl"><strong>{tl('シンタックス ハイライト（色分け）')}</strong><span>{tl('テキスト比較・ソース・MR のコード表示')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.syntaxHighlight} onchange={save} /><span>{s.syntaxHighlight ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row stack">
          <div class="lbl"><strong>{tl('拡張子の割り当て')}</strong><span>{tl('変えたいときは 1 行に「拡張子=言語」・「なし」で色分けしない')}</span></div>
          <textarea class="input dict" rows="4" spellcheck="false" placeholder={tl('例）\ninc=C++\nlog=なし\nJenkinsfile=Groovy')} bind:value={syntaxText} onchange={saveSyntaxMap} aria-label={tl('拡張子の割り当て')}></textarea>
          <details class="langlist">
            <summary>{tl('使える言語の名前（{n} 件）', { n: langNames.length })}</summary>
            <div class="langchips">
              {#each langNames as n (n)}<span class="langchip">{n}</span>{/each}
            </div>
          </details>
        </div>
        <div class="row stack">
          <div class="lbl"><strong>{tl('言語を足す')}</strong><span>{tl('フォルダに言語ごとの JSON を置いて［読み直す］')}</span></div>
          <div class="acts">
            <button class="btn small" onclick={openSyntaxDir} title={tl('*.json を置くと言語を足せる（見本も置く）')}><Icon name="folder" size={14} />{tl('言語の定義フォルダを開く')}</button>
            <button class="btn small" onclick={() => reloadSyntax(true)}><Icon name="refresh" size={14} />{tl('読み直す')}</button>
          </div>
          {#if userLangs}
            {#if userLangs.langs.length}
              <div class="langchips">
                {#each userLangs.langs as l (l.file)}<span class="langchip own" title={l.file}>{l.name}（{l.extensions.map((e) => '.' + e).join(' ')}）</span>{/each}
              </div>
            {:else}
              <span class="muted">{tl('足した言語はありません')}</span>
            {/if}
            {#each userLangs.errors as e (e.file)}
              <span class="err">{e.file}：{e.message}</span>
            {/each}
          {/if}
        </div>
      </section>
      {/if}

      <!-- 比較 -->
      {#if current === 'compare'}
      <section id="set-compare">
        <h3>{tl('比較')}</h3>
        <div class="row stack">
          <div class="lbl"><strong>{tl('比較を開いたときの表示')}</strong><span>{tl('開いた後も')} <kbd>Ctrl</kbd>+<kbd>J</kbd> {tl('で下のプレビュー差分を開け閉めできます')}</span></div>
          {@render cards(
            [
              { v: 'text', art: 'view-text', label: tl('テキストのみ') },
              { v: 'side', art: 'view-side', label: tl('＋プレビュー並列（既定）') },
              { v: 'inline', art: 'view-inline', label: tl('＋見え消し') },
            ],
            s.defaultCompareView,
            (v) => ((s.defaultCompareView = v as typeof s.defaultCompareView), save()),
            tl('比較を開いたときの表示'),
          )}
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('変化点の点滅')}</strong><span>{tl('プレビュー差分の変わった所を点滅させる')}</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.blinkMode} onchange={save}>
              <option value="off">{tl('点滅しない（既定）')}</option>
              <option value="finite">{tl('表示したときに数回点滅')}</option>
              <option value="infinite">{tl('点滅し続ける')}</option>
            </select>
          </div>
        </div>
        <div class="row stack">
          <div class="lbl"><strong>{tl('変化点の色')}</strong></div>
          {@render cards(
            [
              { v: 'red', art: 'color-red', label: tl('どちらも赤'), sub: tl('既定') },
              { v: 'redgreen', art: 'color-redgreen', label: tl('追加は緑・削除は赤') },
            ],
            s.diffColors,
            (v) => ((s.diffColors = v as typeof s.diffColors), save()),
            tl('変化点の色'),
          )}
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('追加した文字の下線')}</strong><span>{tl('プレビュー差分で、追加した文字に下線を付ける')}</span></div>
          <div class="ctl">
            <span class="ulsample"><span class="ulins" class:noul={!s.insUnderline}>{tl('追加')}</span></span>
            <label class="switch"><input type="checkbox" bind:checked={s.insUnderline} onchange={save} /><span>{s.insUnderline ? tl('オン') : tl('オフ')}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('空白の扱い')}</strong><span>{tl('テキスト比較で、空白だけの違いを差分にしない')}</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.ignoreWhitespace} onchange={save}>
              <option value="none">{tl('比較する')}</option>
              <option value="change">{tl('空白の変更を無視')}</option>
              <option value="all">{tl('空白をすべて無視')}</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('そのほか')}</strong><span></span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.ignoreCase} onchange={save} />{tl('大文字・小文字を無視')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.ignoreBlankLines} onchange={save} />{tl('空行を無視')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.collapseUnchanged} onchange={save} />{tl('同じ行を折りたたむ')}</label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('Diff コンテキスト')}</strong><span>{tl('折りたたむとき、差分の前後に残す行数')}</span></div>
          <div class="ctl">{@render numbox('diffContext', 0, 20, tl('行'), tl('Diff コンテキストの行数'), !s.collapseUnchanged)}</div>
        </div>
        <div class="row">
          <SettingsArt name="mr-diff-end" />
          <div class="lbl">
            <strong>{tl('端の差分で Alt+↓ / Alt+↑')}</strong>
            <span>{tl('MR のプレビューで、最後の差分から先・最初の差分から前へ進むときの動き')}</span>
          </div>
          <div class="ctl">
            <select class="select" bind:value={s.gitlabMrDiffEnd} onchange={saveNow} aria-label={tl('端の差分で Alt+↓ / Alt+↑')}>
              <option value="next">{tl('次・前のファイル（既定）')}</option>
              <option value="top">{tl('同じファイルの反対の端に戻る')}</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('フォルダ比較')}</strong><span>{tl('比べるファイルの種類と改行コードの扱い')}</span></div>
          <div class="ctl col">
            <label class="chk"><input type="checkbox" bind:checked={s.folderMarkdownOnly} onchange={save} />{tl('Markdown（.md など）のみ比較')}</label>
            <label class="chk"><input type="checkbox" bind:checked={s.folderIgnoreEol} onchange={save} />{tl('改行コード（CRLF/LF）の違いを無視')}</label>
          </div>
        </div>
      </section>
      {/if}
      <!-- patch -->
      {#if current === 'patch'}
      <section id="set-patch">
        <h3>patch</h3>
        <p class="desc">{tl('git apply でそのまま当てられる形で書き出します')}</p>
        {#each [
          { k: 'renames', art: 'patch-rename', title: tl('名前の変更を検出'), sub: tl('似ているファイルの削除と追加を 1 つに') },
          { k: 'binary', art: 'patch-binary', title: tl('バイナリの中身も書く'), sub: tl('画像なども当てられる形に') },
          { k: 'eol', art: 'patch-eol', title: tl('改行コードの違いも書く'), sub: tl('CRLF と LF だけの違いも差分に') },
        ] as const as o}
          <div class="row">
            <SettingsArt name={o.art} />
            <div class="lbl"><strong>{o.title}<span class="beta">β</span></strong><span>{o.sub}</span></div>
            <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.patchBeta[o.k]} onchange={save} /><span>{s.patchBeta[o.k] ? tl('オン') : tl('オフ')}</span></label></div>
          </div>
        {/each}
        <p class="desc"><span class="beta">β</span> {tl('試用中の機能（既定はオフ）')}</p>
      </section>
      {/if}
      <!-- Mermaid -->
      {#if current === 'mermaid'}
      <section id="set-mermaid">
        <h3>{tl('Mermaid 図')}</h3>
        <p class="desc">Mermaid <b>{MERMAID_VERSION}</b> {tl('を内蔵（外部からは読み込みません）')}</p>
        <div class="row">
          <SettingsArt name="autofix" />
          <div class="lbl"><strong>{tl('構文を自動補正して表示')}</strong><span>{tl('古い書き方・書き間違いを直して描く（ファイルは変えません）')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" checked={s.mermaidAutoFix} onchange={(e) => setMermaid('mermaidAutoFix', e.currentTarget.checked)} /><span>{s.mermaidAutoFix ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row stack">
          <div class="lbl"><strong>{tl('図の見た目')}</strong></div>
          {@render cards(
            [
              { v: 'classic', art: 'mm-classic', label: 'classic', sub: tl('既定・軽い') },
              { v: 'neo', art: 'mm-neo', label: 'neo', sub: tl('角丸・影つき') },
            ],
            s.mermaidLook,
            (v) => setMermaid('mermaidLook', v as 'classic' | 'neo'),
            tl('図の見た目'),
          )}
        </div>
      </section>
      {/if}

      <!-- GitLens：GitLab の MR・比較に、変えたコミットを出す -->
      {#if current === 'gitlens'}
      <section id="set-gitlens">
        <h3>GitLens</h3>
        <p class="desc">{tl('GitLab の MR と比較で、どのコミットで変えたかを出す（Git のときだけ）')}</p>
        <div class="row">
          <SettingsArt name="commit-note" />
          <div class="lbl"><strong>{tl('コミットメッセージ')}</strong><span>{tl('MR の一覧にコミットメッセージの列、差分に件名を出す')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" bind:checked={s.commitNotes} onchange={saveNow} /><span>{s.commitNotes ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row" class:off={!s.commitNotes}>
          <SettingsArt name="git-codelens" />
          <div class="lbl"><strong>Git CodeLens</strong><span>{tl('変わった所の上に、そこを変えたコミットの件名・左は変わる前のもの')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" disabled={!s.commitNotes} bind:checked={s.gitCodeLens} onchange={saveNow} /><span>{s.gitCodeLens ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row" class:off={!s.commitNotes || !s.gitCodeLens}>
          <SettingsArt name="git-old-depth" />
          <div class="lbl"><strong>{tl('左の件名をさかのぼる数')}</strong><span>{tl('多いほど古い件名まで出る、初回の受け取りは増える')}</span></div>
          <div class="ctl">
            <select class="select" aria-label={tl('左の件名をさかのぼる数')} disabled={!s.commitNotes || !s.gitCodeLens} value={String(s.gitOldDepth)} onchange={(e) => ((s.gitOldDepth = Number(e.currentTarget.value)), saveNow())}>
              {#each OLD_DEPTHS as n (n)}
                <option value={String(n)}>{n === 0 ? tl('出さない') : n === 256 ? tl('{n} コミット（既定）', { n }) : tl('{n} コミット', { n })}</option>
              {/each}
            </select>
          </div>
        </div>
        <div class="row" class:off={!s.commitNotes}>
          <SettingsArt name="inline-blame" />
          <div class="lbl"><strong>Inline Blame</strong><span>{tl('カーソルのある行の行末に、その行を変えたコミットの件名')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" disabled={!s.commitNotes} bind:checked={s.gitInlineBlame} onchange={saveNow} /><span>{s.gitInlineBlame ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
        <div class="row" class:off={!s.commitNotes}>
          <SettingsArt name="cursor-frame" />
          <div class="lbl"><strong>{tl('カーソル行の枠')}</strong><span>{tl('カーソルのある行を灰色の枠で囲む、件名の行が分かる')}</span></div>
          <div class="ctl"><label class="switch"><input type="checkbox" disabled={!s.commitNotes} bind:checked={s.gitLineFrame} onchange={saveNow} /><span>{s.gitLineFrame ? tl('オン') : tl('オフ')}</span></label></div>
        </div>
      </section>
      {/if}

      <!-- Windows -->
      {#if current === 'windows'}
      <section id="set-windows">
        <h3>{tl('Windows 連携')}</h3>
        {#if !app.isTauri}<p class="desc warnline">{tl('ブラウザーで動かしているため、ここの設定は反映されません')}</p>{/if}
        <div class="row">
          <SettingsArt name="ctxmenu" />
          <div class="lbl">
            <strong>{tl('エクスプローラーの右クリックメニュー')}</strong>
            <span>{tl('「左側として選択」「比較」「プレビュー」を追加（Windows 11 は［その他のオプションを確認］の中）')}</span>
          </div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" checked={integ?.contextMenu ?? false} disabled={busy || !integ} onchange={(e) => run(() => api.setContextMenu(e.currentTarget.checked))} /><span>{integ?.contextMenu ? tl('追加済み') : tl('未追加')}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('右クリックで開いたとき')}</strong><span>{tl('「プレビューで開く」「比較」で開く先（右側待ちの比較は今のウィンドウ）')}</span></div>
          <div class="ctl">
            <select class="select" bind:value={s.shellOpenWindow} onchange={save} aria-label={tl('右クリックで開いたとき')}>
              <option value="new">{tl('新しいウィンドウ')}</option>
              <option value="tab">{tl('今のウィンドウにタブで追加')}</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('スタートメニューに追加')}</strong><span>{tl('スタートメニューから起動できるようにする')}</span></div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" checked={integ?.startMenu ?? false} disabled={busy || !integ} onchange={(e) => run(() => api.setStartMenu(e.currentTarget.checked))} /><span>{integ?.startMenu ? tl('追加済み') : tl('未追加')}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('デスクトップにショートカット')}</strong><span>{tl('ショートカットにファイルをドロップしても開けます')}</span></div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" checked={integ?.desktop ?? false} disabled={busy || !integ} onchange={(e) => run(() => api.setDesktopShortcut(e.currentTarget.checked))} /><span>{integ?.desktop ? tl('作成済み') : tl('未作成')}</span></label>
          </div>
        </div>
        <div class="row">
          <div class="lbl"><strong>{tl('タスクバーにピン留め')}</strong><span>{integ?.taskbar ? tl('ピン留め済み') : tl('できないときは手順を表示します')}</span></div>
          <div class="ctl"><button class="btn" disabled={busy || !integ} onclick={pin}><Icon name="pin" size={16} />{tl('タスクバーにピン留め')}</button></div>
        </div>
        {#if pinNote}<p class="note card"><Icon name="info" size={16} />{pinNote}</p>{/if}
      </section>
      {/if}

      <!-- セキュリティ -->
      {#if current === 'security'}
      <section id="set-security">
        <h3>{tl('セキュリティ（外部通信）')}</h3>
        <div class="secbox card">
          <strong class="sechead"><Icon name="shield" size={22} />{tl('開いた資料の内容は、外部へ送りません')}</strong>
          <svg class="secart" viewBox="0 0 560 150" role="img" aria-label={tl('この PC からインターネットへの通信は遮断し、承認した GitLab にだけ接続し、送るのはプロジェクト名・パスと認証情報だけ')}>
            <!-- この PC -->
            <rect x="200" y="30" width="160" height="90" rx="10" fill="var(--bg1)" stroke="var(--stroke1)" />
            <rect x="222" y="44" width="56" height="40" rx="3" fill="var(--bg2)" stroke="var(--fg3)" />
            <rect x="244" y="84" width="12" height="8" fill="var(--fg3)" /><rect x="234" y="92" width="32" height="3" rx="1" fill="var(--fg3)" />
            <rect x="292" y="44" width="50" height="62" rx="3" fill="var(--bg2)" stroke="var(--fg3)" />
            {#each [54, 64, 74, 84, 94] as y}<rect x="299" {y} width={y === 84 ? 24 : 36} height="4" rx="1" fill="var(--fg3)" opacity=".5" />{/each}
            <text x="280" y="140" text-anchor="middle" font-size="13" fill="var(--fg1)">{tl('この PC（資料・コメント・設定）')}</text>
            <!-- インターネット：遮断 -->
            <circle cx="60" cy="75" r="36" fill="var(--bg1)" stroke="var(--stroke1)" />
            <ellipse cx="60" cy="75" rx="16" ry="36" fill="none" stroke="var(--fg3)" /><path d="M24 75h72M30 57h60M30 93h60" stroke="var(--fg3)" fill="none" />
            <text x="60" y="130" text-anchor="middle" font-size="13" fill="var(--fg1)">{tl('インターネット')}</text>
            <path d="M100 75h96" stroke="#d13438" stroke-width="2.5" stroke-dasharray="6 5" />
            <circle cx="148" cy="75" r="14" fill="#d13438" /><path d="M142 69l12 12M154 69l-12 12" stroke="#fff" stroke-width="2.5" />
            <text x="148" y="56" text-anchor="middle" font-size="12" fill="#d13438">{tl('遮断')}</text>
            <!-- GitLab：承認した 1 か所だけ -->
            <rect x="452" y="44" width="92" height="62" rx="10" fill="var(--bg1)" stroke="var(--stroke1)" />
            <path d="M498 60l-14 10 5 16h18l5-16z" fill="#fc6d26" />
            <text x="498" y="98" text-anchor="middle" font-size="12" fill="var(--fg1)">GitLab</text>
            <text x="498" y="130" text-anchor="middle" font-size="13" fill="var(--fg1)">{tl('承認した 1 か所だけ')}</text>
            <path d="M364 75h84" stroke="var(--success)" stroke-width="2.5" /><path d="M440 69l8 6-8 6" fill="none" stroke="var(--success)" stroke-width="2.5" />
            <circle cx="406" cy="75" r="13" fill="var(--success)" /><path d="M400 75l4 4 8-8" stroke="#fff" stroke-width="2.5" fill="none" />
            <text x="406" y="56" text-anchor="middle" font-size="12" fill="var(--success)">{tl('パス名・認証だけ')}</text>
          </svg>
          <ul>
            <li>{tl('自動更新・利用統計・エラー送信はなし')}</li>
            <li>{tl('GitLab へ文書の内容やコメントは送りません（トークンは Windows の資格情報マネージャーに保存）')}</li>
            <li>{tl('Markdown 内の外部画像・スクリプトは読み込みません')}</li>
            <li>{tl('設定・コメント・エラーログの保存先：')}<code>{info?.dataDir ?? '%LOCALAPPDATA%\\EasyMarkdownReview'}</code></li>
          </ul>
        </div>
        {#if net}
          <table class="kv">
            <tbody>
              <tr><th>{tl('アプリ内蔵の通信機能')}</th><td>{net.httpClient}</td></tr>
              <tr><th>{tl('自動的な外部通信')}</th><td>{net.automaticNetworkAccess ? tl('あり') : tl('なし')}</td></tr>
              <tr><th>{tl('外部リンクを開くとき')}</th><td>{net.approvalRequired ? tl('毎回ユーザーの承認が必要') : '—'}</td></tr>
              <tr><th>{tl('GitLab へ接続するとき')}</th><td>{tl('アプリの起動ごと・接続先ごとに承認が必要')}</td></tr>
              <tr><th>{tl('画面からの通信先（CSP connect-src）')}</th><td><code>{net.cspConnectSrc}</code></td></tr>
              <tr><th>{tl('このセッションで遮断した通信')}</th><td>{tl('{length} 件', { length: blockedRequests.length })}</td></tr>
            </tbody>
          </table>
        {/if}
      </section>
      {/if}

      <!-- サーバーデータ -->
      {#if current === 'server'}
      <section id="set-server">
        <h3>{tl('サーバーデータ')}</h3>
        <div class="row fold">
          <SettingsArt name="git-list" />
          <div class="lbl">
            <strong>{tl('Git で GitLab から受け取る')}</strong>
            <span>{tl('ブランチ・フォルダ・ファイルの中身を Git で受け取る、API より速くサーバーにも軽い')}</span>
            {#if git}
              <span class="pcinfo" class:bad={!git.usable || !!git.lastError}>
                {#if git.usable}Git {git.version}{:else if git.installed}{tl('Git {version} は古いため使えません', { version: git.version })}{:else}{tl('Git が入っていません')}{/if}{#if git.lastError}{tl('・前回使えなかった理由：{lastError}', { lastError: git.lastError })}{/if}
              </span>
            {/if}
          </div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" bind:checked={s.gitCompare} onchange={saveNow} /><span>{s.gitCompare ? tl('オン') : tl('オフ')}</span></label>
            {#if git && !git.usable}<button class="btn small primary" onclick={openGitPage}><Icon name="export" size={14} />{tl('Git をダウンロード')}</button>{/if}
            <button class="btn small" onclick={() => checkGit(true)}><Icon name="refresh" size={14} />{tl('再確認')}</button>
          </div>
        </div>
        <div class="row fold">
          <SettingsArt name="parallel" />
          <div class="lbl">
            <strong>{tl('GitLab へ同時に送る要求')}</strong>
            <span>{tl('少ないほどサーバーに軽く、多いほど速い、混んでいるときは自動で待つ')}</span>
          </div>
          <div class="ctl steps">
            <span class="end">{tl('軽い')}</span>
            <div class="bar">
              <input type="range" min="1" max="3" step="1" style="--fill: {(s.gitlabParallel - 1) * 50}%" bind:value={s.gitlabParallel} onchange={saveNow} aria-label={tl('GitLab へ同時に送る要求の数')} aria-valuetext={tl('{gitlabParallel} 本', { gitlabParallel: s.gitlabParallel })} />
              <div class="ticks" aria-hidden="true">{#each [1, 2, 3] as n (n)}<span class:on={s.gitlabParallel === n}>{tl('{n} 本', { n })}</span>{/each}</div>
            </div>
            <span class="end">{tl('速い')}</span>
          </div>
        </div>
        <div class="row">
          <SettingsArt name="prefetch" />
          <div class="lbl">
            <strong>{tl('MR の先読み')}</strong>
            <span>{tl('MR を選ぶと、変更ファイルとコミットを一覧の順に裏で受け取る（Git を使うときだけ）')}</span>
          </div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" bind:checked={s.gitlabPrefetch} onchange={saveNow} /><span>{s.gitlabPrefetch ? tl('オン') : tl('オフ')}</span></label>
          </div>
        </div>
        <div class="row">
          <SettingsArt name="gitlab-cache" />
          <div class="lbl">
            <strong>{tl('GitLab のキャッシュ')}</strong>
            <span>{tl('一度開いた MR・フォルダの一覧を PC に保存し、次から速く開く')}</span>
          </div>
          <div class="ctl">
            <label class="switch"><input type="checkbox" checked={s.gitlabCache} onchange={(e) => setCache(e.currentTarget.checked)} /><span>{s.gitlabCache ? tl('オン') : tl('オフ')}</span></label>
          </div>
        </div>
        <div class="datahead">
          <strong>{tl('PC に残っているデータ')}</strong>
          <span class="muted">{tl('合計 {mb}', { mb: mb(serverBytes) })}</span>
          <button class="btn small" disabled={!serverBytes} onclick={() => deleteServer(null)}><Icon name="trash" size={14} />{tl('すべて削除')}</button>
        </div>
        <table class="data">
          <tbody>
            {#each repos as r (r.id)}
              <tr>
                <td class="nm" title={r.project}><Icon name="branch" size={14} />{r.project}</td>
                <td class="num">{mb(r.bytes)}</td>
                <td class="num">{new Date(r.used).toLocaleDateString('ja-JP')}</td>
                <td><button class="btn small" aria-label={tl('{project} のデータを削除', { project: r.project })} onclick={() => deleteServer(r.id)}><Icon name="trash" size={14} />{tl('削除')}</button></td>
              </tr>
            {/each}
            {#if cache?.files}
              <tr>
                <td class="nm"><Icon name="database" size={14} />{tl('GitLab のキャッシュ（{files} 件）', { files: cache.files })}</td>
                <td class="num">{mb(cache.bytes)}</td>
                <td></td>
                <td><button class="btn small" onclick={clearCache}><Icon name="trash" size={14} />{tl('削除')}</button></td>
              </tr>
            {/if}
            {#if !repos.length && !cache?.files}<tr><td class="muted">{tl('データはありません')}</td></tr>{/if}
          </tbody>
        </table>
        <p class="muted small">{tl('削除しても困りません（次に使うとき、GitLab から受け取り直す）')}</p>
      </section>
      {/if}

      <!-- バージョン -->
      {#if current === 'about'}
      <section id="set-about">
        <h3>{tl('バージョン情報')}</h3>
        <div class="about">
          <img src="/app-icon.svg" alt="" width="56" height="56" />
          <div>
            <div class="big">EasyMarkdownReview <b>{info?.appVersion ?? __APP_VERSION__}</b></div>
            <div class="muted">{tl('Markdown 比較・レビューコメント')}</div>
          </div>
        </div>
        <table class="kv">
          <tbody>
            <tr><th>{tl('アプリ')}</th><td>{info?.appVersion ?? __APP_VERSION__}</td></tr>
            <tr><th>{tl('Mermaid（内蔵）')}</th><td>{MERMAID_VERSION}</td></tr>
            <tr><th>Tauri</th><td>{info?.tauriVersion ?? '-'}</td></tr>
            <tr><th>WebView2</th><td>{info?.webviewVersion ?? '-'}</td></tr>
            <tr><th>OS</th><td>{info?.os ?? '-'}</td></tr>
            <tr>
              <th>{tl('データの保存先')}</th>
              <td class="dir">
                <code>{info?.dataDir ?? '-'}</code>
                <button class="btn small" disabled={!info?.dataDir} onclick={openDataDir}><Icon name="folderOpen" size={14} />{tl('フォルダを開く')}</button>
              </td>
            </tr>
            <tr>
              <th>{tl('エラーログ')}</th>
              <td class="dir">
                <code>{info?.logFile ?? '-'}</code>
                <button class="btn small" onclick={() => openLog('folder')}><Icon name="folderOpen" size={14} />{tl('フォルダを開く')}</button>
                <button class="btn small" onclick={() => openLog('file')}><Icon name="file" size={14} />{tl('ファイルを開く')}</button>
              </td>
            </tr>
            <tr><th>{tl('実行ファイル')}</th><td><code>{info?.exePath ?? '-'}</code></td></tr>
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
    background: var(--overlay);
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
    padding: 8px 56px 32px 36px;
  }
  /* 中身の外に置き、スクロールしても項目に重ならないようにする */
  .closebtn {
    position: absolute;
    top: 10px;
    right: 12px;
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
  /* 親の設定がオフで、効かない行 */
  .row.off > :not(.ctl) {
    opacity: 0.5;
  }
  .beta {
    display: inline-block;
    margin-left: 6px;
    padding: 0 6px;
    border-radius: 8px;
    font-size: 11px;
    font-weight: 600;
    line-height: 18px;
    color: var(--brand-fg);
    background: var(--brand-bg2);
    vertical-align: 1px;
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
  /* 狭いときは、ボタンを下の段に回す */
  /* 上の行の細かい設定：字下げして、つながりを線で示す */
  .row.child {
    position: relative;
    margin-left: 28px;
    padding-top: 8px;
    padding-bottom: 8px;
  }
  .row.child::before {
    content: '';
    position: absolute;
    left: -16px;
    top: -7px;
    width: 10px;
    height: calc(50% + 7px);
    border-left: 1px solid var(--stroke1);
    border-bottom: 1px solid var(--stroke1);
    border-bottom-left-radius: 4px;
  }
  .row.fold {
    flex-wrap: wrap;
  }
  .row.fold .lbl {
    min-width: 240px;
  }
  .row.fold .ctl {
    margin-left: auto;
  }
  .pcinfo.bad {
    color: var(--warning);
  }
  /* 段階を左右に選ぶバー（1・2・3 本だけ。途中の値には止まらない） */
  .steps {
    gap: 10px;
  }
  .steps .end {
    font-size: 12px;
    color: var(--fg3);
    padding-bottom: 16px;
  }
  .steps .bar {
    display: flex;
    flex-direction: column;
    width: 150px;
  }
  .steps input[type='range'] {
    width: 100%;
    margin: 0;
    cursor: pointer;
  }
  .steps .ticks {
    display: flex;
    justify-content: space-between;
    margin: 2px -6px 0;
    font-size: 11.5px;
    color: var(--fg3);
  }
  .steps .ticks .on {
    color: var(--brand);
    font-weight: 600;
  }
  .datahead {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 20px 0 8px;
  }
  .datahead .btn {
    margin-left: auto;
  }
  .data {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  .data td {
    padding: 6px 8px;
    border-top: 1px solid var(--stroke3);
    white-space: nowrap;
    width: 96px;
  }
  .data .nm {
    width: auto;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .data .nm :global(.ico) {
    display: inline-block;
    margin-right: 6px;
    vertical-align: -2px;
  }
  .data .num {
    text-align: right;
    color: var(--fg2);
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
  .idx {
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
    flex-direction: column;
    gap: 10px;
    padding: 14px 18px;
    background: var(--success-bg);
    border: 1px solid color-mix(in srgb, var(--success) 40%, transparent);
  }
  .sechead {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 15px;
    color: var(--fg1);
  }
  .sechead :global(svg) {
    color: var(--success);
  }
  .secart {
    width: 100%;
    max-width: 620px;
    height: auto;
    align-self: center;
    font-family: var(--ui-font);
  }
  .secbox ul {
    margin: 0;
    padding-left: 1.2em;
    color: var(--fg2);
    line-height: 1.8;
  }
  /* 絵で選ぶカード */
  .gl {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
    min-width: 0;
    font-size: 12px;
    color: var(--fg1);
    overflow-wrap: anywhere;
  }
  .gl .err {
    color: var(--danger);
  }
  .langlist summary {
    cursor: pointer;
    font-size: 12px;
    color: var(--fg2);
  }
  .langchips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
    max-height: 180px;
    overflow: auto;
  }
  .langchip {
    font-size: 12px;
    padding: 1px 8px;
    border: 1px solid var(--stroke2);
    border-radius: 999px;
    background: var(--bg1);
    white-space: nowrap;
  }
  .langchip.own {
    border-color: var(--brand-fg);
  }
  /* 追加した文字の下線：設定の見本 */
  .ulsample {
    margin-right: 12px;
    font-family: var(--preview-font);
  }
  .ulins {
    padding: 0 6px;
    border-radius: 2px;
    color: var(--ins);
    background: var(--ins-bg);
    text-decoration: underline 2px var(--ins);
    text-underline-offset: 3px;
  }
  .ulins.noul {
    text-decoration: none;
  }
  .csample {
    flex: none;
    width: 150px;
    font-family: var(--code-font);
    font-size: 12px;
    line-height: 1.6;
    padding: 6px 10px;
    border: 1px solid var(--stroke2);
    border-radius: 6px;
    background: var(--bg1);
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
  .err {
    color: var(--chg);
    font-size: 12px;
  }
  .dict {
    width: 100%;
    min-height: 120px;
    resize: vertical;
    font-family: var(--font-code);
    font-size: 12.5px;
    line-height: 1.6;
  }
  .row.stack {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }
  .cards {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .cc {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: 150px;
    padding: 10px 8px 8px;
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-l);
    background: var(--bg1);
    color: var(--fg1);
  }
  .cc:hover:not(:disabled) {
    border-color: var(--stroke1);
    background: var(--bg-hover);
  }
  .cc.on {
    border: 2px solid var(--brand);
    padding: 9px 7px 7px;
  }
  .cc:disabled {
    opacity: 0.5;
  }
  .cl {
    display: flex;
    align-items: center;
    gap: 4px;
    font-weight: 600;
  }
  .cl :global(svg) {
    color: var(--brand);
  }
  .cs {
    font-size: 12px;
    color: var(--fg3);
  }
  .pcinfo {
    display: block;
  }
  .fsample {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* 数字の入力（− 15 ＋） */
  .numbox {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .numbox input {
    width: 56px;
    height: 34px;
    padding: 0 4px;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-m);
    background: var(--bg1);
    color: var(--fg1);
    font-size: 16px;
    text-align: center;
    appearance: textfield;
  }
  .numbox input::-webkit-inner-spin-button,
  .numbox input::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
  .numbox input:focus {
    outline: none;
    border-color: var(--brand);
  }
  .nb {
    width: 30px;
    height: 34px;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-m);
    background: var(--bg1);
    color: var(--fg1);
    font-size: 17px;
    line-height: 1;
  }
  .nb:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .nb:disabled,
  .numbox.dis input {
    opacity: 0.45;
  }
  .unit {
    margin-left: 2px;
    color: var(--fg3);
  }
  .note {
    white-space: pre-line;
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
