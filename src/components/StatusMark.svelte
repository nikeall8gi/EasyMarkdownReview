<script lang="ts">
  /** フォルダ・ファイルのアイコン。左下に比較結果の印を重ねる：同一＝緑の丸にチェック、差異＝赤の丸にビックリマーク、片側のみ＝その側への矢印 */
  import { STATUS_LABEL } from '../lib/folderCsv';
  import { tl } from '../lib/i18n.svelte';
  import type { EntryStatus } from '../lib/types';
  import Icon from './Icon.svelte';
  let { status, dir = false, size = 20 }: { status: EntryStatus; dir?: boolean; size?: number } = $props();
  const MARK: Record<EntryStatus, string> = {
    identical: 'M4.2 8.4 6.9 11l4.9-5.5',
    different: 'M8 3.6v5M8 12v.1',
    leftOnly: 'M11.8 8H4.4M7.6 4.8 4.4 8l3.2 3.2',
    rightOnly: 'M4.2 8h7.4M8.4 4.8 11.6 8l-3.2 3.2',
    error: 'M8 3.6v5M8 12v.1',
  };
</script>

<span class="fi">
  <Icon name={dir ? 'folder' : 'fileMd'} {size} class={dir ? 'ic-folder' : ''} />
  <svg class="mk mk-{status}" width="15" height="15" viewBox="-1.5 -1.5 19 19" role="img" aria-label={tl(STATUS_LABEL[status])}><circle cx="8" cy="8" r="8" /><path d={MARK[status]} /></svg>
</span>

<style>
  .fi {
    position: relative;
    flex: none;
    display: inline-flex;
    margin-left: 5px;
  }
  .mk {
    position: absolute;
    left: -5px;
    bottom: -3px;
    fill: none;
    stroke: var(--bg1);
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* 縁は背景の色で抜き、アイコンの線と重ならないようにする */
  .mk circle {
    fill: var(--brand-fg);
    stroke-width: 2;
  }
  .mk-identical circle {
    fill: var(--success);
  }
  .mk-different circle {
    fill: var(--danger);
  }
  .mk-error circle {
    fill: var(--warning);
  }
</style>
