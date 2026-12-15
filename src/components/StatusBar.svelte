<script lang="ts">
  import { app, type DocState } from '../lib/state/app.svelte';
  import { blockedRequests } from '../lib/security/netguard';
  import { rootSha } from '../lib/gitlabFolder';
  import Icon from './Icon.svelte';
  import LoadProgress from './LoadProgress.svelte';
  import { tl } from '../lib/i18n.svelte';

  let { blockedCount, onSecurity }: { blockedCount: number; onSecurity: () => void } = $props();

  const t = $derived(app.active);
  const doc = $derived<DocState | null>(t?.kind === 'preview' ? t.doc : t?.kind === 'compare' ? (t.right ?? t.left) : null);
  const diffText = $derived.by(() => {
    if (!t) return tl('準備完了');
    if (t.kind === 'folder') {
      const r = t.result;
      if (!r) return t.loading ? tl('比較中…') : '';
      // 表示していない項目（絞り込み・［表示］のチェックを外したもの）があれば、全体の数も出す
      const n = t.shown ?? r.entries.length;
      const same = t.gitlab && rootSha(r.leftRoot) === rootSha(r.rightRoot) ? tl('・左右が同じコミットです') : '';
      return tl('項目：{n}{p}{same}', { n, p: n < r.entries.length ? ` / ${r.entries.length}` : '', same });
    }
    if (t.kind === 'select') return tl('ファイルまたはフォルダを選択してください');
    if (t.kind === 'reviews') return t.rows ? tl('コメント {length} 件', { length: t.rows.length }) : '';
    if (t.kind === 'merge3') {
      if (!t.mine || !t.base || !t.theirs) return tl('自分・元・相手のファイルを指定してください');
      return t.diffCount ? tl('変更 {diffCount} 箇所{p}', { diffCount: t.diffCount, p: t.diffIndex >= 0 ? tl('（{p} 番目を選択中）', { p: t.diffIndex + 1 }) : '' }) : tl('違いなし');
    }
    if (t.kind === 'gitlab') return tl('GitLab：ファイルの履歴、またはマージリクエストを選んで比較します');
    if (t.kind === 'compare') {
      if (!t.left || !t.right) return tl('比較するファイルを指定してください');
      return t.diffCount ? tl('差分 {diffCount} 箇所{p}', { diffCount: t.diffCount, p: t.diffIndex >= 0 ? tl('（{p} 番目を選択中）', { p: t.diffIndex + 1 }) : '' }) : tl('差分なし');
    }
    return tl('{length} 行', { length: t.doc.text.split('\n').length });
  });
  /** フォルダ比較：項目の内訳（マウスを載せると出る） */
  const diffTip = $derived.by(() => {
    const s = t?.kind === 'folder' ? t.result?.summary : null;
    return s ? tl('差異 {different}・左のみ {leftOnly}・右のみ {rightOnly}・同一 {identical}', { different: s.different, leftOnly: s.leftOnly, rightOnly: s.rightOnly, identical: s.identical }) : undefined;
  });
  /** 件数の多い取得の進み具合（選択中のタブの分） */
  const load = $derived.by(() => {
    if (!t) return null;
    const l = app.loads[t.id] ?? app.loads[t.id + ':free'];
    if (l) return l;
    if (t.kind === 'folder' && t.loading)
      return { label: t.expanding ? tl('フォルダ内のファイルを取得中') : t.gitlab ? tl('フォルダの一覧を取得中') : tl('フォルダを比較中'), p: t.progress ?? null, cancel: () => app.cancelFolderCompare(t.id) };
    return null;
  });
  const eol = (e: string) => (e === 'None' ? tl('改行なし') : e === 'Mixed' ? tl('改行混在') : e);
</script>

<footer class="status" data-tour="status">
  <span class="item" title={diffTip}>{diffText}</span>
  {#if t && (t.kind === 'compare' || t.kind === 'preview')}
    <span class="item muted" title={tl('コメント（未対応 / 全体）')}>
      <Icon name="comment" size={14} />{t.comments.filter((c) => c.status !== 'done').length} / {t.comments.length}
    </span>
  {/if}
  <span class="sp"></span>
  {#if load}<span class="load"><LoadProgress compact progress={load.p} label={load.label} oncancel={load.cancel} /></span>{/if}
  {#if doc}
    <span class="item muted" title={tl('文字コード')}>{doc.encoding}{doc.bom ? ' BOM' : ''}</span>
    <span class="item muted" title={tl('改行コード')}>{eol(doc.eol)}</span>
  {/if}
  <button class="item btnlike" title={tl('テキストの文字サイズ（Ctrl+ホイール / Ctrl+= / Ctrl+- / Ctrl+0）')} onclick={() => app.zoom('code', 'reset')}>
    <Icon name="code" size={14} />{app.codeZoom}%
  </button>
  <button class="item btnlike" title={tl('プレビューの文字と図の大きさ（Ctrl+ホイール / Ctrl+= / Ctrl+- / Ctrl+0）')} onclick={() => app.zoom('preview', 'reset')}>
    <Icon name="book" size={14} />{app.previewZoom}%
  </button>
  <button
    class="item btnlike net"
    class:gl={app.gitlabApproved}
    title={tl('外部通信は許可制です。承認なしの通信はすべて遮断します。{p}{p2}', { p: app.gitlabApproved ? tl('\nGitLab 連携：承認した GitLab（{gitlabUrl}）とだけ、アプリを閉じるまで通信します。', { gitlabUrl: app.settings.gitlabUrl }) : '', p2: blockedCount ? tl('\n遮断した通信：{blockedCount} 件（最新：{p}）', { blockedCount, p: blockedRequests.at(-1)?.url ?? '' }) : '' })}
    onclick={onSecurity}
  >
    <Icon name="shield" size={14} />{app.gitlabApproved ? tl('外部通信：GitLab のみ許可中') : tl('外部通信：遮断中')}{blockedCount ? tl('（{blockedCount} 件を遮断）', { blockedCount }) : ''}
  </button>
</footer>

<style>
  .status {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 26px;
    padding: 0 8px;
    font-size: 12px;
    color: var(--fg2);
    background: var(--bg2);
    border-top: 1px solid var(--stroke2);
    flex: none;
    white-space: nowrap;
    overflow: hidden;
  }
  .item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 8px;
    border-radius: var(--radius-m);
  }
  .btnlike {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
  }
  .btnlike:hover {
    background: var(--bg-hover);
  }
  .sp {
    flex: 1;
  }
  .load {
    display: inline-flex;
    min-width: 0;
    flex: 0 1 auto;
  }
  .net {
    color: var(--success);
  }
  .net.gl {
    color: var(--brand-fg);
  }
</style>
