<script lang="ts">
  import { app, type DocState } from '../lib/state/app.svelte';
  import { blockedRequests } from '../lib/security/netguard';
  import { rootSha } from '../lib/gitlabFolder';
  import Icon from './Icon.svelte';
  import LoadProgress from './LoadProgress.svelte';

  let { blockedCount, onSecurity }: { blockedCount: number; onSecurity: () => void } = $props();

  const t = $derived(app.active);
  const doc = $derived<DocState | null>(t?.kind === 'preview' ? t.doc : t?.kind === 'compare' ? (t.right ?? t.left) : null);
  const diffText = $derived.by(() => {
    if (!t) return '準備完了';
    if (t.kind === 'folder') {
      const r = t.result;
      if (!r) return t.loading ? '比較中…' : '';
      // 表示していない項目（絞り込み・［表示］のチェックを外したもの）があれば、全体の数も出す
      const n = t.shown ?? r.entries.length;
      const same = t.gitlab && rootSha(r.leftRoot) === rootSha(r.rightRoot) ? '・左右が同じコミットです' : '';
      return `項目: ${n}${n < r.entries.length ? ` / ${r.entries.length}` : ''}${same}`;
    }
    if (t.kind === 'select') return 'ファイルまたはフォルダを選択してください';
    if (t.kind === 'reviews') return t.rows ? `コメント ${t.rows.length} 件` : '';
    if (t.kind === 'merge3') {
      if (!t.mine || !t.base || !t.theirs) return '自分・元・相手のファイルを指定してください';
      return t.diffCount ? `変更 ${t.diffCount} 箇所${t.diffIndex >= 0 ? `（${t.diffIndex + 1} 番目を選択中）` : ''}` : '違いなし';
    }
    if (t.kind === 'gitlab') return 'GitLab：ファイルの履歴、またはマージリクエストを選んで比較します';
    if (t.kind === 'compare') {
      if (!t.left || !t.right) return '比較するファイルを指定してください';
      return t.diffCount ? `差分 ${t.diffCount} 箇所${t.diffIndex >= 0 ? `（${t.diffIndex + 1} 番目を選択中）` : ''}` : '差分なし';
    }
    return `${t.doc.text.split('\n').length} 行`;
  });
  /** フォルダ比較：項目の内訳（マウスを載せると出る） */
  const diffTip = $derived.by(() => {
    const s = t?.kind === 'folder' ? t.result?.summary : null;
    return s ? `差異 ${s.different}・左のみ ${s.leftOnly}・右のみ ${s.rightOnly}・同一 ${s.identical}` : undefined;
  });
  /** 件数の多い取得の進み具合（選択中のタブの分） */
  const load = $derived.by(() => {
    if (!t) return null;
    const l = app.loads[t.id] ?? app.loads[t.id + ':free'];
    if (l) return l;
    if (t.kind === 'folder' && t.loading)
      return { label: t.expanding ? 'フォルダ内のファイルを取得中' : t.gitlab ? 'フォルダの一覧を取得中' : 'フォルダを比較中', p: t.progress ?? null, cancel: () => app.cancelFolderCompare(t.id) };
    return null;
  });
  const eol = (e: string) => (e === 'None' ? '改行なし' : e === 'Mixed' ? '改行混在' : e);
</script>

<footer class="status" data-tour="status">
  <span class="item" title={diffTip}>{diffText}</span>
  {#if t && (t.kind === 'compare' || t.kind === 'preview')}
    <span class="item muted" title="コメント（未対応 / 全体）">
      <Icon name="comment" size={14} />{t.comments.filter((c) => c.status !== 'done').length} / {t.comments.length}
    </span>
  {/if}
  <span class="sp"></span>
  {#if load}<span class="load"><LoadProgress compact progress={load.p} label={load.label} oncancel={load.cancel} /></span>{/if}
  {#if doc}
    <span class="item muted" title="文字コード">{doc.encoding}{doc.bom ? ' BOM' : ''}</span>
    <span class="item muted" title="改行コード">{eol(doc.eol)}</span>
  {/if}
  <button class="item btnlike" title="テキストの文字サイズ（Ctrl+ホイール / Ctrl+= / Ctrl+- / Ctrl+0）" onclick={() => app.zoom('code', 'reset')}>
    <Icon name="code" size={14} />{app.codeZoom}%
  </button>
  <button class="item btnlike" title="プレビューの文字サイズ（Ctrl+ホイール / Ctrl+= / Ctrl+- / Ctrl+0）" onclick={() => app.zoom('preview', 'reset')}>
    <Icon name="book" size={14} />{app.previewZoom}%
  </button>
  <span class="item" class:warn={app.settings.editMode} title={app.settings.editMode ? '編集モード' : '閲覧専用'}>
    <Icon name={app.settings.editMode ? 'edit' : 'lock'} size={14} />{app.settings.editMode ? '編集' : '閲覧専用'}
  </span>
  <button
    class="item btnlike net"
    class:gl={app.gitlabApproved}
    title={`外部通信は許可制です。承認なしの通信はすべて遮断します。${app.gitlabApproved ? `\nGitLab 連携：承認した GitLab（${app.settings.gitlabUrl}）とだけ、アプリを閉じるまで通信します。` : ''}${blockedCount ? `\n遮断した通信: ${blockedCount} 件（最新: ${blockedRequests.at(-1)?.url ?? ''}）` : ''}`}
    onclick={onSecurity}
  >
    <Icon name="shield" size={14} />{app.gitlabApproved ? '外部通信: GitLab のみ許可中' : '外部通信: 遮断中'}{blockedCount ? `（${blockedCount}件ブロック）` : ''}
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
  .warn {
    color: var(--warning);
    font-weight: 600;
  }
  .net {
    color: var(--success);
  }
  .net.gl {
    color: var(--brand-fg);
  }
</style>
